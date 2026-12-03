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
- `givways-api` — public campaign data and authenticated campaign/entry operations.
- `givways-draw` — secure campaign draw, restricted to administrators.

## Local development
```bash
npm install
npm run dev
```

The frontend Supabase URL and publishable key are hardcoded in `src/App.tsx` for the public GitHub Pages build. The publishable key is intended for browser use; database access must remain protected by RLS and server-side authorization. Never expose the Supabase service-role key or `GIVWAYS_JWT_SECRET` in frontend code.

Configure these secrets in Supabase Edge Function Secrets:
- `GIVWAYS_JWT_SECRET` — strong random signing secret shared by the custom-auth functions.
- `GIVWAYS_ALLOWED_ORIGINS` — comma-separated allowed origins, including `https://alfazarqom.github.io` and the local development origin if needed.

## GitHub Pages
- Production URL: https://alfazarqom.github.io/giveaways/
- Source branch: `main`
- Vite base path: `/giveaways/`
- Routing: `HashRouter`, compatible with static hosting.
- Workflow: `.github/workflows/ci-pages.yml`
- Every push to `main` runs typecheck, Vite build, Edge Function checks, then deploys `dist` to GitHub Pages after validation passes.

In repository settings, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** if it is not already selected.

## Supabase production
Project: `mvwflakurihhakdrlteg`  
URL: https://mvwflakurihhakdrlteg.supabase.co

The Giveaway migration has been applied and the `givways-auth`, `givways-api`, and `givways-draw` Edge Functions have been deployed to this project.
