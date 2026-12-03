# Secure Server Actions Reference

Runnable Next.js reference application for multi-tenant Server Actions authorization using Better Auth, Drizzle ORM, and PostgreSQL.

## Requirements

- Node.js 24
- PostgreSQL 18 or newer
- Docker Compose (for the local PostgreSQL service)

## Configure and migrate

```bash
cp .env.example .env
# Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.
docker compose up -d postgres
npm ci
npm run auth:schema
npm run db:generate
npm run db:migrate
npm run db:constraints
```

## Run locally

```bash
npm run dev
```

Open http://localhost:3000. The sample keeps authentication and authorization boundaries in server-side code.

## Validation

```bash
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:postgres-e2e
```

The GitHub Actions workflow runs the project checks with a PostgreSQL service. It validates the production build, semantic TypeScript types, Better Auth HTTP flows through a running Next.js server, Server Actions, and PostgreSQL membership-lock concurrency scenarios.

## Project layout

- `.github/workflows/validate.yml` — CI validation workflow.
- `src/app/actions` — Server Actions.
- `src/data` — tenant-scoped data access.
- `src/db` — Drizzle and Better Auth schema.
- `src/lib` — authentication and authorization configuration.
- `tests` — unit and integration tests.
- `scripts` — end-to-end validation scripts.
- `sql` and `drizzle` — database schema and migrations.
