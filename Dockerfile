# syntax=docker/dockerfile:1.7
#
# QCut server images for a Linux host (amd64 or arm64). One Dockerfile, two targets:
#   docker build --target api -t qcut-api .
#   docker build --target web -t qcut-web --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.in/api/v1 .
# Normally you use docker-compose.yml, which builds both. See docs/DEPLOYMENT.md.
# The mobile app is not part of these images: it is built and released separately.

ARG NODE_VERSION=22

# ---------------------------------------------------------------- base
# Debian slim (glibc) rather than Alpine: Prisma, @node-rs/argon2 and Next's SWC ship glibc binaries.
FROM node:${NODE_VERSION}-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1 \
    npm_config_update_notifier=false \
    npm_config_fund=false \
    npm_config_audit=false \
    TZ=Asia/Kolkata
WORKDIR /app

# ---------------------------------------------------------------- manifests
# Only package files, so the npm install layers stay cached until dependencies change.
# The mobile package.json is needed for the lockfile to match, but its dependencies are never installed.
FROM base AS manifests
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/

# ---------------------------------------------------------------- build (all dev deps)
FROM manifests AS build
RUN --mount=type=cache,target=/root/.npm \
    npm ci -w @qcut/shared -w @qcut/api -w @qcut/web
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
# Browser-facing settings. Next.js bakes NEXT_PUBLIC_* in at build time: rebuild the web image when they change.
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:4100/api/v1
ARG NEXT_PUBLIC_SOCKET_URL=http://localhost:4100
ARG NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY=
ARG NEXT_PUBLIC_PLAY_STORE_URL=
ARG NEXT_PUBLIC_SITE_URL=
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL} \
    NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY=${NEXT_PUBLIC_GOOGLE_MAPS_WEB_KEY} \
    NEXT_PUBLIC_PLAY_STORE_URL=${NEXT_PUBLIC_PLAY_STORE_URL} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_OUTPUT=standalone
RUN npm run build -w @qcut/shared \
 && cd apps/api \
 && npx prisma generate \
 && npm run build \
 && cd ../web \
 && npm run build

# ---------------------------------------------------------------- api production deps
FROM manifests AS api-deps
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev -w @qcut/shared -w @qcut/api

# ---------------------------------------------------------------- prisma CLI (migrations at start-up)
# `prisma` is a dev dependency of the API, so it is installed on its own, at the exact version in the lockfile.
FROM base AS prisma-cli
COPY package-lock.json /tmp/package-lock.json
RUN --mount=type=cache,target=/root/.npm \
    v="$(node -p "require('/tmp/package-lock.json').packages['node_modules/prisma'].version")" \
 && mkdir -p /opt/prisma \
 && cd /opt/prisma \
 && npm init -y >/dev/null \
 && npm install --omit=dev "prisma@${v}"

# ---------------------------------------------------------------- api (NestJS + Socket.IO, port 4100)
FROM base AS api
ENV NODE_ENV=production \
    PORT=4100 \
    STORAGE_DIR=/data/uploads
COPY --from=api-deps /app/node_modules ./node_modules
# Prisma client generated for this schema and Linux.
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=prisma-cli /opt/prisma /opt/prisma
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/prisma/schema.prisma apps/api/prisma/
COPY --from=build /app/apps/api/prisma/migrations apps/api/prisma/migrations
COPY apps/api/docker-entrypoint.sh /usr/local/bin/qcut-api
RUN sed -i 's/\r$//' /usr/local/bin/qcut-api \
 && chmod +x /usr/local/bin/qcut-api \
 && mkdir -p /data/uploads \
 && chown -R node:node /data
USER node
WORKDIR /app/apps/api
VOLUME ["/data/uploads"]
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4100)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Applies pending database migrations, then runs the command.
ENTRYPOINT ["qcut-api"]
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------- web (Next.js: landing page + admin portal, port 3100)
FROM base AS web
ENV NODE_ENV=production \
    PORT=3100 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3100)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
