'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type Tab = 'overview' | 'users' | 'deletions' | 'audit';
type Overview = {
  stats: { totalUsers: number; verifiedUsers: number; todayUsers: number; activeSessions: number; activeApps: number; pendingDeletions: number; recentLogins: number };
  growth: { date: string; users: number }[];
  deletionStatuses: Record<string, number>;
};
type AdminUser = { id: string; username: string; display_name: string | null; email: string | null; email_verified: boolean; created_at: string };
type DeletionRequest = { id: string; user_id: string | null; execution_target_user_id: string | null; status: string; requested_at: string; updated_at: string; completed_at: string | null; failure_code: string | null; profile: { id: string; username: string; display_name: string | null; email: string | null } | null };
type DeletionPreflight = {
  request: { id: string; status: string };
  checks: { accountExists: boolean; requestReadyForDeletion: boolean; authSessionsToRevoke: number; pocuIdSessionsToRevoke: number; activeConnectedApps: number; activePocuMusicConnections: string[]; pendingAuthorizationCodes: number; avatarObjects: number; otherStorageObjects: number };
  canProceed: boolean;
  blockers: string[];
  note: string;
};
type DeletionCleanup = {
  revokedAuthSessions: number;
  revokedPocuIdSessions: number;
  revokedConnectedApps: number;
  invalidatedAuthorizationCodes: number;
  removedAvatarObjects: number;
  preservedPocuMusicConnections: string[];
  marketDeletion?: {
    ordersPreserved?: number;
    fieldValuesAnonymized?: number;
    messagesAnonymized?: number;
    filesRemoved?: number;
    notificationsRemoved?: number;
    storageObjectsRemoved?: number;
  };
};
type AuditEvent = { id: string; actor_user_id: string | null; target_user_id: string | null; action: string; metadata: Record<string, unknown>; created_at: string };

const labels: Record<string, string> = { requested: 'Новый запрос', reviewing: 'На проверке', processing: 'В обработке', awaiting_pocu_music: 'Ожидает Pocu Music', failed: 'Требует внимания', cancelled: 'Отменён', completed: 'Завершён' };
const transitions: Record<string, string[]> = { requested: ['reviewing', 'cancelled'], reviewing: ['processing', 'awaiting_pocu_music', 'failed', 'cancelled'], processing: ['awaiting_pocu_music', 'failed'], awaiting_pocu_music: ['processing', 'failed'], failed: ['reviewing', 'processing'] };
const tones: Record<string, string> = { requested: 'admin-status-new', reviewing: 'admin-status-review', processing: 'admin-status-progress', awaiting_pocu_music: 'admin-status-wait', failed: 'admin-status-failed', cancelled: 'admin-status-muted', completed: 'admin-status-done' };
const blockerLabels: Record<string, string> = {
  request_not_found: 'Заявка не найдена.',
  account_reference_missing: 'У заявки отсутствует связь с аккаунтом.',
  account_not_found: 'Аккаунт не найден в Supabase Auth.',
  cannot_prepare_own_account: 'Нельзя подготовить удаление собственного аккаунта администратора.',
  request_must_be_in_review: 'Переведите заявку в статус «На проверке».',
  auth_sessions_must_be_revoked: 'Сначала необходимо отозвать все сеансы Supabase Auth.',
  pocu_id_sessions_must_be_revoked: 'Сначала необходимо отозвать все активные сеансы Pocu ID.',
  connected_apps_must_be_revoked: 'Сначала необходимо отозвать подключения приложений.',
  pocu_music_handshake_required: 'Для Pocu Music требуется отдельное согласование удаления данных.',
  pocu_music_deletion_failed: 'Pocu Music не подтвердил удаление данных. Повторите подготовку после восстановления связи.',
  pocu_music_identity_not_found: 'Не удалось однозначно сопоставить подключённый аккаунт Pocu Music. Удаление остановлено.',
  pocu_market_deletion_failed: 'Pocu Market не подтвердил анонимизацию данных. Удаление Pocu ID остановлено; повторите подготовку после проверки ошибки.',

  pending_authorization_codes_must_expire_or_be_revoked: 'Есть действующие OAuth-коды авторизации.',
  avatar_objects_must_be_removed: 'Перед удалением необходимо удалить файлы аватаров из хранилища.',
  other_storage_objects_require_review: 'Найдены файлы пользователя в других хранилищах. Требуется отдельная проверка; сторонние данные не удаляются автоматически.',
};

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}
function shortId(value: string | null) { return value ? value.slice(0, 8) : 'Удалён'; }

