import { getSupabaseBrowser } from '@/lib/supabase-browser';

export async function recordPocuIdLogin() {
  const supabase = getSupabaseBrowser();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) return;

  const { error } = await supabase.functions.invoke('pocu-id-security', {
    body: { action: 'record' },
  });
  if (error) {
    // A login must not be blocked by an audit-log outage.
    console.warn('Pocu ID security history could not be updated:', error.message);
  }
}
