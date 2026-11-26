# @qcut/web: super-admin portal and public legal pages

Next.js 15 (App Router), React 19, Tailwind 4, TanStack Query and socket.io-client. The web app is **admin-only**. The only public pages are the static landing page at `/` and the legal pages. Built against `docs/API.md` and the `@qcut/shared` schemas, config catalogue, error codes and i18n.

## Run

```bash
npm run build:shared              # once, from the repo root (@qcut/shared is consumed from dist)
npm run dev -w @qcut/web          # http://localhost:3100
npm run typecheck -w @qcut/web    # next typegen && tsc --noEmit
npm run build -w @qcut/web && npm run start -w @qcut/web
```

The API is expected on `http://localhost:4100/api/v1`. Copy `.env.example` to `.env.local` to override it. Container builds set `NEXT_OUTPUT=standalone` and run `node .next/standalone/apps/web/server.js`.

## Environment (`.env.example`, API.md §14)

| Variable | Default | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:4100/api/v1` | Alias: `NEXT_PUBLIC_API_URL` |
| `NEXT_PUBLIC_SOCKET_URL` | API origin | The client connects to the `/rt` namespace |
| `NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY` | empty | Referrer-restricted, Maps JavaScript API only. When empty, maps show coordinates plus an "add a Maps key" note. Alias: `NEXT_PUBLIC_GOOGLE_MAPS_KEY` |
| `NEXT_PUBLIC_PLAY_STORE_URL` | empty | Google Play listing for the landing page. Empty = "Coming soon on Google Play", no link |
| `NEXT_PUBLIC_SITE_URL` | empty | Public origin for canonical and Open Graph URLs on the landing page |
| `PORT` | `3100` | The npm scripts pass `-p 3100` |

## Sign-in and roles

Staff sign in with email and password, then a 6-digit authenticator (TOTP) code (ADM-08). With the API's `OTP_DEV_ECHO=true`, the code step shows the dev TOTP (`devTotp`) with a "Use" button. Sessions sign out after 30 minutes idle. The profile and role come from `GET /admin/me`; an `AGENT_SCOPE` answer confirms a field agent.

New staff: an admin creates the account at `/admin/staff` and hands over the one-time setup link (`/setup#token=…`, 72 h). On `/setup` the person adds the secret to an authenticator app, then sets a password with a current code and is signed in. "New setup link" on the staff page resets a lost password or authenticator.
- `SUPER_ADMIN` lands on `/admin`. The sealed compliance log appears only for accounts with the `COMPLIANCE_READER` capability.
- `AGENT` (field agent) lands on `/agent`. Agents can only create draft salons, capture on-site pins and add photos. Every `/admin` route redirects them back.

These UI gates are a convenience. The API enforces roles on every call.

## Routes

| Route | Purpose |
|---|---|
| `/` | Public landing page (static, indexable): what QCut does for customers and salon owners, the Kolkata pilot, FAQ. Code in `src/components/landing/`. A discreet "Staff sign in" link in the header and footer goes to `/login` |
| `/login` | Email + password, then TOTP. An already signed-in session goes straight to its home (`/admin` or `/agent`) |
| `/setup` | Public staff enrolment with a setup token |
| `/admin` | Dashboard: 6 live tiles (incl. completed today) over the socket `admin` room, zone filter, pilot seed targets |
| `/admin/salons`, `/admin/salons/[id]` | Search and filters. The detail page has profile, pin map, the read-only live owner board (`GET /admin/salons/:id/queue` + `salon:<id>:owner`) with admin Remove per entry, ratings, actions, per-salon config and history |
| `/admin/verification` | BR-20 queue against the 48 h target |
| `/admin/users` | Exact-phone account search, misses, block/lift, force logout, audited role conversion (L1) |
| `/admin/feedback` | Hide a comment, exclude a rating |
| `/admin/config` | Global values, locks and feature flags rendered from the shared catalogue. Edits show a diff and need a note before saving. Includes change history and revert |
| `/admin/zones` | Zones, areas and CSV import with preview |
| `/admin/reference` | Service templates, feedback tags, read-only notification templates |
| `/admin/staff` | List, create (one-time setup link), new setup link, deactivate |
| `/admin/audit` | Audit log viewer |
| `/admin/compliance` | Sealed compliance log (ADM-09): request list with approve buttons, audited read-only record view |
| `/agent`, `/agent/new`, `/agent/drafts/[id]` | Restricted field-agent UI |
| `/legal/[en\|bn\|hi]/[privacy\|terms\|grievance\|delete-account]` | Public legal pages and the Google Play account-deletion form. `/privacy`, `/terms`, `/grievance` and `/delete-account` redirect to the English pages |

## Brand

The palette is Okidoc's navy/teal (PRD §12). Primary buttons are tealDeep `#0A766C` with white text. The purple-to-pink scissor-Q appears only in `public/qcut-logo.png` and `src/app/icon.svg`. On the navy sidebar the logo sits on a white plate until the on-dark variant exists (PRD §12, Q3).
