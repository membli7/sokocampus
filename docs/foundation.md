# Local foundation

Use Node.js 24.20.0, pnpm 10.34.10 and Docker Compose v2 with MySQL 8.4.11. All listeners bind to loopback. Use disposable local data only. Commands run at the repository root. If pnpm is missing, use `corepack pnpm` in its place.

## First run

```sh
pnpm install --frozen-lockfile
pnpm env:init
pnpm db:generate
docker compose up -d --wait mysql
pnpm db:migrate
pnpm db:check
pnpm db:test
pnpm exec playwright install chromium
pnpm dev
```

If Chrome is already installed, you can skip the Chromium download and run `$env:PLAYWRIGHT_CHANNEL = "chrome"` in PowerShell before `pnpm test:e2e`.

Run `env:init` once. It generates two random passwords from [.env.example](../.env.example) and refuses to overwrite an existing `.env`. Keep this file private. The app password accepts 16 to 128 letters, digits, hyphens or underscores. The MySQL image reads the passwords and [init.sql](../prisma/init.sql) on first volume initialization. Preserve the same credentials on subsequent starts.

Open [SokoCampus](http://127.0.0.1:3100) and choose **Check connection**. The browser uses the generated client and a same-origin Next.js route. NestJS reads the migrated heartbeat table through Prisma. A successful check displays **API and database connected.** If it fails, check MySQL readiness, the migration status and the API port, then choose **Check again**.

- Web uses port 3100 and forwards health requests to port 3101. MySQL uses port 33306. Set distinct ports in `.env` and reserve 3200 and 3201 for Playwright.
- [Liveness](http://127.0.0.1:3101/api/v1/health/live) checks the API process. [Readiness](http://127.0.0.1:3101/api/v1/health/ready) returns HTTP 503 when the database query fails. The worker writes a UTC heartbeat every 15 seconds. Readiness does not assert worker freshness.
- See the [OpenAPI schema](http://127.0.0.1:3101/api/v1/openapi.json) and [interactive documentation](http://127.0.0.1:3101/api/v1/docs). Run `pnpm contract:generate` after changing endpoints and review both generated files in `packages/client`.
- Stop the app with Ctrl+C. Restart after backend edits. Use `docker compose stop mysql` to retain the volume.

## Verification

Stop the development processes before building. Run these checks after first-run setup.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm contract:check
pnpm test:unit
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm audit
```

The lockfile pins transitive fixes for Prisma, NestJS and Jest in `pnpm-workspace.yaml`. Recheck the overrides, migration tools and test runner together when upgrading these packages.

The demo uses `soko_demo`. Migration status and schema comparison run with `pnpm db:check`. The additive migration creates only WorkerHeartbeat. On application rollback, retain this table and migration history. Repair schema issues with a new reviewed migration.

`pnpm db:test` applies migrations separately to `soko_integration` and `soko_e2e`. Both suites check migration history and schema drift before use. The integration suite temporarily renames the heartbeat table to exercise failure handling. Run it exclusively against the disposable integration database. If interrupted during that check, restore the table with `RENAME TABLE soko_integration.OfflineHeartbeat TO soko_integration.WorkerHeartbeat` after verifying the original is absent.

Playwright starts and stops the built web, API and worker processes. It simulates a failed first request, retries against the actual API and saves connected screenshots under `test-results`. No fictional accounts or financial transactions are needed for this check. Demo seeding belongs to T02 and financial reconciliation to T07a.

