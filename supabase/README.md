# Pocu ID — dedicated Supabase backend

- Project: `tpkirrvhojtukzldalvj` (Pocu ID, eu-central-1).
- Pocu Music is separate: `klxfjojwhnxoushohzao`. Do not reuse its project or credentials.
- Core schema and user-scoped RLS policies are tracked in `supabase/migrations/`.
- The browser uses only the publishable key. Service-role credentials remain inside Supabase Edge Functions.
- `pocu-id-oidc` implements OAuth authorization code + PKCE, token, userinfo and JWKS endpoints. Client registrations must be inserted into `pocu_id_oauth_clients`.
- Never commit service-role keys, database passwords, `.env` files, or private signing keys.
