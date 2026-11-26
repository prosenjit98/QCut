# Deploying QCut on a Linux server (Docker)

This guide runs the **API**, the **website** (landing page and admin portal) and **PostgreSQL** on one Linux server with Docker Compose. The mobile app is not deployed here. It is built separately and pointed at the API address (section 9).

| Container | What it runs | Port (inside) |
|---|---|---|
| `db` | PostgreSQL 17, with data in the `pgdata` volume | 5432 (not published) |
| `api` | NestJS API, the live queue (Socket.IO on `/rt`) and background jobs (queue sweeper, notification outbox, purges). It applies database migrations when it starts. | 4100 |
| `web` | Next.js landing page (`/`), admin portal (`/admin`, `/agent`, `/login`, `/setup`) and legal pages | 3100 |

Uploaded files, such as salon shop-front photos, are kept in the `uploads` volume.

Files involved: [`Dockerfile`](../Dockerfile), [`docker-compose.yml`](../docker-compose.yml), [`.env.docker.example`](../.env.docker.example), [`.dockerignore`](../.dockerignore) and [`apps/api/docker-entrypoint.sh`](../apps/api/docker-entrypoint.sh).

## 1. Server requirements

- **Machine.** A 64-bit Linux server (x86-64 or ARM64) with at least 2 GB RAM and 10 GB of free disk space.
  - Building the images needs about 4 GB of RAM. If the server has less, build on another machine (section 7).
  - For the pilot, host it in India (NFR-11). A Mumbai or Hyderabad region of any cloud is fine.
- **Docker.** Docker Engine 24+ with the Compose plugin. Check with `docker compose version`.
- **Internet access during the build.** It downloads npm packages and Prisma's database engines.
- **Two DNS names** pointing at the server, for example `qcut.example.in` for the website and `api.example.in` for the API.

## 2. Get the code onto the server

Clone the repository from the company's internal git server (Azure DevOps on `*.amat.com`). **Do not use GitHub, GitLab or Bitbucket.**

```sh
git clone <internal repo URL> qcut && cd qcut
```

## 3. Configure

```sh
cp .env.docker.example .env
chmod 600 .env
openssl rand -hex 32      # run once per secret below
nano .env
```

Fill in at least these:

| Setting | Value |
|---|---|
| `PUBLIC_API_URL` | Public API origin **without** `/api/v1`, for example `https://api.example.in` |
| `PUBLIC_WEB_URL` and `CORS_ORIGINS` | Website address, for example `https://qcut.example.in` |
| `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_SIGNUP_SECRET`, `PII_HASH_KEY`, `SEALED_LOG_KEY` | Each a different `openssl rand -hex 32`. The API **refuses to start** while any of them is missing or still `change-me`. |
| `BOOTSTRAP_ADMIN_EMAIL` | The first super-admin's email (section 5) |

> **Never change `PII_HASH_KEY` or `SEALED_LOG_KEY` after launch.** Phone hashes and the sealed compliance log written with the old keys can then no longer be matched or read. Keep a copy of `.env` in the team's password manager.

### Push notifications (Firebase)

The API sends pushes through Firebase Cloud Messaging. Put the Firebase **service-account key** for the same Firebase project as the app's `google-services.json` on the server only:

```sh
mkdir -p secrets
cp /path/to/firebase-service-account.json secrets/firebase-service-account.json
chmod 644 secrets/firebase-service-account.json     # the API runs as uid 1000 and must be able to read it
```

`docker-compose.yml` mounts that file read-only at `/run/secrets/fcm.json`, and `.env` already sets `PUSH_PROVIDER=fcm` and `FCM_SERVICE_ACCOUNT_JSON=/run/secrets/fcm.json`.

To run without push, set `PUSH_PROVIDER=console` and remove the `secrets/...` line from `docker-compose.yml`. If you leave the line but the file doesn't exist, Docker creates an empty folder there and the API logs "FCM_SERVICE_ACCOUNT_JSON could not be read".

### SMS and WhatsApp

With `SMS_PROVIDER=console`, sign-in OTPs appear **only in the API log** (`docker compose logs api`). That is fine for a first test, but not for real users.

Before launch:
- Set `SMS_PROVIDER=msg91` with the MSG91 keys and the DLT-registered template IDs.
- Re-register the "your turn" SMS fallback template. Since PRD v0.5 its text no longer mentions a chair number.
- Set `SMS_RETRIEVER_APP_HASH`, computed from the **release** signing key, so OTPs are read automatically.

## 4. Build and start

```sh
docker compose up -d --build
docker compose ps                 # db, api and web should all become "healthy"
docker compose logs -f api        # look for "QCut API on …" and "push=fcm"
```

The API applies any pending database migrations each time it starts (`prisma migrate deploy`). This includes the raw-SQL parts: the one-active-entry-per-customer index and the sealed-log triggers.

## 5. First-time setup (run once)

```sh
docker compose run --rm api node dist/cli/bootstrap.js
```

