# QCut

> **Your turn, on time.** A live walk-in queue for salons and beauty parlours in India. The pilot runs in Kolkata.

This repo holds the v1 scope of [docs/PRD.md](docs/PRD.md) (v0.4). The API contract is [docs/API.md](docs/API.md), and PRD interpretations are in [docs/DECISIONS.md](docs/DECISIONS.md).

| Part | Path | Stack |
|---|---|---|
| API | `apps/api` | Node.js 22, NestJS 11, Prisma 6, PostgreSQL, Socket.IO, in-process jobs |
| Admin web (QCut staff only) | `apps/web` | Next.js (App Router) |
| Mobile app (customer + salon owner) | `apps/mobile` | Bare React Native (React Native CLI, no Expo) |
| Shared rules, queue engine, config, i18n, schemas | `packages/shared` (`@qcut/shared`) | TypeScript, zod, vitest + fast-check |

## Quick start (local development, Windows/macOS/Linux)

You need Node.js 22 or later. You don't need Docker, or a separately installed PostgreSQL or Redis.

```bash
npm install                      # all workspaces (one root node_modules)
npm run build:shared             # compile packages/shared

# 1. Database: embedded PostgreSQL on port 5434 (keep this terminal open)
npm run db:start

# 2. Schema + demo data (new terminal)
cp apps/api/.env.example apps/api/.env     # dev defaults: console SMS/WhatsApp/push, OTP echo
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
npm run db:seed

# 3. API → http://localhost:4100/api/v1   (Socket.IO namespace /rt on http://localhost:4100)
npm run dev:api

# 4. Admin web → http://localhost:3100
npm run dev:web

# 5. Mobile (Metro on port 8098) — see apps/mobile/README.md
npm run dev:mobile
```

Admin web: `npm run dev:web` → http://localhost:3100. Staff sign in with email + password + TOTP; SUPER_ADMIN → /admin, AGENT → /agent. Public legal pages at /legal/{en,bn,hi}/…. See apps/web/README.md.

Mobile setup (Android SDK, Firebase files, the API URL on emulators and phones) is in [apps/mobile/README.md](apps/mobile/README.md).

### Ports

| What | Port |
|---|---|
| API (REST `/api/v1`, Socket.IO `/rt`) | 4100 |
| Admin web | 3100 |
| Metro (React Native) | 8098 |
| PostgreSQL (embedded, dev) | 5434 |

### Demo accounts (seeded, development only)

All phone numbers are fake (`9000000xxx`), and all names are generic. With `OTP_DEV_ECHO=true`:
- App sign-in OTP codes come back in the API response as `devOtp` and are printed in the API log.
- Admin sign-in returns the current TOTP code as `devTotp` from `POST /admin/auth/login`, so no authenticator app is needed in dev. `npm run db:seed` also prints each staff TOTP secret if you want to add it to an authenticator app.

**Admin web (email + password + TOTP)**

| Role | Email | Password | Notes |
|---|---|---|---|
| Super-admin + compliance reader | `super@qcut.local` | `Admin@1234` | Full admin. One of the two `COMPLIANCE_READER`s (ADM-09) |
| Super-admin + compliance reader | `compliance@qcut.local` | `Admin@1234` | The second reader: approves the first one's sealed-log requests |
| Field agent (`AGENT`) | `agent@qcut.local` | `Agent@1234` | Draft salons and on-site pins only (ADM-04). Owns the "Baguiati Smart Salon" draft |

**Mobile app (phone + OTP; owner PIN `1234`)**

