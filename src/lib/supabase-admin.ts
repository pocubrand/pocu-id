import 'server-only';

// src/lib/supabase-admin.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdmin) return cachedAdmin;

  const supabaseUrl = process.env.SUPABASE_URL!;
  const supabaseSecretKey = process.env.SUPABASE_SERVICE_ROLE_KEY!; // сюда кладём sb_secret_...

  cachedAdmin = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        // Ключ нового формата должен идти в apikey, а не в Authorization
        apikey: supabaseSecretKey,
      },
    },
  });

  return cachedAdmin;
}