This command:
- Adds the Kolkata pilot reference data: the city, zones, areas, service templates and feedback tags. Admins can change these later under *Zones* and *Reference data*.
- Creates the first super-admin for `BOOTSTRAP_ADMIN_EMAIL` and prints a **one-time setup link**, valid for 72 hours.

Open the link in a browser:
1. Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, etc.).
2. Choose a password.
3. Sign in at `https://qcut.example.in/login`.
4. Add the other staff from *Staff*. Each new person gets their own setup link.

The command never deletes or overwrites anything and is safe to run again. If the link expires before it is used, run it again for a new one.

> **Never run the demo seed (`npm run db:seed` / `prisma/seed.ts`) on a server.** It **wipes every table** and creates demo accounts with publicly known passwords. It is for local development only.

## 6. HTTPS (reverse proxy)

By default the containers listen only on `127.0.0.1`. Put a reverse proxy in front for HTTPS. The API proxy **must allow WebSocket upgrades**, because the live queue uses Socket.IO (`/rt`).

Example with **Caddy**, which fetches certificates automatically. `/etc/caddy/Caddyfile`:

```
qcut.example.in {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3100
}
api.example.in {
    request_body {
        max_size 10MB
    }
    reverse_proxy 127.0.0.1:4100
}
```

Example with **nginx**, with certificates from certbot:

```nginx
server {
    server_name api.example.in;
    client_max_body_size 10m;
    location / {
        proxy_pass http://127.0.0.1:4100;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 1h;
    }
    # listen 443 ssl; ssl_certificate … (added by certbot)
}
server {
    server_name qcut.example.in;
    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Open only ports 80 and 443 in the firewall, for example `ufw allow 80,443/tcp`. Keep 4100, 3100 and 5432 closed.

**Quick test without a domain** (private network only):
1. Set `API_BIND=0.0.0.0`, `WEB_BIND=0.0.0.0`, `PUBLIC_API_URL=http://<server-ip>:4100`, `PUBLIC_WEB_URL=http://<server-ip>:3100` and `CORS_ORIGINS=http://<server-ip>:3100`.
2. Run `docker compose up -d --build`.

Android blocks plain `http://` in release builds, so the phone app needs the HTTPS setup.

## 7. Updating

```sh
git pull
docker compose up -d --build      # new images; the API migrates the database on start
docker image prune -f
```

`PUBLIC_API_URL`, `PUBLIC_WEB_URL`, `GOOGLE_MAPS_WEB_KEY` and `PLAY_STORE_URL` are built into the web image. After changing any of them, rebuild it:

```sh
docker compose build web && docker compose up -d web
```

**Small server?** Build on another machine and copy the images across:

```sh
docker compose build                                   # with the same .env
docker save qcut-api qcut-web | gzip > qcut-images.tgz
# copy to the server, then:
gunzip -c qcut-images.tgz | docker load && docker compose up -d --no-build
```

## 8. Backups

```sh
# Database
docker compose exec -T db pg_dump -U qcut -Fc qcut > qcut-$(date +%F).dump
# Restore into an empty database:
docker compose exec -T db pg_restore -U qcut -d qcut --clean < qcut-YYYY-MM-DD.dump

# Uploaded files (salon photos)
docker run --rm -v qcut_uploads:/data -v "$PWD":/backup debian:bookworm-slim tar czf /backup/uploads-$(date +%F).tgz -C /data .
```

Schedule both (for example with cron), and keep copies off the server along with `.env` and `secrets/`. Without `.env`, a restored database is only partly readable (see the key warning in section 3).

## 9. Point the mobile app at the server

1. In `apps/mobile/src/env.ts`, set `API_URL_OVERRIDE` to the public API origin, for example `'https://api.example.in'`, without `/api/v1`. Fill in the `SUPPORT` contacts too.
2. Use a `google-services.json` for package `com.qcut.app` from the **same Firebase project** as the server's service-account key.
3. Restrict the Android Maps key in Google Cloud to package `com.qcut.app` plus the release SHA-1, and to the Maps SDK for Android only.
4. Configure the release signing key. Today `android/app/build.gradle` signs release builds with the debug key. Keep the key and its passwords out of the repository.
5. Build:

   ```sh
   cd apps/mobile/android && ./gradlew bundleRelease    # .aab for Google Play
   ```

## 10. Useful commands

```sh
docker compose logs -f api web          # logs
docker compose restart api              # restart one service
docker compose exec db psql -U qcut     # database shell
docker compose down                     # stop (data volumes are kept)
```

`docker compose down -v` also deletes the database and uploads volumes. **Do not run it on a live server.**

## Notes

- **One API container only.**
  - The queue sweeper elects a leader with a Postgres advisory lock, but Socket.IO fan-out across several API containers needs Redis, which isn't set up yet.
  - To add replicas later: add Redis (`REDIS_URL`), and set `MIGRATE_ON_START=false` and `JOBS_ENABLED=false` on the extra containers.
- **Times** are Indian Standard Time. All containers set `TZ=Asia/Kolkata`; business days follow the configured cut-over.
- **OTP echo is always off in production**, whatever `.env` says. Admin sign-in needs the authenticator app.
- **Health checks:** API `GET /api/v1/health`; website `GET /`.
