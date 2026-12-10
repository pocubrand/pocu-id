'use client';

export function RetryButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className={className}
    >
      Обновить
    </button>
  );
}
