# Tour Booking Management

A web application for tour and transfer companies to take, track and confirm bookings across airport transfers, car tours, taxis and scheduled tours, with driver quoting, guest confirmation and calendar hand-off.

## Features

- **Bookings by service type**: airport pickup/drop-off, car tour, taxi, scheduled tour. Each has a driver tab (quote request, dispatch, confirmation) and a guest tab (quote notice, confirmation).
- **AI auto-analysis**: paste a customer message and a rule-based parser (with optional Gemini assistance) fills the booking form. Rule results always take priority over AI output.
- **Quote comparison**: import supplier rate tables and compare options with filters.
- **History**: per-user and all-user booking history, edit, delete, and push to Google Calendar.
- **Roles and permissions**: Admin, Manager, Staff, with a per-user allow/deny matrix and a settings screen to manage it. Enforced in the UI, the API and database row-level security.
- **Accounts**: invited accounts, Google sign-in, optional username sign-up with admin approval, access requests.
- **Audit log** for settings and account changes.
- **Multi-language interface**.

## Stack

| Layer | Technology |
|---|---|
| Front end | Single-page app (React components, no build step), `index.html` + `src/` |
| API | Cloudflare Pages Functions (`functions/api/v2/*`) |
| Database and auth | Supabase (Postgres, Auth, Row Level Security) |
| Optional integrations | Google Calendar / Drive / Sheets, Gemini, Firebase, Cloudflare Turnstile |
| Tooling | Node 20+, Wrangler |

## Quick start

**Demo mode (no database, no accounts to create):**

```bash
npm run demo                       # http://localhost:8788
```

With no Supabase settings the app runs entirely in the browser: bookings, history, users, settings and the rule-based AI parser all work against `localStorage`. Sign in as `admin` / `admin1234`, `manager` / `manager1234` or `staff` / `staff1234`. Google sign-in, quote import, calendar push and Gemini are unavailable in demo mode.

**With Supabase and Cloudflare:**

```bash
npm install
cp config.example.js config.js     # optional integrations
cp .env.example .dev.vars          # fill SUPABASE_ACCESS_TOKEN, then:
SUPER_ADMIN_EMAIL=you@example.com npm run setup
npm run dev                        # http://localhost:8788
```

See [docs/SETUP.md](docs/SETUP.md) for details, manual setup and deployment.

## Project layout

```
index.html            application shell and views
demo-boot.js          switches the app to demo mode when no backend is configured
patches/              runtime module loaded by index.html
src/                  components, routes, shared libraries, server services
functions/api/        Cloudflare Pages Functions (REST API under /api/v2)
supabase/migrations/  ordered SQL migrations (0001 to 0005)
scripts/              setup, checks and verification scripts
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run demo` | Static server, demo mode (no backend) |
| `npm run dev` | Local Pages dev server |
| `npm run setup` | Apply migrations, configure Auth, create the first admin, register secrets |
| `npm run check` | Syntax check, unit checks, Functions bundle build |
| `npm run keygen` | Generate a `SETTINGS_MASTER_KEY` |
