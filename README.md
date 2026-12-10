# Pocu ID — GitHub Pages + Supabase

Static Pocu ID client with a dedicated Supabase backend.

## Architecture
- GitHub Pages hosts the exported Next.js static site at `https://pocubrand.github.io/pocu-id/`.
- Supabase project `tpkirrvhojtukzldalvj` hosts Pocu ID Auth, Postgres, Storage and the `pocu-id-oidc` Edge Function.
- Pocu Music remains in a separate Supabase project (`klxfjojwhnxoushohzao`). No shared database, tables or auth users.
- Browser code uses only the Supabase publishable key. Never expose the service-role key or OIDC private signing key.

## Local build
```powershell
npm ci
npm run build
```
The static output is written to `out/`.

## Deployment
The workflow in `.github/workflows/deploy.yml` builds and deploys the `out/` directory to GitHub Pages when pushed to `main`. Enable GitHub Pages with **GitHub Actions** as the build source in repository settings.

## Supabase setup
The Pocu ID migrations are in `supabase/migrations/`. The deployed Edge Function is `pocu-id-oidc`.
Configure Supabase Auth's Site URL and redirect allowlist to include:
- `https://pocubrand.github.io/pocu-id/`
- `https://pocubrand.github.io/pocu-id/login/`

Register each relying-party OAuth client in `public.pocu_id_oauth_clients` with exact redirect URIs, scopes, and a securely stored client-secret hash for confidential clients.

## Current limitations
The dashboard, profile, settings, avatar upload, Supabase Auth and TOTP MFA use the dedicated Supabase project. OAuth authorization-code + PKCE, token, userinfo and JWKS endpoints are implemented in the Edge Function but require registering clients and end-to-end testing with each relying party. Refresh tokens, backup-code recovery, account deletion workflow, and detailed per-device session controls are not yet implemented.
