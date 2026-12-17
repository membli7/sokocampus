# Local foundation

Use Rust 1.100.1 with Cargo, Clippy and rustfmt, Node.js 24.20.0, pnpm 10.34.10 and Docker Compose v2 with MySQL 8.4.11. All listeners bind to loopback. Use disposable local data only. Commands run at the repository root. If pnpm is missing, use `corepack pnpm` in its place.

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

Run `env:init` once. It generates two random passwords and a random 32-byte receipt key from [.env.example](../.env.example) and refuses to overwrite an existing `.env`. Keep this file private. On upgrades from before checkout, run `pnpm receipt:key` once to add the missing `RECEIPT_KEY` to the ignored `.env`. It preserves an existing valid key. Restore the original key with any database backup. Generating a replacement prevents retrieval of existing collection codes. The app password accepts 16 to 128 letters, digits, hyphens or underscores. The MySQL image reads the passwords and [init.sql](../prisma/init.sql) on first volume initialization. Preserve the same credentials on subsequent starts.

Open [SokoCampus](http://127.0.0.1:3100) and choose **Check connection**. The browser uses the generated client and a same-origin Next.js route. The Rust API reads the migrated heartbeat table through SQLx. A successful check displays **API and database connected.** If it fails, check MySQL readiness, the migration status and the API port, then choose **Check again**.

- Web uses port 3100 and forwards health requests to port 3101. MySQL uses port 33306. Set distinct ports in `.env` and reserve 3200 and 3201 for Playwright.
- [Liveness](http://127.0.0.1:3101/api/v1/health/live) checks the API process independently of MySQL and the worker. [Readiness](http://127.0.0.1:3101/api/v1/health/ready) requires a successful database query and a heartbeat named `worker` less than 45 seconds old. Missing, future or stale heartbeats return HTTP 503 with `NOT_READY`. MySQL supplies the UTC clock for both writes and checks.
- The worker writes on startup and every 15 seconds thereafter. The 45-second window allows two missed ticks. If readiness fails, check MySQL and the worker process. Once the worker writes a fresh heartbeat, the next readiness request should return HTTP 200 without an API restart. A fresh heartbeat confirms recent contact only. It cannot confirm that individual jobs completed.
- See the [OpenAPI schema](http://127.0.0.1:3101/api/v1/openapi.json) and [interactive documentation](http://127.0.0.1:3101/api/v1/docs). Update packages/client/openapi.json with endpoint changes and run `pnpm contract:generate`. Review operations.js, rebuild the API and exercise the changed responses. The generated operation check cannot validate Rust response shapes by itself.
- Stop the app with Ctrl+C. Restart after backend edits. Use `docker compose stop mysql` to retain the volume.

## Switching an existing checkout

Keep the local .env file and MySQL volume. Stop the old processes, install the pinned packages and regenerate Prisma. Apply any outstanding migrations without resetting data. Run the checks below and restart with `pnpm dev`. Refresh open pages to renew browser CSRF tokens. The Rust API accepts existing scrypt hashes and session digests. The previous application can be restored as a unit with its own lockfile and generated client on the same schema.

The default commands run Cargo natively. Keep Rust and MySQL in the same environment where possible. For Windows with Rust installed in Ubuntu, an optional ignored .local/rust.json selects WSL for Cargo and the two executables. Set bin to the Linux toolchain bin directory containing cargo, rustc and clippy, cargoHome to the Cargo cache and target to the Linux build directory. Use absolute Linux paths. For example, substituting your own Linux home directory and installed toolchain:

```json
{
  "bin": "/home/user/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/bin",
  "cargoHome": "/home/user/.cargo",
  "target": "/home/user/.cache/soko-campus/target"
}
```

If Ubuntu cannot reach Windows MySQL on localhost under WSL2 NAT, run `wsl.exe -- node scripts/wsl-mysql.cjs 33306` from the repository root in another terminal during testing or development. Use the configured local MySQL port. This optional helper requires node in Ubuntu and node.exe on the Windows PATH. It relays loopback traffic only. Stop it with Ctrl+C after the run.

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
# With Trivy installed, also scan the Cargo lockfile.
trivy fs --scanners vuln backend
```

Cargo.lock pins Rust dependencies. The pnpm lockfile pins transitive fixes for Prisma and Jest in `pnpm-workspace.yaml`. Recheck the overrides, migration tools and test runner together when upgrading these packages.

The demo uses `soko_demo`. Migration status and schema comparison run with `pnpm db:check`. The Rust migration requires no database changes. Retain existing records, all seven migrations and count versions when rolling back the application. Repair schema issues with a new reviewed migration.

`pnpm db:test` applies migrations separately to `soko_integration` and `soko_e2e`. Both suites check migration history and schema drift before use. The integration suite temporarily renames the heartbeat table to exercise failure handling. Run it exclusively against the disposable integration database. If interrupted during that check, restore the table with `RENAME TABLE soko_integration.OfflineHeartbeat TO soko_integration.WorkerHeartbeat` after verifying the original is absent.

Playwright starts and stops the built web, API and worker processes. It simulates a failed first request, retries against the actual API and saves connected screenshots under `test-results`. No fictional accounts or financial transactions are needed for this check. Demo seeding belongs to T02 and financial reconciliation to T07a.

