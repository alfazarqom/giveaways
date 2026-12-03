# Giveaway

Mobile-first PWA for free giveaway campaigns with User and Admin roles.

## Stack
- React + Vite + TypeScript
- Tailwind CSS
- Supabase Database + Edge Functions
- Custom phone/password authentication (no Supabase Auth)
- Hash-based routing for GitHub Pages

## Agreed minimal data model
1. `givways_users` — phone is the primary key; name, password hash, role, status, session version and JSONB metadata.
2. `givways_campaigns` — campaign content, schedule, status and JSONB settings.
3. `givways_prizes` — campaign prizes and quantities.
4. `givways_entries` — one entry per phone per campaign.
5. `givways_winners` — selected entries; an entry can win at most once.

## Edge Functions
- `givways-auth` — register, login and session validation.
- `givways-draw` — secure campaign draw, restricted to administrators.

## Local development
```bash
npm install
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`. Configure Edge Function secrets `GIVWAYS_JWT_SECRET` (at least 32 characters) and `GIVWAYS_ALLOWED_ORIGINS` (comma-separated allowed origins) alongside Supabase's server-provided URL and service-role key. Never expose service-role credentials to the frontend.

## GitHub Pages
The Vite base path is configured for `/giveaways/`. Build with `npm run build`.

## Security notes
- Never commit Supabase service-role keys or JWT secrets.
- Custom authentication secrets must be configured as Supabase Edge Function secrets.
- Keep table access behind the policies and server-side checks in the migration/functions.
- The migration is committed only; it has not been applied to any Supabase project.
