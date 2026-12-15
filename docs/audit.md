# SokoCampus audit findings

15 December 2026 · Campus Market and Shop Overview

The review identified **2 high, 4 medium and 1 low** priority findings. No critical issue was confirmed within the scope reviewed. **H1 is fixed and verified.** Six findings remain open.

H2 is the next open priority. T03 still requires its own acceptance checks.

## High priority

### H1. Inconsistent supply orders on repeat setup — fixed and verified

[Supply fixture](../packages/db/infrastructure/fixture.ts) · [Demo command](../scripts/demo.ts) · [MySQL regression test](../tests/integration/shop.test.ts) · T03

**Reproduced on 15 December 2026.** Changing a disposable order from 40 to 39 boxes still returned the existing line ID. The new regression test failed against the old implementation.

**Resolution.** Under the cooperative lock, setup now checks the opening contribution, both journal entries, original actors, paid terms, supplier, product and approval before returning the line ID. Later receipt and refund counters and current balances are excluded from the comparison. On `SUPPLY_FIXTURE_CONFLICT`, review the original records against cases A and B. The command leaves them unchanged.

**Verified on MySQL 8.4.11.** Concurrent creation and sequential retries returned the same line. The fresh cooperative had one KSh 15,000 opening entry, one KSh 10,000 purchase and one setup audit record. The campus fixture showed 40 boxes outstanding, KSh 5,000 cash, KSh 10,000 advances, zero inventory and no batches or listings.

Changing quantity, total cost or opening contribution separately produced the conflict. Snapshots of the line, contribution, journal, fund and setup audit count stayed unchanged on rejection. A valid retry preserved counters of three received and one refunded. This test simulated those counters only. Receiving and refund workflows remain outside H1.

**Reproduce** with the disposable integration database configured and migrated. Run `pnpm compile` followed by `pnpm exec jest --runInBand dist/tests/integration/shop.test.js --silent`.

**Regression checks.** Formatting, lint (informational findings), type checking, OpenAPI contract comparison and threaded production build passed. All 18 unit tests and 13 integration tests passed. Windows blocked Prisma preflight with `spawn EPERM`, so integration tests ran directly with `pnpm exec jest --runInBand dist/tests/integration --silent`. Direct schema-engine comparisons found no differences for demo, integration or E2E. Playwright also returned `spawn EPERM`. The npm registry connection was refused during `pnpm audit`. Browser and dependency checks remain unverified.

### H2. Users behind the web proxy share authentication limits

[Identity controller, lines 195–219](../apps/api/identity.ts#L195-L219) · [Web proxy, lines 1–14](../apps/web/app/api/v1/proxy.ts#L1-L14) · T02

The API counts requests by socket address. The web proxy connects to the API over loopback, so different users can exhaust the same allowance and temporarily block one another.

**Fix.** Apply per-client limits where the client address is known. Retain per-account limits and accept forwarded identity only from a trusted proxy.

**Verify.** Exercise two distinct clients through the web proxy. Exceeding one client's limit should leave the other able to sign in to a separate account. Confirm repeated attempts against one account remain limited.

## Medium priority

### M1. Readiness does not detect a stopped worker

[Database adapter, lines 4–16](../packages/db/infrastructure/database.ts#L4-L16) · T05.1

The readiness query succeeds even if the heartbeat table is empty or the last heartbeat is stale. Database connectivity alone cannot establish that expiry jobs are running.

**Fix.** Track worker health separately using the named worker's last heartbeat and a documented freshness threshold. Keep API liveness independent.

**Verify.** Cover absent, stale and fresh heartbeats. Confirm a restarted worker returns to healthy status after its next heartbeat.

### M2. Incoming deliveries load completed purchase history

[Supply query](../packages/db/infrastructure/supply.ts) · [Incoming deliveries](../packages/db/application/incoming.ts) · T03–T04

The adapter loads every paid line in the cooperative. The application then removes fully received or refunded lines. Query and memory costs grow with historical purchases.

**Fix.** Filter outstanding lines in the scoped database query before applying cursor pagination. Preserve deterministic ordering by creation time and ID.

**Verify.** Mix open, partial, completed and refunded lines across two cooperatives. Check page boundaries for omissions or duplicates and inspect the query plan with EXPLAIN.

### M3. Expired authentication counters remain in memory

[Identity controller, lines 107–113](../apps/api/identity.ts#L107-L113) · T02

The limiter filters old timestamps only when a key is reused. It never removes inactive keys, so memory use can grow with distinct usernames.

**Fix.** Expire inactive keys and bound storage while preserving limits for active accounts.

**Verify.** Use a controlled clock to advance beyond the one-minute window. Confirm unused keys are removed and active limits still apply.

### M4. Campus Market always shows an empty catalogue

[Market page, line 224](../apps/web/app/page.tsx#L224) · T04.3 · Planned feature

The empty message is hardcoded. Seeing an empty market before receipt cannot prove that the application enforces listing rules.

**Fix.** Use the generated client to fetch published, received and priced stock. Distinguish loading, failed requests, empty results and sold-out products.

**Verify.** Follow one purchase through prepayment, receipt and pricing. The product should first become available after pricing, with the correct KSh price and available quantity.

## Low priority

### L1. T03 progress notes omit existing implementation

[Delivery checklist](../task.md#t03---shop-overview-supply-records-and-access) · [API test](../tests/integration/shop.test.ts) · [Browser test](../tests/browser/account.spec.ts)

The checklist records ledger verification. The fixture, incoming-delivery screen and related tests also exist, but their presence alone cannot establish acceptance.

**Fix.** Record implementation progress separately from verified outcomes. Keep T03 open until its acceptance checks pass.

**Verify.** Record the commands, results and phone and desktop evidence. Include repeat setup, restricted access, outstanding quantities and the absence of saleable stock.

## Original read-only audit scope and limitations

The read-only review covered source code, migrations, existing tests and project documentation. Root and web TypeScript checks passed with output and incremental writes disabled. Git reported a clean working tree and no whitespace errors during the audit.

The original review did not run the full test suite, query live balances, inspect rendered screens, verify Google sign-in or scan dependencies. Subsequent fixes and results are recorded under each resolved finding. Verification steps for open findings remain proposed checks.
