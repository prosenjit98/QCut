#!/bin/sh
# QCut API container entrypoint: apply pending Prisma migrations, then run the given command
# (default: the API server). Set MIGRATE_ON_START=false to skip, e.g. on extra API replicas.
set -e

if [ "${MIGRATE_ON_START:-true}" = "true" ]; then
  echo "qcut: applying database migrations"
  /opt/prisma/node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma
fi

exec "$@"