| Phone | Role | Salon / notes |
|---|---|---|
| `9000000101` | Owner | **Classic Cuts** (MALE, Gariahat). VERIFIED, with an **open queue day** holding entries in several states (done, serving, called, waiting, approximate location, missed, removed, left) and yesterday's closed day with 5 ratings |
| `9000000102` | Owner | Glow Beauty Parlour (FEMALE, Jadavpur). VERIFIED, privacy board, "Women & kids only", admin-locked grace of 8 min |
| `9000000103` | Owner | Urban Unisex Salon (UNISEX, Salt Lake Sector V). VERIFIED, owner line limit of 8 per chair |
| `9000000104` | Owner | New Town Style Lounge (UNISEX, New Town). VERIFIED, open 11:00–01:00 (past midnight) |
| `9000000105` | Owner | Hatibagan Gents Corner (MALE, Hatibagan). VERIFIED |
| `9000000106` | Owner | Kalighat Trim Point (MALE, Kalighat). VERIFIED, 1 chair |
| `9000000107` | Owner | Shobhabazar Ladies Parlour (FEMALE, Shobhabazar). **Unverified** (SUBMITTED) |
| `9000000108` | Owner | Tollygunge Barber House (MALE, Tollygunge). **SUSPENDED** |
| `9000000109` | Owner | No salon yet: accepts the agent's draft at Owner → drafts |
| `9000000201`–`9000000210` | Customer | "Customer A" … "Customer J" |

The seeded open day at Classic Cuts goes "not responding" a few minutes after seeding (BR-16 owner presence), unless the owner app is open or sends heartbeats.

## Tests and verification

```bash
npm run test -w @qcut/shared               # engine, config, time, geo, schema rules (vitest + fast-check)
npm run test -w @qcut/api                  # integration tests on a throwaway DB "qcut_test" (needs db:start)
npm run typecheck                          # all workspaces
npm run build -w @qcut/api
node apps/api/scripts/smoke.mjs            # end-to-end HTTP + Socket.IO run against a running API + seed (~2 min)
```

The API tests cover the command transaction (locks, idempotency, rollback, publish after commit, D-26), the sweeper (advisory-lock leader, a timer fires once across instances and restarts), config write validation (BR-24 vectors a–c, next-day keys) and auth (OTP, role binding, device limits, refresh rotation).

The smoke test drives these flows through the real HTTP API and the `/rt` socket:
- **Sign-up:** OTP sign-up for owner and customers, admin password + TOTP, staff enrolment with a setup token, device limit, refresh rotation.
- **Salon setup:** register, PIN, hours past midnight, services, on-site pin, photo, submit, then admin verify.
- **Field agent:** a draft for an owner's phone, the agent-only scope, and the owner accepting it.
- **Joins:** owner opens the queue (idempotent), customer discovery and join (radius, notifications, non-queueable service), walk-in, "I'm here".
- **Queue flow:** call/start/done with auto-promotion, feedback after completion only, undo, two concurrent Done taps, not here → missed → back in line, remove → restore.
- **Locks and config:** one active entry across two salons (including simultaneous joins), an admin config lock seen by the owner.
- **Presence and close:** owner offline freeze (≈ 70 s wait), close with the walk-in name purge into the sealed log, the two-person compliance read.
- **Accounts:** audited search, role conversion, force logout, deletion and the 30-day role binding.

## Architecture

```
apps/api/src
  main.ts, config.ts, app.module.ts
  common/            auth guard + @Roles/@Public, error envelope, zod pipe, Prisma, config resolution,
                     audit + sealed log, crypto (HMAC, AES-GCM, TOTP), Idempotency-Key + owner PIN helpers
  modules/
    auth/            phone + OTP, signup (one role per phone, 30-day binding), JWT access + rotating refresh,
                     admin password + TOTP + staff enrolment
    me/              profile, push token, account deletion, web deletion form, client config, health
    discovery/       zones/areas, nearby list/map, salon detail with the join hint, templates, tags
    queue/           queue.service.ts (the §8.1 transaction, open, sweeper pass, presence, publish),
                     snapshot.ts (engine ↔ rows), console (owner commands), customer queue + presence
    owner/           salon setup, hours, services, photos, pin, drafts, owner PIN, owner config
    feedback/        rate after COMPLETED, owner feedback view
    admin/           dashboard, salons, customers, feedback moderation, reference data, config, audit,
                     staff, compliance (sealed log)
    agent/           field-agent drafts
    config/          config writes (admin + owner), history, revert, live push + SYNC
    notifications/   outbox, dispatcher, turn fallback, SMS / WhatsApp / FCM adapters (console in dev)
    realtime/        Socket.IO gateway, namespace /rt
    jobs/            sweeper leader (pg advisory lock), outbox, cutover safety net, retention purges, admin tiles
  prisma/            schema, migrations (raw SQL: one-active-entry index, sealed-log triggers), seed
  scripts/smoke.mjs  end-to-end test
```

