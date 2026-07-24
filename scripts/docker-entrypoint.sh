#!/bin/sh
set -e

# Auto-build DATABASE_URL for platforms that expose Postgres as separate env vars
if [ -z "$DATABASE_URL" ]; then
  if [ -n "$POSTGRES_URI" ]; then
    DATABASE_URL="$POSTGRES_URI"
  elif [ -n "$POSTGRES_DATABASE" ] || [ -n "$POSTGRES_DB" ]; then
    DB_NAME="${POSTGRES_DATABASE:-$POSTGRES_DB}"
    DB_USER="${POSTGRES_USER:-$POSTGRES_USERNAME:-postgres}"
    DB_PASS="$POSTGRES_PASSWORD"
    DB_HOST="${POSTGRES_HOST:-localhost}"
    DB_PORT="${POSTGRES_PORT:-5432}"

    if [ -z "$DB_PASS" ]; then
      echo "ERROR: POSTGRES_PASSWORD is not set" >&2
      exit 1
    fi

    DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/${DB_NAME}"
  fi
  export DATABASE_URL
fi

if [ -z "$DATABASE_URL" ]; then
  echo "ERROR: DATABASE_URL (or POSTGRES_URI / POSTGRES_*) is not set" >&2
  exit 1
fi

# Generate a JWT secret if not provided
if [ -z "$JWT_SECRET" ]; then
  JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
  export JWT_SECRET
fi

# Ensure DB schema is up to date
npx prisma db push --accept-data-loss

exec node dist/index.js