export default function AdminPage() {
  const supabase = getSupabaseBrowser();
  const [tab, setTab] = useState<Tab>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [deletions, setDeletions] = useState<DeletionRequest[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [preflightBusyId, setPreflightBusyId] = useState('');
  const [cleanupBusyId, setCleanupBusyId] = useState('');
  const [preflights, setPreflights] = useState<Record<string, DeletionPreflight>>({});
  const [cleanups, setCleanups] = useState<Record<string, DeletionCleanup>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const invoke = useCallback(async <T,>(action: string, extra: Record<string, unknown> = {}): Promise<T> => {
    const { data, error: invokeError } = await supabase.functions.invoke('pocu-id-admin', { body: { action, ...extra } });
    let payload: ({ error?: string; message?: string } & Record<string, unknown>) | null = data as ({ error?: string; message?: string } & Record<string, unknown>) | null;
    if (invokeError) {
      const context = (invokeError as { context?: unknown }).context;
      if (context instanceof Response) {
        try { payload = await context.clone().json(); } catch { /* use generic error below */ }
      }
    }
    if (payload?.error) {
      const messages: Record<string, string> = {
        admin_required: 'Для этого аккаунта не назначены права администратора.',
        mfa_required: 'Для доступа к панели необходимо включить 2FA и пройти проверку.',
        reauthentication_required: 'Для этого действия нужно заново подтвердить вход. Если включена 2FA, используйте приложение-аутентификатор.',
        cannot_prepare_own_account: blockerLabels.cannot_prepare_own_account,
        pocu_music_handshake_required: blockerLabels.pocu_music_handshake_required,
        pocu_market_deletion_failed: blockerLabels.pocu_market_deletion_failed,
        request_must_be_in_review: blockerLabels.request_must_be_in_review,
        unauthorized: 'Сессия истекла. Войдите в Pocu ID заново.',
      };
      throw new Error(messages[payload.error] || 'Административный сервис отклонил запрос.');
    }
    if (invokeError) throw new Error(invokeError.message || 'Не удалось связаться с административным сервисом.');
    return payload as T;
  }, [supabase]);

  const loadOverview = useCallback(async () => setOverview(await invoke<Overview>('overview')), [invoke]);
  const loadUsers = useCallback(async (term = '') => setUsers((await invoke<{ users: AdminUser[] }>('users', { search: term })).users), [invoke]);
  const loadDeletions = useCallback(async () => setDeletions((await invoke<{ requests: DeletionRequest[] }>('deletions')).requests), [invoke]);
  const loadAudit = useCallback(async () => setEvents((await invoke<{ events: AuditEvent[] }>('audit')).events), [invoke]);

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { await Promise.all([loadOverview(), loadUsers(''), loadDeletions(), loadAudit()]); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось загрузить административные данные.'); }
    finally { setLoading(false); }
  }, [loadAudit, loadDeletions, loadOverview, loadUsers]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  useEffect(() => {
    if (tab !== 'users') return;
    const timer = window.setTimeout(() => { void loadUsers(search).catch(reason => setError(reason instanceof Error ? reason.message : 'Поиск не выполнен.')); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, tab, loadUsers]);

  async function changeStatus(request: DeletionRequest, status: string) {
    if (!window.confirm(`Изменить статус запроса на «${labels[status]}»?`)) return;
    setBusyId(request.id); setError(''); setNotice('');
    try {
      await invoke('update_deletion_status', { request_id: request.id, status });
      setPreflights(current => {
        const next = { ...current };
        delete next[request.id];
        return next;
      });
      await Promise.all([loadDeletions(), loadOverview(), loadAudit()]);
      setNotice('Статус запроса обновлён, действие записано в журнал.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось обновить статус.'); }
    finally { setBusyId(''); }
  }

  async function runDeletionPreflight(request: DeletionRequest) {
    setPreflightBusyId(request.id); setError(''); setNotice('');
    setPreflights(current => {
      const next = { ...current };
      delete next[request.id];
      return next;
    });
    try {
      const result = await invoke<{ preflight: DeletionPreflight }>('deletion_preflight', { request_id: request.id });
      setPreflights(current => ({ ...current, [request.id]: result.preflight }));
      setNotice('Проверка завершена. Никакие данные не изменялись.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось проверить запрос.'); }
    finally { setPreflightBusyId(''); }
  }

  async function executeDeletion(request: DeletionRequest) {
    const recoveryOnly = !request.user_id && !!request.execution_target_user_id;
    const confirmed = window.confirm(
      recoveryOnly
        ? 'Аккаунт уже удалён из Supabase Auth. Сейчас будет выполнена только повторная проверка и закрытие заявки. Другие данные не удаляются.'
        : 'ВНИМАНИЕ: это необратимое действие. Будет удалён аккаунт Pocu ID, данные аккаунта Pocu Music и персональные данные в Pocu Market. История заказов Pocu Market останется в обезличенном виде. Продолжить?'
    );
    if (!confirmed) return;
    const finalConfirmed = window.confirm(
      recoveryOnly
        ? 'Подтвердите завершение заявки. Сервер удостоверится, что аккаунт уже отсутствует.'
        : 'Подтвердите финальное удаление. Сервер повторно проверит сеансы, приложения, OAuth-коды и файлы. Данные Pocu Market уже должны быть обезличены, история заказов сохранена. Для выполнения нужна свежая проверка MFA.'
    );
    if (!finalConfirmed) return;
    setCleanupBusyId(request.id); setError(''); setNotice('');
    try {
      const response = await invoke<{ result: { deleted: boolean; finalized?: boolean; recovered?: boolean; recoverable?: boolean } }>(
        'execute_deletion', { request_id: request.id }
      );
      await Promise.all([loadDeletions(), loadOverview(), loadAudit()]);
      setNotice(response.result.finalized
        ? 'Аккаунт Pocu ID удалён. Запрос закрыт, событие сохранено в журнале. Pocu Music удалён, персональные данные Pocu Market обезличены, история заказов сохранена.'
        : 'Аккаунт удалён. Завершение заявки ожидает повторной синхронизации; повторите проверку, данные аккаунта уже удалены.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось удалить аккаунт.'); }
    finally { setCleanupBusyId(''); }
  }

  async function prepareDeletion(request: DeletionRequest) {
    const confirmed = window.confirm(
      'Подготовить удаление аккаунта?\n\nБудут отозваны сеансы Pocu ID и Supabase Auth, отключены приложения, аннулированы OAuth-коды и удалены аватары. Данные Pocu Music будут удалены, а персональные данные Pocu Market — обезличены. История заказов сохранится без привязки к пользователю.\n\nСам аккаунт Pocu ID на этом этапе НЕ удаляется. Для продолжения потребуется свежая проверка MFA.'
    );
    if (!confirmed) return;
    setCleanupBusyId(request.id); setError(''); setNotice('');
    try {
      const response = await invoke<{ result: { cleanup: DeletionCleanup; preflight: DeletionPreflight; note: string } }>(
        'prepare_deletion', { request_id: request.id }
      );
      setCleanups(current => ({ ...current, [request.id]: response.result.cleanup }));
      setPreflights(current => ({ ...current, [request.id]: response.result.preflight }));
      await Promise.all([loadDeletions(), loadOverview(), loadAudit()]);
      setNotice('Подготовка выполнена: данные Pocu Music удалены, персональные данные Pocu Market обезличены, история заказов сохранена. Аккаунт Pocu ID пока не удалён.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось подготовить удаление.');
    } finally { setCleanupBusyId(''); }
  }

  const maxGrowth = useMemo(() => Math.max(1, ...(overview?.growth.map(item => item.users) ?? [1])), [overview]);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Обзор' }, { id: 'users', label: 'Пользователи' },
    { id: 'deletions', label: 'Удаление аккаунтов' }, { id: 'audit', label: 'Журнал действий' },
  ];

  return <main className="admin-shell">
    <header className="admin-header">
      <Link href="/dashboard/" className="admin-brand"><span className="admin-brand-mark">P</span><span><strong>POCU ID</strong><small>ADMIN CONSOLE</small></span></Link>
      <div className="admin-header-right"><span className="admin-secure"><i /> Защищённая зона</span><Link href="/dashboard/" className="admin-back">В личный кабинет ↗</Link></div>
    </header>
    <div className="admin-content">
      <div className="admin-heading">
        <div><span className="admin-eyebrow">УПРАВЛЕНИЕ ЭКОСИСТЕМОЙ</span><h1>Администрирование</h1><p>Пользователи, безопасность и жизненный цикл аккаунтов Pocu ID.</p></div>
        <button type="button" className="admin-refresh" onClick={() => void refresh()} disabled={loading}>↻ <span>Обновить</span></button>
      </div>
      <nav className="admin-tabs" aria-label="Разделы администратора">
        {tabs.map(item => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={tab === item.id ? 'is-active' : ''}>{item.label}</button>)}
      </nav>
      {error && <div role="alert" className="admin-alert admin-alert-error"><strong>Не удалось выполнить запрос</strong><span>{error}</span></div>}
      {notice && <div role="status" className="admin-alert admin-alert-success">{notice}</div>}
      {loading ? <div className="admin-loading"><span className="admin-spinner" /> Проверяем права и загружаем данные…</div>
      : error && !overview ? <section className="admin-access-card"><div className="admin-access-icon">⌑</div><h2>Доступ ограничен</h2><p>{error}</p><p className="admin-muted">Панель доступна только аккаунтам с серверной ролью администратора и подтверждённой двухфакторной аутентификацией.</p><Link href="/dashboard/security/" className="admin-primary-link">Настроить безопасность</Link></section>
      : <>
        {tab === 'overview' && overview && <section className="admin-view">
          <div className="admin-stat-grid">
            <Stat label="Всего пользователей" value={overview.stats.totalUsers} detail={`+${overview.stats.todayUsers} сегодня`} icon="♙" />
            <Stat label="Подтверждённая почта" value={overview.stats.verifiedUsers} detail={overview.stats.totalUsers ? `${Math.round(overview.stats.verifiedUsers / overview.stats.totalUsers * 100)}% аудитории` : 'Пока нет аккаунтов'} icon="✓" />
            <Stat label="Активные сеансы" value={overview.stats.activeSessions} detail="По данным Supabase Auth" icon="◉" />
            <Stat label="Запросы на удаление" value={overview.stats.pendingDeletions} detail="Ожидают завершения" icon="⌫" alert={overview.stats.pendingDeletions > 0} />
          </div>
          <div className="admin-panel-grid">
            <section className="admin-panel"><div className="admin-panel-title"><div><span className="admin-eyebrow">ДИНАМИКА</span><h2>Регистрации за 14 дней</h2></div><span className="admin-panel-meta">Новые аккаунты</span></div>
              <div className="admin-growth-chart">{overview.growth.map(item => <div className="admin-growth-col" key={item.date} title={`${item.date}: ${item.users}`}><span className="admin-growth-value">{item.users || ''}</span><div className="admin-growth-track"><i style={{ height: `${Math.max(5, item.users / maxGrowth * 100)}%` }} /></div><small>{new Date(item.date + 'T12:00:00').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}</small></div>)}</div>
            </section>
            <section className="admin-panel"><div className="admin-panel-title"><div><span className="admin-eyebrow">ЭКОСИСТЕМА</span><h2>Текущая активность</h2></div></div>
              <Metric label="Подключённые приложения" value={overview.stats.activeApps} /><Metric label="Входы за 14 дней" value={overview.stats.recentLogins} /><Metric label="Новые аккаунты сегодня" value={overview.stats.todayUsers} /><Metric label="Заявки на удаление" value={overview.stats.pendingDeletions} />
            </section>
          </div>
          <section className="admin-panel"><div className="admin-panel-title"><div><span className="admin-eyebrow">ОБРАБОТКА ЗАЯВОК</span><h2>Статусы удаления</h2></div><button className="admin-text-button" onClick={() => setTab('deletions')}>Открыть очередь ↗</button></div>
            <div className="admin-status-summary">{Object.entries(labels).map(([key, label]) => <div key={key} className="admin-status-summary-item"><i className={`admin-status-dot ${tones[key]}`} /><span>{label}</span><strong>{overview.deletionStatuses[key] ?? 0}</strong></div>)}</div>
          </section>
        </section>}

        {tab === 'users' && <section className="admin-view"><div className="admin-panel">
          <div className="admin-panel-title"><div><span className="admin-eyebrow">УЧЁТНЫЕ ЗАПИСИ</span><h2>Пользователи Pocu ID</h2></div><span className="admin-panel-meta">Последние 100 аккаунтов</span></div>
          <input className="admin-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Поиск по email, имени или username…" />
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Пользователь</th><th>Email</th><th>Статус</th><th>Регистрация</th><th>ID</th></tr></thead><tbody>
            {users.map(user => <tr key={user.id}><td><strong>{user.display_name || user.username}</strong><small>@{user.username}</small></td><td>{user.email || '—'}</td><td><span className={user.email_verified ? 'admin-pill admin-pill-good' : 'admin-pill admin-pill-muted'}>{user.email_verified ? 'Подтверждён' : 'Не подтверждён'}</span></td><td>{dateLabel(user.created_at)}</td><td><code>{shortId(user.id)}</code></td></tr>)}
            {!users.length && <tr><td colSpan={5} className="admin-empty">Пользователи не найдены.</td></tr>}
          </tbody></table></div>
        </div></section>}

        {tab === 'deletions' && <section className="admin-view">
          <div className="admin-panel"><div className="admin-panel-title"><div><span className="admin-eyebrow">ЖИЗНЕННЫЙ ЦИКЛ АККАУНТА</span><h2>Очередь запросов на удаление</h2><p>Два этапа: подготовка и отдельное необратимое удаление с повторной MFA-проверкой. Данные Pocu Music удаляются, персональные данные Pocu Market обезличиваются с сохранением истории заказов.</p></div><span className="admin-panel-meta">{deletions.length} записей</span></div>
            <div className="admin-deletion-list">{deletions.map(request => <article className="admin-deletion-row" key={request.id}>
              <div className="admin-deletion-main"><div className="admin-deletion-user"><strong>{request.profile?.display_name || request.profile?.username || 'Аккаунт удалён'}</strong><span>{request.profile?.email || 'Профиль больше недоступен'}</span></div><span className={`admin-status-pill ${tones[request.status] || 'admin-status-muted'}`}>{labels[request.status] || request.status}</span></div>
              <div className="admin-deletion-meta"><span>Запрошено: {dateLabel(request.requested_at)}</span><span>ID: <code>{shortId(request.user_id || request.execution_target_user_id)}</code></span><span>Обновлено: {dateLabel(request.updated_at)}</span></div>
              {request.failure_code && <p className="admin-failure-note">Код ошибки: {request.failure_code}</p>}
              {(request.user_id || request.execution_target_user_id) && <div className="admin-actions">{request.user_id && <button type="button" disabled={preflightBusyId === request.id || cleanupBusyId === request.id} onClick={() => void runDeletionPreflight(request)}>{preflightBusyId === request.id ? 'Проверяем…' : 'Проверить готовность'}</button>}{request.user_id && request.status === 'reviewing' && <button type="button" disabled={cleanupBusyId === request.id || preflightBusyId === request.id} onClick={() => void prepareDeletion(request)}>{cleanupBusyId === request.id ? 'Подготавливаем…' : 'Подготовить удаление'}</button>}{request.status === 'processing' && ((request.user_id && preflights[request.id]?.canProceed) || (!request.user_id && request.execution_target_user_id)) && <button type="button" className="admin-danger-button" disabled={cleanupBusyId === request.id || preflightBusyId === request.id} onClick={() => void executeDeletion(request)}>{cleanupBusyId === request.id ? 'Обрабатываем…' : request.user_id ? 'Удалить аккаунт навсегда' : 'Завершить заявку'}</button>}</div>}
              {cleanups[request.id] && <div className="admin-note"><strong>Подготовка Pocu ID выполнена</strong><div>Отозвано сеансов Supabase Auth: {cleanups[request.id]?.revokedAuthSessions} · сеансов Pocu ID: {cleanups[request.id]?.revokedPocuIdSessions}</div><div>Отключено приложений: {cleanups[request.id]?.revokedConnectedApps} · аннулировано OAuth-кодов: {cleanups[request.id]?.invalidatedAuthorizationCodes}</div><div>Удалено файлов аватаров: {cleanups[request.id]?.removedAvatarObjects}</div>{cleanups[request.id]?.preservedPocuMusicConnections.length > 0 && <div>Pocu Music оставлен без изменений: {cleanups[request.id]?.preservedPocuMusicConnections.join(', ')}</div>}{cleanups[request.id]?.marketDeletion && <><div><strong>Pocu Market:</strong> заказов сохранено: {cleanups[request.id]?.marketDeletion?.ordersPreserved ?? 0} · значений обезличено: {cleanups[request.id]?.marketDeletion?.fieldValuesAnonymized ?? 0}</div><div>Сообщений обезличено: {cleanups[request.id]?.marketDeletion?.messagesAnonymized ?? 0} · файлов удалено: {cleanups[request.id]?.marketDeletion?.filesRemoved ?? 0} · объектов хранилища: {cleanups[request.id]?.marketDeletion?.storageObjectsRemoved ?? 0}</div><div>Уведомлений удалено: {cleanups[request.id]?.marketDeletion?.notificationsRemoved ?? 0}</div></>}<small>Аккаунт Pocu ID ещё не удалён.</small></div>}
              {preflights[request.id] && <div className="admin-note">
                <strong>{preflights[request.id].canProceed ? 'Предварительные проверки пройдены' : 'Есть условия для обработки'}</strong>
                <div>Аккаунт существует: {preflights[request.id].checks.accountExists ? 'да' : 'нет'} · Статус позволяет продолжить: {preflights[request.id].checks.requestReadyForDeletion ? 'да' : 'нет'}</div>
                <div>Сеансы Supabase Auth: {preflights[request.id].checks.authSessionsToRevoke} · Сеансы Pocu ID: {preflights[request.id].checks.pocuIdSessionsToRevoke}</div>
                <div>Подключённые приложения: {preflights[request.id].checks.activeConnectedApps}</div>
                <div>Ожидающие OAuth-коды: {preflights[request.id].checks.pendingAuthorizationCodes} · Файлы аватаров: {preflights[request.id].checks.avatarObjects} · Файлы в других хранилищах: {preflights[request.id].checks.otherStorageObjects}</div>
                {preflights[request.id].checks.activePocuMusicConnections.length > 0 && <div>Подключение Pocu Music требует отдельного согласованного процесса.</div>}
                {preflights[request.id].blockers.length > 0 && <div><strong>Что необходимо сделать:</strong><ul>{preflights[request.id].blockers.map(blocker => <li key={blocker}>{blockerLabels[blocker] || 'Дополнительная проверка: ' + blocker}</li>)}</ul></div>}
                <small>{preflights[request.id].note}</small>
              </div>}
              {!!transitions[request.status]?.length && <div className="admin-actions">{transitions[request.status].map(next => <button key={next} type="button" disabled={busyId === request.id} onClick={() => void changeStatus(request, next)}>{busyId === request.id ? 'Сохраняем…' : labels[next]}</button>)}</div>}
            </article>)}
            {!deletions.length && <div className="admin-empty">Запросов на удаление пока нет.</div>}</div>
          </div>
          <div className="admin-note"><strong>Важно:</strong> подготовка включает удаление данных Pocu Music и анонимизацию персональных данных Pocu Market с сохранением истории заказов. Если один из сервисов не подтверждает обработку, финальное удаление Pocu ID останавливается. Сам аккаунт Pocu ID удаляется только после успешной повторной проверки всех условий и MFA.</div>
        </section>}

        {tab === 'audit' && <section className="admin-view"><div className="admin-panel">
          <div className="admin-panel-title"><div><span className="admin-eyebrow">ПРОЗРАЧНОСТЬ</span><h2>Журнал действий администраторов</h2></div><span className="admin-panel-meta">Последние 50 событий</span></div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Событие</th><th>Администратор</th><th>Аккаунт</th><th>Время</th></tr></thead><tbody>
            {events.map(event => <tr key={event.id}><td><strong>{event.action === 'deletion_status_changed' ? 'Изменён статус удаления' : event.action === 'deletion_cleanup_prepared' ? 'Подготовлены данные для удаления' : event.action === 'pocu_music_account_deleted' ? 'Данные Pocu Music удалены' : event.action === 'pocu_music_deletion_checked' ? 'Проверена связь с Pocu Music' : event.action === 'pocu_market_account_anonymized' ? 'Данные Pocu Market обезличены' : event.action === 'deletion_admin_role_revoked' ? 'Роль администратора отозвана' : event.action === 'deletion_execution_started' ? 'Запущено окончательное удаление' : event.action === 'account_deleted' ? 'Аккаунт удалён' : event.action}</strong><small>{event.action === 'deletion_cleanup_prepared' || event.action === 'pocu_music_account_deleted' || event.action === 'pocu_music_deletion_checked' || event.action === 'pocu_market_account_anonymized' || event.action === 'deletion_admin_role_revoked' || event.action === 'deletion_execution_started' || event.action === 'account_deleted' ? `Заявка: ${String(event.metadata.request_id || '—')}` : `${String(event.metadata.from || '—')} → ${String(event.metadata.to || '—')}`}</small></td><td><code>{shortId(event.actor_user_id)}</code></td><td><code>{shortId(event.target_user_id)}</code></td><td>{dateLabel(event.created_at)}</td></tr>)}
            {!events.length && <tr><td colSpan={4} className="admin-empty">Административных действий пока нет.</td></tr>}
          </tbody></table></div>
        </div></section>}
      </>}
      <footer className="admin-footer">Pocu ID Admin · Доступ защищён серверной проверкой роли и MFA</footer>
    </div>
  </main>;
}

function Stat({ label, value, detail, icon, alert = false }: { label: string; value: number; detail: string; icon: string; alert?: boolean }) {
  return <article className={`admin-stat-card ${alert ? 'is-alert' : ''}`}><div className="admin-stat-top"><span>{label}</span><i>{icon}</i></div><strong>{value.toLocaleString('ru-RU')}</strong><small>{detail}</small></article>;
}
function Metric({ label, value }: { label: string; value: number }) {
  return <div className="admin-metric"><span>{label}</span><strong>{value.toLocaleString('ru-RU')}</strong></div>;
}
