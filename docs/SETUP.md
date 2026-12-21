# Setup

## Requirements

- Node.js 20+
- A Supabase project
- A Cloudflare account (for deployment)

## Automatic setup

1. `npm install`
2. `cp .env.example .dev.vars` and set `SUPABASE_ACCESS_TOKEN` (and `SUPABASE_PROJECT_REF` if the account has several projects). Set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` to enable Google sign-in.
3. `SUPER_ADMIN_EMAIL=you@example.com npm run setup` (add `-- --no-cloudflare` to skip registering Pages secrets).

The script applies `supabase/migrations/*.sql`, adds redirect URLs, creates the first administrator, writes `.dev.vars` and registers the Pages secrets. It can be re-run safely. Set `PAGES_PROJECT` and `SITE_URL` first if your Pages project name differs from `tour-booking-management`.

## Manual setup

1. Run the migrations in order in the Supabase SQL editor. Before the first one, run:
   `alter database postgres set app.super_admin_email = 'you@example.com';`
   That address becomes the protected administrator account.
2. Register these secrets on the Pages project: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SETTINGS_MASTER_KEY` (from `npm run keygen`). `TURNSTILE_SITE_KEY` is optional.
3. Create the administrator in Supabase Auth with `app_metadata` set to `{"app":{"invited":true,"username":"admin","display_name":"Administrator","role":"ADMIN"}}`, or sign in with Google using that email.

## Optional integrations

Copy `config.example.js` to `config.js` and fill in what you use: Google OAuth client, Drive folder and API key, driver Sheet and database file ids, Calendar ids per service, Firebase web config. Gemini and other API credentials are entered later in Settings and stored encrypted with `SETTINGS_MASTER_KEY`.

## Deploy

Connect the repository to Cloudflare Pages with no build command and output directory `.`, or run `npx wrangler pages deploy .`.

## Checks

`npm run check` runs a syntax check on all JS, the unit verification scripts and a Pages Functions bundle build.

## Demo mode

`demo-boot.js` checks `/api/public-config` on load. If the endpoint is missing or returns no `supabaseUrl` / `supabaseAnonKey`, requests to `/api/log` and `/api/v2/*` are answered in the browser by `src/lib/demoBackend.js`, which stores accounts, permissions, settings, sidebar layout and booking history in `localStorage`. Demo accounts: `admin` / `admin1234`, `manager` / `manager1234`, `staff` / `staff1234`. Clear the site's local storage to reset. A deployment that is missing its Supabase variables therefore starts in demo mode instead of failing.
