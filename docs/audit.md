# SokoCampus audit findings

15 December 2026 · Campus Market and Shop Overview

The review identified **2 high, 4 medium and 1 low** priority findings. No critical issue was confirmed within the scope reviewed. **All seven original findings have been addressed.** T03 passed the follow-up checks on 17 December 2026.

See [T03 acceptance evidence](../task.md#t03---shop-overview-supply-records-and-access) for the follow-up navigation, keyboard focus and access checks.

## High priority

### H1. Inconsistent supply orders on repeat setup — fixed and verified

[Supply fixture](../packages/db/infrastructure/fixture.ts) · [Demo command](../scripts/demo.ts) · [MySQL regression test](../tests/integration/shop.test.ts) · T03

**Reproduced on 15 December 2026.** Changing a disposable order from 40 to 39 boxes still returned the existing line ID. The new regression test failed against the old implementation.

**Resolution.** Under the cooperative lock, setup now checks the opening contribution, both journal entries, original actors, paid terms, supplier, product and approval before returning the line ID. Later receipt and refund counters and current balances are excluded from the comparison. On `SUPPLY_FIXTURE_CONFLICT`, review the original records against cases A and B. The command leaves them unchanged.

**Verified on MySQL 8.4.11.** Concurrent creation and sequential retries returned the same line. The fresh cooperative had one KSh 15,000 opening entry, one KSh 10,000 purchase and one setup audit record. The campus fixture showed 40 boxes outstanding, KSh 5,000 cash, KSh 10,000 advances, zero inventory and no batches or listings.

Changing quantity, total cost or opening contribution separately produced the conflict. Snapshots of the line, contribution, journal, fund and setup audit count stayed unchanged on rejection. A valid retry preserved counters of three received and one refunded. This test simulated those counters only. Receiving and refund workflows remain outside H1.

**Reproduce** with the disposable integration database configured and migrated. Run `pnpm compile` followed by `pnpm exec jest --runInBand dist/tests/integration/shop.test.js --silent`.

**Regression checks.** Formatting, lint (informational findings), type checking, OpenAPI contract comparison and threaded production build passed. All 18 unit tests and 13 integration tests passed. Windows blocked Prisma preflight with `spawn EPERM`, so integration tests ran directly with `pnpm exec jest --runInBand dist/tests/integration --silent`. Direct schema-engine comparisons found no differences for demo, integration or E2E. Playwright also returned `spawn EPERM`. The npm registry connection was refused during `pnpm audit`. Browser and dependency checks remain unverified.

### H2. Shared authentication limits behind the proxy — fixed and verified

[Identity controller](../apps/api/identity.ts) · [Web proxy](../apps/web/app/api/v1/proxy.ts) · [Regression test](../tests/integration/proxy-limits.test.ts) · [Local limits](identity.md#authentication-limits-in-the-local-demo) · T02

**Reproduced on 15 December 2026.** The API grouped browsers under the proxy's loopback address. Once the first client exhausted its registration limit, the second client's first request returned HTTP 429 instead of the expected 409 for a reserved username.

**Resolution.** The API signs the existing HttpOnly nonce cookie and verifies it before counting requests. Each browser profile has a separate allowance for general authentication, registration and Google attempts. Username and password-change limits still apply across browsers. Forwarded address headers are ignored.

**Verified.** The test used independent cookie sets through the web proxy function, a listening NestJS API and disposable MySQL data. The first client reached all three limits. The second retained its allowances and signed in successfully. A fresh client still received 429 for a username at its limit. A forged nonce returned 403. Google was disabled for the isolation test.

**Reproduce** with the migrated integration database using `pnpm compile` followed by `pnpm exec jest --runInBand dist/tests/integration/proxy-limits.test.js --silent`.

**Scope.** Clearing cookies starts a new browser allowance. Account limits persist until expiry or API restart. The single local API process holds the signing key and counters in memory. After a restart, refresh open pages. Public deployment would require additional network-level controls.

**Regression checks.** All 18 unit and 14 integration tests passed. Formatting, lint, type checking, OpenAPI comparison and the threaded production build passed. Windows blocked Prisma preflight and Playwright with `spawn EPERM`. Direct schema comparisons found no differences for demo, integration or E2E. Integration tests ran directly with `pnpm exec jest --runInBand dist/tests/integration --silent`. The registry refused the dependency audit connection. Browser journeys and dependency advisories remain unverified.

## Medium priority

### M1. Stopped worker detection — fixed and verified

[Readiness query](../packages/db/infrastructure/database.ts) · [Worker](../apps/worker/main.ts) · [API regression tests](../tests/integration/api.test.ts) · [Health checks](foundation.md) · T05.1

**Reproduced on 15 December 2026.** With the worker row absent, the original readiness endpoint returned HTTP 200. The new regression test expected 503 and failed before the fix.

**Resolution.** Readiness requires the named worker's last heartbeat to be less than 45 seconds old, allowing two missed 15-second ticks. MySQL supplies the UTC clock. A missing row, unrelated worker alone, future timestamp, stale heartbeat or failed query returns HTTP 503 with `NOT_READY`. Liveness checks only the API process. Heartbeat freshness does not prove individual jobs completed.

**Process restart drill.** On disposable MySQL integration data, the compiled worker and API ran as separate processes. Readiness returned 200 after startup, 503 after stopping the worker for 46 seconds and 200 after the restarted worker's first heartbeat. Liveness returned 200 at all three checks. The API process stayed running throughout.

**Reproduce** with the migrated integration database and no other worker attached. Run `pnpm compile` followed by `pnpm exec jest --runInBand dist/tests/integration/api.test.js --silent`. All three API tests passed, including a 30-second heartbeat accepted and a 45-second heartbeat rejected.

**Regression checks.** All 18 unit and 15 integration tests passed. Formatting, lint (informational findings), type checking, contract comparison and the threaded production build passed. Windows blocked the Prisma preflight and Playwright with `spawn EPERM`. Direct schema comparisons found no differences for demo, integration or E2E. The integration suite ran with `pnpm exec jest --runInBand dist/tests/integration --silent`. The registry refused the dependency audit connection. Browser and dependency checks remain unverified.

### M2. Incoming delivery history - filtering and pagination verified

[Supply query](../packages/db/infrastructure/supply.ts) · [Incoming deliveries](../packages/db/application/incoming.ts) · [Shop screen](../apps/web/app/incoming.tsx) · [Regression tests](../tests/integration/shop.test.ts) · T03–T04

**Resolved on 15 December 2026.** The adapter previously fetched every paid line before removing completed records. MySQL now restricts the cooperative, paid state and positive outstanding quantity before returning up to 21 rows. The API serves 20 and uses the extra row to decide whether to send `X-Next-Cursor`. The next GET uses `?cursor=<last line ID>`. A settled line can still anchor a page. A foreign cursor returns no rows.

**Database verification.** On MySQL 8.4.11, the test mixed partial, open, fully received and refund-settled lines with tied timestamps. Page two retained the correct order after the last item on page one settled. A buyer was denied before cursor validation. A malformed staff cursor returned 400. The test rolls back the extra lines. Run `pnpm compile` and `pnpm exec jest --runInBand dist/tests/integration/shop.test.js` on migrated disposable data.

**Query plan.** The initial plan sorted joined rows. After directing MySQL to the cooperative, creation time and ID index, `EXPLAIN FORMAT=TREE` showed an index lookup on page one and an index range scan on page two, both limited to 21 with no separate sort. The database may still inspect settled rows. No production latency claim is made.

**Migration.** Applied [202612150001_incoming_index](../prisma/migrations/202612150001_incoming_index/migration.sql) on a fresh database and upgraded demo, integration and E2E. Direct schema comparisons found no differences. Use `pnpm db:migrate` and `pnpm db:test` for other local setups. Retain the additive index on application rollback. If missing, reapply the reviewed index in a forward migration after checking existing indexes.

**HTTP and browser evidence.** The running proxy and API returned 20 then 2 distinct lines with no final cursor. On 15 December, a fictional treasurer used Enter on Next deliveries and Previous deliveries in Chrome at 360 x 800 and 1440 x 1024. The first page ran from page-2 to page-21, the second showed page-22 and supply-001, and returning restored the original 20 rows. Neither width overflowed horizontally. Next focused the Incoming deliveries heading. Previous returned focus to the document on page one. The automated Playwright launch was blocked by Windows during this initial check.

**Regression checks.** All 33 unit and integration tests passed across 11 suites using direct Jest after Windows blocked Prisma preflight. Formatting, lint, type checking, OpenAPI contract comparison and the threaded production build passed. The npm registry refused the dependency audit connection.

### M3. Expired authentication counters — fixed and verified

[Limiter](../apps/api/attempts.ts) · [Identity controller](../apps/api/identity.ts) · [Controlled-clock tests](../tests/unit/attempts.test.ts) · [Local limits](identity.md#authentication-limits-in-the-local-demo) · T02

**Reproduced on 15 December 2026.** With a controlled clock, the old limiter retained all 12,000 fictional username keys after 61 seconds. One new attempt brought the total to 12,001.

**Resolution.** One timer removes inactive keys after a rolling minute, even without further traffic. The API also checks for expired keys before admitting attempts. The chosen local cap is 10,000 active keys per process. When full, the API returns HTTP 429 (`TRY_LATER`) for attempts requiring new keys. This can temporarily delay new users, but existing account limits remain in force. The cap counts keys, not people or bytes.

**Verified.** Of 12,000 distinct keys, 10,000 were admitted. After 61 simulated seconds without traffic there were zero counters and zero timers. Tests also covered the exact 60-second boundary, renewed activity, capacity recovery and refusals that do not extend the key lifetime. A separate NestJS check confirmed HTTP 429 at capacity and removal of all counters and the timer on application shutdown.

**Reproduce** with `pnpm compile` followed by `pnpm exec jest --runInBand dist/tests/unit/attempts.test.js dist/tests/integration/proxy-limits.test.js --silent`. The proxy test requires the migrated disposable integration database.

**Regression checks.** All 21 unit and 15 integration tests passed. Formatting, lint, type checking, OpenAPI comparison and the threaded production build passed. Windows blocked the Prisma preflight and Playwright with `spawn EPERM`. Direct schema comparisons found no differences on demo, integration or E2E. The integration suite ran with `pnpm exec jest --runInBand dist/tests/integration --silent`. Browser checks and dependency advisories remain unverified because Playwright could not start and the registry refused the audit connection.

### M4. Hardcoded empty market — fixed and verified

[Market screen](../apps/web/app/market.tsx) · [Public API](../apps/api/market.ts) · [Stock query](../packages/db/infrastructure/market.ts) · [Workflow test](../tests/integration/workflows.test.ts) · T04.3

**Resolution on 15 December 2026.** Campus Market now requests `GET /api/v1/market` through the generated client and same-origin proxy. The server selects the campus, published positive prices and accepted batches from purchased supply. It excludes blocked batches and subtracts reservations. A published product with zero available units shows Sold out. Loading, retry, empty catalogue and no matching results have separate states. Refresh market reloads stock and prices while preserving filters.

**Verified with fictional data.** A fresh, disposable MySQL database returned no listings after supplier prepayment or after receipt alone. After publication, the running web route returned 40 Grade A tomato boxes at KSh 350.00 each. Integration tests also covered unpublished prices, isolation, blocked stock, 30 reservations leaving 10 available and full reservation leaving zero at an updated KSh 360.50. The normal demo was left unchanged.

**Screen check.** In Chrome at 360 × 800 and 1440 × 1024, the card showed grade, price, available quantity and the branded missing-photo fallback. A wide single card initially pushed the price below the fold. Rechecking after moving its image beside the details confirmed the desktop price was visible and the phone layout fit. Searching for Mango returned no matches. Enter on Clear filters restored Tomatoes. In stock only stayed checked after refresh.

**Reproduce.** Run `pnpm compile` and `pnpm exec jest --runInBand dist/tests/integration/workflows.test.js dist/tests/integration/shop.test.js --silent` on the migrated integration database. For the UI states, [the browser test](../tests/browser/market.spec.ts) supplies simulated responses and captures the catalogue. Run `pnpm exec playwright test tests/browser/market.spec.ts` after building. The regular prepaid demo stays empty until received stock is priced and published. This finding covers the catalogue read path. Staff receiving, treasurer pricing screens and the full T04 milestone remain open.

**Regression checks.** All 21 unit and 15 integration tests passed. Formatting, lint, type checking, contract comparison, the production build and direct schema comparisons passed. Windows blocked Prisma preflight and Playwright with `spawn EPERM`. Integration tests ran directly with Jest. The automated browser suite, visual error and sold-out states, and online dependency audit remain unverified. The npm registry refused the audit connection.

### L1. T03 progress notes - corrected and verified

The [delivery checklist](../task.md#t03---shop-overview-supply-records-and-access) now separates implemented features, observed results, reproduction steps and outstanding acceptance work. The original ledger evidence remains dated for comparison.

**Verified on 15 December 2026.** All 16 focused tests passed. The fresh database matched the Prisma schema. Repeating setup preserved the same cash, advances, journal count and single delivery. Chrome confirmed the empty queue, staff and treasurer access, 40 outstanding boxes, an empty market and visitor and buyer denial. The [shop tests](../tests/integration/shop.test.ts) and [ledger tests](../tests/integration/ledger.test.ts) cover scope, replay and rollback.

**T03 follow-up, 17 December 2026.** The header now lists only permitted destinations. Buyers open My orders through Account. Chrome confirmed that returning to page one restores heading focus and that a staff session from another cooperative cannot read campus deliveries. See the [browser checks](../tests/browser/navigation.spec.ts) and [acceptance evidence](../task.md#t03---shop-overview-supply-records-and-access).

## Original read-only audit scope and limitations

The read-only review covered source code, migrations, existing tests and project documentation. Root and web TypeScript checks passed with output and incremental writes disabled. Git reported a clean working tree and no whitespace errors during the audit.

The original review did not run the full test suite, query live balances, inspect rendered screens, verify Google sign-in or scan dependencies. Subsequent fixes and results are recorded under each resolved finding. Verification steps for open findings remain proposed checks.