**Every queue write** runs one transaction (docs/API.md §8.1):
1. Lock the `User` row first for joins, then the `QueueDay` row (`FOR UPDATE`).
2. Return the stored `CommandLog` response for a repeated `Idempotency-Key`.
3. Call `applyCommand` from `@qcut/shared`.
4. Persist the changed rows, events, outbox notifications, misses and `nextTimerAt`.
5. Commit.
6. Publish to the sockets and kick the outbox, but never when the command emitted no events (D-26).

The partial unique index `QueueEntry_one_active_per_customer` is the backstop for one active entry per customer.

**Timers:** every deadline is a column. A single sweeper (the instance holding `pg_try_advisory_xact_lock`) applies due `TIMER` commands every `SWEEPER_INTERVAL_MS`. Commands are idempotent under the row lock, so restarts and extra instances never double-fire. Set `JOBS_ENABLED=false` on nodes that should run no jobs. Production with several nodes adds the Socket.IO Redis adapter (`REDIS_URL`).

### Where the rules live

| Rule | Place |
|---|---|
| Queue state machine, invariants I1–I8, timers, ETA, views | `packages/shared/src/engine`, `eta.ts` (never re-implemented in the API) |
| Config catalogue, resolution, owner/admin write validation (BR-24) | `packages/shared/src/config` |
| Business day, hours across midnight (BR-01, SAL-02) | `packages/shared/src/time.ts` |
| Location trust, radius, pin, duplicates (BR-18, BR-20) | `packages/shared/src/geo.ts` |
| OTP limits, role binding, device limits, retention days | `packages/shared/src/auth.ts` |
| Misses, auto-block, ratings | `packages/shared/src/misses.ts`, `ratings.ts` |
| Error codes → HTTP, texts (en/bn/hi) | `packages/shared/src/errors.ts`, `i18n.ts` |
| Request/response schemas | `packages/shared/src/schemas.ts` |
| Transactions, persistence, idempotency, publishing | `apps/api/src/modules/queue/queue.service.ts` |
| Retention purges (§10.2) and the sealed log (ADM-09) | `apps/api/src/modules/jobs/jobs.service.ts`, `common/audit.service.ts` |

## Configuration

Copy `apps/api/.env.example` to `apps/api/.env`. The dev defaults are safe:
- `SMS_PROVIDER=console`, `WHATSAPP_PROVIDER=console` and `PUSH_PROVIDER=console` log instead of sending. FCM stays log-only until `PUSH_PROVIDER=fcm` and `FCM_SERVICE_ACCOUNT_JSON` are set.
- `OTP_DEV_ECHO=true` is ignored when `NODE_ENV=production`.

`change-me…` secrets fall back to dev-only values locally and refuse to start in production. Real keys come from the deployment's secret store and are never committed. Google Maps keys are env-only (docs/API.md §14).

## Deployment (Linux server, Docker)

`docker compose up -d --build` runs Postgres, the API and the website on one Linux server. First-time setup is `docker compose run --rm api node dist/cli/bootstrap.js`, which adds the reference data and prints the first super-admin's setup link. The step-by-step guide covers HTTPS, Firebase, backups, updates and the mobile release build: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Never run the demo seed on a server: it wipes every table.

## Source control

- Push company code only to the internal git host: hostnames ending in **`.amat.com`** (for example the internal Azure DevOps Server), or a private/internal IP.
- **Never push or mirror this repo to GitHub, GitLab or Bitbucket.** That covers HTTPS, SSH, `git://`, `file://` remotes and submodules alike.
- If a pre-push hook blocks a push, don't work around it. Raise it.
# QCut
