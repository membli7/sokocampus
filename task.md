# SokoCampus delivery checklist

## Architecture rollout

Use the [phase definitions and acceptance checks](docs/architecture.md) alongside the delivery milestones. The two numbering systems track architecture and product delivery separately.

- [x] Phase 1 — Layer boundaries
- [x] Phase 2 — Authentication and authorisation
- [ ] Phase 3 — Inventory and finance
- [x] Phase 4 — Outbox and workers
- [ ] Phase 5 — Checkout and collection
- [ ] Phase 6 — Reconciliation
- [ ] Phase 7 — Live notifications
- [ ] Phase 8 — Offline public assets
- [ ] Phase 9 — Operations and recovery
- [ ] Phase 10 — Performance and selective caching

Build one Next.js JavaScript application with a Rust API and worker with shared accounts, one MySQL/InnoDB database and one campus pickup point. Trace each batch from receipt in Shop Overview through checkout in Campus Market to collection and the shop's profit report.

| Module | Users | Workflow |
| --- | --- | --- |
| Campus Market | Visitors and buyers | Browse and search produce, manage a basket, choose pickup, simulate M-Pesa payment, track orders and retrieve receipts. |
| Shop Overview | Shop staff and treasurers | Receive and list stock, manage slots and collections, record expenses and reconcile sales, inventory and profit. |

Visitors can browse. Buyers see only their own orders, receipts and codes. Staff manage deliveries, inventory, slots and handovers. Treasurers set prices, record supplier refunds and expenses, and approve losses. Keep these permissions separate within Shop Overview.

**Scope boundary** — My Chama, contributions, farmer quotes, proposals, voting and investment management are outside this release. Start with fictional paid supply orders prepared by demo setup. Neither module initiates supplier purchases. Preserve existing records and access controls. Keep earlier schema and test evidence for reference.

### Backend and web migration

The current stack uses JavaScript and JSX in Next.js and Rust with Axum and SQLx for both server processes. See the [local setup](docs/foundation.md) and [architecture](docs/architecture.md). Historical milestone evidence below describes the tools in use at the time. Use the current root commands for new runs.

**Migration verification, 17 December 2026.** Rust 1.100.1 in Ubuntu WSL built the API and worker. Windows Application Control blocked native Rust build scripts. Chrome, Next.js and local MySQL ran on Windows. The Rust binaries used the documented loopback relay. The frozen JavaScript lockfile installed offline with lifecycle scripts disabled. The staged MySQL upgrade applied the first three migrations to an empty database and then the remaining four with no schema drift. The language change required no new migration.

Rustfmt, Biome, Clippy with warnings denied, Cargo checks, OpenAPI client comparison, five Rust tests, 26 JavaScript unit tests and 21 integration tests passed. The integration suite combines API requests to the Rust process with direct Prisma fixture tests. Google identity uses a locally signed test token. Live Google authentication remains unverified.

The production build and 26 Chrome checks passed at 360 and 1440px. The refund form moved focus before input and the sign-up return link focused the username. Replaying a loss approval returned the stored result, a fresh key was refused and MySQL showed one KSh 250 loss. A receipt preview and confirmation token from the Rust API matched the JavaScript reference implementation. An isolated install of the web dependencies also built successfully.

The JavaScript dependency audit found no known vulnerabilities. Trivy flagged CVE-2026-25537 and CVE-2023-49092 in the initial Rust lockfile. Updating jsonwebtoken to 12.0.0 and SQLx to 0.9.1 selected rsa 0.10.0. The repeat scan found zero vulnerabilities with the 15 December 2026 database. A live database refresh timed out.

### Phase 1 verification

Moved session transactions and supply queries behind adapters. Pure supply, identity and posting rules live in packages/db/domain. The API and worker use a shared shutdown function. See tests/unit/architecture.test.ts for dependency checks and the isolated incoming-delivery use case.

Passed format, lint (informational findings), typecheck, generated client comparison, build and 28 tests across nine suites using pnpm compile and pnpm exec jest --runInBand dist/tests/unit dist/tests/integration --silent. Direct Prisma engine comparisons against demo, integration and e2e returned zero differences. Windows blocked the standard schema preflight and Playwright launch with EPERM. Registry access failed during audit. No browser verification claimed.

### Phase 2 verification

Passed 31 tests in ten suites with the same direct Jest command as Phase 1. Formatting, lint, type checking and contract comparison passed. Access tests cover independent staff and treasurer rights, unknown actions, cross-cooperative requests, wrong account, malformed credentials, duplicate cookies, revoked sessions and expiry. Browser and external audit limitations from Phase 1 remain. This covers the current operations. Each future mutation still needs its own role and ownership checks.

## Delivery sequence after the account walkthrough

The local walkthrough on 14 December 2026 confirmed buyer registration, sign-in, account settings, buyer denial of shop access, staff and treasurer access, sign-out and database readiness. Order history and shop operations were placeholders. Google remains optional until a client ID is configured. Continue with T03 while live Google verification stays open.

| Order | Where to work | What must be demonstrated before moving on |
| --- | --- | --- |
| T03 | Shop Overview · Incoming deliveries | Seed A and B twice safely. Open a paid line, verify outstanding units, deny out-of-scope reads and keep the market empty. |
| T04.1 | Shop Overview · Receive goods | Select that line, enter accepted and rejected quantities and record a unique receipt. Reconcile partial deliveries, replacements, refunds and batch cost. |
| T04.2 | Shop Overview · Product and price | Staff maintain farm, product, grade, unit and photo. A treasurer sets the selling price. Unpriced or unavailable stock stays off sale. |
| T04.3 | Campus Market · Browse | Show received stock with photos, KSh prices, pickup point, search, filters and sold-out states. Verify price updates and case C. |
| T04.4 | Shop Overview · Counts | Freeze disputed batches, reconcile counts and verify approved losses. Repeat with paid holds after T06. |
| T05.1 | Shop Overview · Pickup times | Set future slots and capacity. Run the outbox worker and test expiry, retries and recovery. |
| T05.2 | Campus Market · Basket | Edit items and reserve stock and a slot together. Check simultaneous buyers, price changes and timeouts. |
| T05.3 | Campus Market · Checkout and My orders | Simulate M-Pesa, issue private receipts and codes, support retries, cancellation and refunds. Verify the deposit stage of D. |
| T06 | Both modules · Collection | Pack, mark ready, record arrival and verify handover once. Show buyer status changes. Resolve missed orders and complete D. |
| T07 | Shop Overview · Reports | Record and correct expenses. Reconcile filtered sales, batch costs, deposits, stock, profit and CSV against E. |
| T07a | Finance and worker | Detect discrepancies by source, verify rollback and replay interrupted jobs safely. |
| T08 | End-to-end tests | Run A–E on fresh data. Test every permission boundary and concurrent last-unit and last-slot races. |
| T08a | Both modules · Accessibility | Check keyboard use, zoom, small screens, desktop and error recovery with fictional records. |
| T08b | Operations | Run CI checks, migration upgrades, isolated load and restore drills. Record reproducible results and gaps. |
| T09 | Handoff | Reproduce the demo from a clean checkout. Finish documentation, diagrams and the BBIT evidence worksheet. Keep human trials and academic approval separate. |

T04 and T05 substeps share their parent acceptance checks below. Record evidence against each substep as it lands. A planning row never counts as a completed feature.

## How to use this checklist

1. Read [AGENTS.md](AGENTS.md), check local changes and inspect the existing implementation. Preserve unrelated work. For a specific assignment, work only on that outcome and its prerequisites.
2. For an open implementation request, start at the earliest unchecked milestone whose dependencies are satisfied. Continue through the core deliverables. Each milestone includes the smallest usable screen or command, the server rules behind it and tests.
3. Check a box only after its verification passes. Record commands, results, relevant paths and any unverified behaviour below the milestone. Reopen a milestone if a regression invalidates its evidence.
4. If blocked, try a safe alternative, document the cause and next action, then continue independent work. Keep actual deployments, live credentials, real payments and user data out of this project.
5. At handoff list completed milestones, changed files, setup and demonstration steps, test results and remaining gaps. Keep academic fieldwork separate from software acceptance.

Apply the [business rules](AGENTS.md#business-rules) for receiving, stock, checkout, collection and finance. Keep quantities, prices, slot capacity and hold timeout configurable. Seed a 15-minute hold policy and a future slot with one place. Use fictional identities and a local M-Pesa simulator.

## Stage 1 — A working local application

### T01 — Runnable foundation

- [x] Set up the JavaScript pnpm workspace, pinned runtimes, lockfiles, Next.js web app, Rust API, worker, shared UI and generated OpenAPI client. Add Docker Compose for MySQL/InnoDB, Prisma migrations, sample configuration and local startup instructions. Provide versioned routes, health checks and a browser-to-API smoke test.

**Acceptance checks** — Verify a clean install, configuration validation, database readiness, migrations and the smoke test. Record exact commands. Add each [root command](#verification-commands) with its implementation. A placeholder that always succeeds cannot satisfy a check.

**Local verification on 14 December 2026**

- See [setup and paths](docs/foundation.md). Node 24.20.0 and pnpm 10.34.10 passed `pnpm install --frozen-lockfile` in a fresh directory and the checkout. Ran `node scripts/setup.ts` once, then `pnpm db:generate`. The clean run used checksum-verified Prisma 6.19.2 Windows engines. The checkout also passed generation with default engine resolution.
- Applied `prisma/migrations/202612140001_foundation` on fresh local MySQL 8.4.11/InnoDB databases. Used Prisma migrate deploy for the demo, repeated with `pnpm db:migrate`, then ran `pnpm db:check` and `pnpm db:test`. All three migration histories and schema comparisons passed, including checks run by the test suites.
- Passed `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm contract:generate`, `pnpm contract:check`, `pnpm test:unit` (10), `pnpm test:integration` (2), `pnpm build` and `pnpm audit` (no known vulnerabilities). The integration tests cover InnoDB, repeated heartbeats, schema publication and a missing table returning 503 while liveness stays available.
- Verified `pnpm dev` at 390 x 844 and observed the worker heartbeat in MySQL. Ran `pnpm test:e2e` with installed Chrome. Both [360 x 800](docs/t01-360.png) and [1440 x 1024](docs/t01-1440.png) passed keyboard activation, injected request failure, successful retry through the API and overflow checks. The cached Playwright Chromium revision did not match.
- **Open environment check** - `docker compose up -d --wait mysql` could not run because Docker was unavailable. The Compose YAML parsed. The image, volume initialization and container health check still need a Docker run. The tests used a portable MySQL server bound to loopback. The server reported missing optional reference-cache and ICU data files. No business data was required.

**Verification reopened on 14 December 2026 at 68adac3**

- Fixed the formatting failure in `playwright.preview.js`. Passed `pnpm format:check`, `pnpm lint` (informational findings), `pnpm typecheck`, `pnpm contract:check` and `pnpm test:unit` (10 tests).
- Portable MySQL 8.4.11 reported InnoDB and completed foundation and identity migrations in the demo, integration and E2E migration histories. Ran `pnpm exec jest --runInBand dist/tests/integration/api.test.js` directly (2 passed). Migration history alone cannot establish schema parity.
- Docker was unavailable. The Prisma download was blocked and the local schema engine returned `spawn EPERM` during `pnpm db:check` and the preflight checks for both test suites. The Next.js build worker and direct Playwright smoke run also returned `spawn EPERM`. The registry refused the audit connection. Earlier results above remain historical.
- Follow-up on the same checkout confirmed the earlier clean install evidence and resolved the application checks using local MySQL. Prisma 6.19.2 schema-engine JSON-RPC diff from schemaDatasource to schemaDatamodel returned no differences and exit code 0 for all three databases. Both migrations were recorded on each. All five tests passed with `pnpm exec jest --runInBand dist/tests/integration --silent`.
- `pnpm build` passed with the threaded settings in apps/web/next.config.ts (select with `$env:SOKO_THREADED_BUILD="1"`). Ran `node scripts/start.ts e2e` and activated Check connection with Enter at /check in Chrome. Observed “API and database connected.” Docker initialization, the standard Playwright launch and a new online audit remain environment gaps.

### T01a — Shared interface

- [x] After T01, implement the shared design in AGENTS.md. Include the basket mark, responsive navigation, type, spacing, buttons, fields, alerts, status labels, price summaries, product tiles and tables. Use a development-only preview.

**Acceptance checks** — Inspect the preview at 390px and 1440px. Exercise hover, keyboard focus, pending, disabled, error and success states. Include a long name, missing photo, KSh 1,250,000.00 and empty list. Record component paths and screenshots. Reuse these components in feature screens.

Verified 14 December 2026. Reviewed `packages/ui/{components.tsx,index.tsx,styles.css}` and `apps/web/app/preview`. The existing development Playwright run passed `tests/browser/preview.spec.ts` including hover, keyboard focus, pending, disabled, validation and success. Both saved captures matched the run by SHA-256. Inspected [390px](docs/preview-390.png) and [1440px](docs/preview-1440.png) for the long name, photo fallback, large balance, table and empty state. Production /preview returned 404 on recheck. Reproduce with `pnpm exec playwright test --config playwright.preview.js` on demo port 3100. No fresh automated browser launch in this environment.

### T02 — Identity and demo records

- [x] After T01a, build sign-in, sign-out, password change, role checks, cooperative membership and local demo account management. Provide repeatable fictional seeding, an explicit disposable-data reset and a role-switching guide. Add each business table with the milestone that first uses it.

**Acceptance checks** — Verify that seeding twice leaves counts unchanged. Test the [access matrix](AGENTS.md#access-and-ownership) for every role and anonymous visitors. Check expired sessions, password recovery, suspension and session revocation. Use a second fictional cooperative for isolation. Repeat direct URL, forged ID, mutation and CSV checks as features become available.

Historical verification before the two-module reset, 14 December 2026. Two `node scripts/demo.ts soko_demo seed` runs each added zero and retained 13 accounts, memberships and grants apiece. `tests/integration/identity.test.ts` passed for anonymous access, all five roles, forged requests, second cooperative isolation, password changes, recovery, revocation, expiry, throttling and suspension. Existing phone and desktop account journeys passed in the earlier E2E run. See [role switching, local management and disposable reset](docs/identity.md). No destructive reset of existing data was performed. Repeat ownership and export tests as each business route is added.

**Two-module reset, 14 December 2026** - The disposable demo reset returned zero accounts, memberships, sessions, grants and cooperatives. Seeding added buyer, staff and treasurer. Repeating it added zero accounts. The operator audit remains intact. See [demo setup](docs/identity.md).

- [ ] Complete the phone and desktop sign-up journeys and check Google sign-in with a configured test client. Keep staff and treasurer grants operator-managed.

Inspected /signup at 360 x 800 and 1440 x 1024. The isolated browser walkthrough covered password mismatch, registration, login, buyer restriction on Shop overview and logout. API tests covered duplicate usernames, role injection and signed Google test tokens. Live Google sign-in remains unverified. See [setup](docs/identity.md#optional-google-sign-up-and-sign-in).

## Stage 2 - From shop receiving to market listings

**Shared schema for T03–T07a, 14 December 2026** — [Design, reproducible checks and rollback](docs/workflow-schema.md). Migration `202612140004_workflows` added records for the original three-view design. Prisma schema-engine comparisons returned no differences after a fresh four-migration install and upgrades of demo, integration and e2e. The direct Jest integration run passed 8 tests, including the new trace from farmer quote to collection, duplicate vote, cross-cooperative booking, and competing stock and slot writes in `tests/integration/workflows.test.ts`. These are database checks. The application commands, UI journeys and remaining acceptance cases below stay open.

### T03 - Shop Overview supply records and access

- [x] After T02, prepare cases A and B through repeatable, disposable demo fixtures. Use the existing ledger and valid linked source records. Keep legacy procurement prerequisites internal to setup. List incoming deliveries with supplier, reference, product, unit, ordered quantity and outstanding quantity.

**Screen** — Open Shop Overview and select an incoming delivery to receive. Show a clear empty state when nothing is due. Use one header with only Campus Market and Shop Overview as top-level destinations, subject to permissions.

**Acceptance checks** — Verify [cases A and B](#financial-acceptance-fixture). Run setup twice without duplicating cash, advances or deliveries. Confirm no stock is for sale before receipt. Deny buyers and unrelated accounts access to deliveries by direct URL and API. Confirm staff cannot change supplier payments or prices. Test unbalanced entries, duplicate sources, changed retry inputs and rollback. Complete the walkthrough without a member or farmer login.

**Initial verification on 15 December 2026**

The [demo fixture](packages/db/infrastructure/fixture.js) creates the opening contribution and prepaid purchase in one transaction. The [shop API](backend/src/server/shop.rs) serves scoped, outstanding lines to the [incoming deliveries screen](apps/web/app/incoming.jsx). At T03, expanding a line was read-only. T04.1 added receiving and simulated refunds.

| Check | Evidence from disposable MySQL 8.4.11 and Chrome |
| --- | --- |
| Opening funds and prepayment | One KSh 15,000.00 capital entry and one KSh 10,000.00 purchase. Two successive setup runs each left two journal entries, one line, KSh 5,000.00 cash, KSh 10,000.00 advances, zero inventory and no batches. Concurrent retries also returned the same ID. |
| Incoming deliveries | Staff saw the empty queue before setup. Staff and treasurer then saw Mwangaza Farm, Grade A Tomatoes, supply-001. Enter expanded the paid line showing 40 boxes ordered, 0 received, 0 refunded and 40 outstanding. No member or farmer login was needed. |
| Market | The market API returned an empty array after both runs. Campus market displayed "No produce listed yet" before receipt. |
| Access | Chrome denied the direct shop URL to a visitor and a buyer. The API returned 401 for anonymous and suspended sessions and 403 for a buyer. Foreign cursors returned no rows. The role policy denied cross-cooperative reads and staff pricing. Staff could not seed supplier payment or POST payment and price changes to the read-only endpoint. |
| Financial controls | Tests rejected unbalanced entries, duplicate sources, conflicting retries and altered fixture terms. A forced rollback preserved the balance. |
| Layout and paging | Inspected the expanded line at 360 x 800 and 1440 x 1024 without horizontal overflow. In a separate pagination check with 22 due lines, both widths showed 20, then 2, then the original 20. See [audit findings](docs/audit.md) for keyboard details. |

**Reproduce.** On a fresh disposable demo, follow [local setup](docs/foundation.md) and [account setup](docs/identity.md). Check the empty staff queue, run `pnpm demo soko_demo supply` twice, reload Shop overview and expand Tomatoes. Compare Campus market before receiving any stock. Sign out and try `/?view=Shop%20overview` as a buyer. The walkthrough used the same fixture function directly on an isolated database. It left the regular demo unchanged.

**Focused regression run.** Passed 16 tests in six suites with a migrated integration database. The Chrome checks above were performed separately from Jest.

```sh
pnpm compile
pnpm test:unit
pnpm test:integration
```

**T03 accepted on 17 December 2026.** The [buyer](docs/buyer-360.png) opens Campus market and reaches My orders through Account. [Staff](docs/shop-1440.png) and [treasurers](docs/treasurer-390.png) open Shop overview. The mobile Menu and Account disclosures restore focus on Escape. Both paging directions return focus to Incoming deliveries, including page one.

Chrome verified the seeded delivery and directly denied shop access to visitors, buyers and a session belonging only to another cooperative. The buyer API request returned 403 and the unrelated session returned 401. A fictional buyer with treasurer rights opened Shop overview and retained My orders. Browser fixtures isolated all eight grant combinations and 22-row keyboard pagination. The integration suite independently exercised MySQL pagination and repeat setup. Repeat mutation denials when pricing and payment endpoints exist.

Reproduce with the pinned tools, migrated disposable databases and installed Chrome. Run `pnpm build`, set `$env:PLAYWRIGHT_CHANNEL="chrome"` in PowerShell, then run `pnpm test:e2e --workers=1` and `pnpm exec playwright test --config playwright.preview.js --output=.local/nav-preview`. All 20 production checks and the development preview passed. Inspected 360, 390 and 1440px screenshots plus 720 × 512 reflow. Native 200% browser zoom remains unverified for T08a.

Formatting, lint (informational findings), type checking, generated client comparison, build, 21 unit tests, 15 integration tests and schema checks on all three databases passed. The dependency audit reported no known vulnerabilities. No migration was required.

**Historical verification on 14 December 2026**

- Added the internal posting service in `packages/db/infrastructure/ledger.ts` and `posting.ts`. Commands must authorise the actor, validate the source and call post inside the same READ COMMITTED transaction. Lock the cooperative Fund before posting. Journal rows carry one equal debit and credit, a unique source and entry type, and an actor-scoped retry fingerprint. No client posting route is exposed.
- Applied `202612140003_ledger` to integration and all three migrations to a separate blank MySQL 8.4.11 database using Prisma schema-engine applyMigrations. Both schema diffs were clean. Use `pnpm db:migrate` and `pnpm db:test` for normal setup. Retain the additive tables on application rollback. Do not reset identities with journal references.
- Passed `pnpm format:check`, `pnpm typecheck`, `pnpm test:unit` (13) and `pnpm exec jest --runInBand dist/tests/integration --silent` (6). Covered duplicate sources, key conflicts, rollback, concurrent retries, competing payments and protected deposits. These are ledger tests. The revised A/B fixtures and delivery screen were pending at that time. See the 15 December checks above.

### T04 - Shop Overview inventory and Campus Market listings

- [x] After T03, record accepted and rejected deliveries, outstanding advances, replacements and supplier refunds. Let staff manage product names, units, farm details and photos. Add batch movements, selling price management, stock counts, discrepancy review and approved write-offs. Publish received, priced stock only.

- [x] T04.1 — Receive goods, record rejected units, receive replacements and simulate supplier refunds. See the [walkthrough](README.md#receive-a-delivery) and [command contract](docs/receiving.md).

**Verified 17 December 2026.** Receiving 38 of 40 boxes recorded KSh 9,500 inventory and left KSh 500 in supplier advances. Two replacement boxes brought inventory to KSh 10,000. In a separate run a KSh 500 refund brought cash to KSh 5,500 with inventory unchanged. Both paths cleared the advance. Rejected-only receipts created no batch or posting. MySQL tests covered rollback, duplicate references, stale reviews, competing receipt and refund, and retries. Unit tests checked cent allocation from both ends. Supertest verified role, scope, CSRF and origin checks.

All 23 unit, 19 MySQL integration and 22 Chrome tests passed. The Chrome journey used a separate fictional purchase including delivery charges, retried a lost confirmation response and checked that unpriced stock stayed off sale. Format, lint, typecheck, client comparison, production build and schema checks passed. The audit reported no known vulnerabilities. No migration was needed. Pricing, publication, counts, losses and full case C remain open.

- [x] T04.2 — Manage public product details and treasurer pricing. See [setup, permissions and photo credits](docs/catalogue.md).

**Verified 17 December 2026.** Staff edited public labels and selected a local photo after receiving 40 units. The treasurer rejected a zero price in the form, published at KSh 350.00 and changed the price to KSh 360.50. A signed-out browser observed both prices after refresh. Withdrawal removed the listing from the market API. Replays returned the saved outcome, while conflicting retries and stale versions returned 409. See the [desktop staff editor](docs/catalogue-details.png), [phone price confirmation](docs/catalogue-pricing.png) and [visitor market](docs/catalogue-market.png).

Applied six migrations on a blank MySQL 8.4 database and upgraded the local demo, integration and E2E databases with no schema drift. Passed format, lint, typecheck, generated client comparison, build, 25 unit tests, 19 integration tests and 24 Chrome tests at 360 and 1440px. The dependency audit reported no known vulnerabilities. Reproduce with the pinned tools and `PLAYWRIGHT_CHANNEL=chrome` using `pnpm test:e2e --workers=1`. Full case C and the remaining T04 checks stay open.

- [x] T04.3 — Browse Campus market. See the [walkthrough](README.md#browse-campus-market).

**Verified 17 December 2026.** The MySQL workflow fixture checked case C before any deposits or collections. It showed 40 available boxes at KSh 350, KSh 10,000 inventory, zero supplier advances and zero sale postings. The test computed KSh 4,000 projected gross profit from listing price, available quantity and batch cost. This is a projection, not recognised revenue.

A signed-out Chrome session saw the [received product at 360px](docs/market-360.png) from the disposable E2E database. The feature and grid both reflected the price change from KSh 350 to KSh 360.50 on refresh. A separate four-product browser fixture checked one, two and three columns at 360, [800](docs/market-800.png) and [1440](docs/market-1440.png) pixels, 4:3 crops, a broken image, farm search, sold-out recovery and filter persistence. The weekly selection uses Nairobi Monday boundaries. Pickup time selection displays an availability notice until T05.

Passed 25 unit, 19 integration and 26 browser checks, formatting, lint (informational findings), type checking, contract comparison, build and all three schema comparisons. Audit reported no known vulnerabilities. Reproduce with the root checks and `PLAYWRIGHT_CHANNEL=chrome` using `pnpm test:e2e --workers=1`. No migration required. Counts and losses follow in T04.4.

- [x] T04.4 — Record physical counts, pause disputed batches, reconcile recounts and approve stock losses. See the [command contract](docs/counts.md), [desktop staff form](docs/counts-staff.png) and [phone approval](docs/counts-approval.png).
- [ ] After T06, repeat with paid holds. Verify blocked handover, release and refund before loss, then reconcile stock and deposits.

**Verified 17 December 2026.** A count of 41 against 40 paused sales without increasing inventory. A documented recount restored 40 available. Approving one missing box at KSh 250 reduced inventory to KSh 9,750, left cash at KSh 5,000 and reduced operating profit by KSh 250 once, calculated from journal entries. Tests covered rollback, concurrent retries, competing approval and recount, a synthetic reserved counter and cross-cooperative denial. A separate Chrome journey recorded one spoiled box among 40, checked that the visitor listing disappeared and saw 39 available after approval.

Seven migrations applied on an empty MySQL database and existing local databases upgraded without drift. Passed 28 unit tests, 21 integration tests and 26 Chrome checks at 360 and 1440px. A focused rerun verified keyboard access to approval at a 720 × 512 CSS viewport equivalent to 200% desktop zoom. Formatting, lint, type checking, client comparison and build passed. The dependency audit found no known vulnerabilities.

**Shop Overview** — Select a delivery, enter accepted and rejected units, then review the batch and outstanding balance. Show on-hand, reserved, available and collected quantities separately. Let a treasurer set a positive price. Reflect availability and price changes in Campus Market.

**Campus Market** — Lead with the campus location and a featured weekly box. Pair an editorial produce photo with the seller, price, pickup location and “Choose pickup time”. Below it, provide search, availability filtering and a product grid using consistent 4:3 photos. Use three columns on wide screens, two where they fit and one on small phones. Stack the feature on mobile. Keep a sold-out listing informative and offer a way back to available products.

**Acceptance checks** — Verify case C. Separately receive 38 of 40 boxes at KSh 250. Confirm 38 available, KSh 9,500 inventory and KSh 500 outstanding. Replay the receipt, then accept two replacements. In another run refund the outstanding KSh 500 instead. Check over-receipt rejection, duplicate refunds, rounding with delivery charges, unexplained surplus and an authorised one-box loss. Verify the loss reduces inventory and operating profit by KSh 250 once.

## Stage 3 — From checkout to handover

### T05 — Slots, checkout and simulated payment

- [x] After T04, build slot management and the transactional outbox with leased worker processing before taking reservations. Let signed-in buyers add, change and remove basket items. Recalculate quantities, prices and totals on the server. Implement stock and slot holds, simulated success and failure, expiry, buyer order history, private receipt retrieval, cancellation and refund. Provide a controlled test clock and a documented way to process due jobs.

**Screen** — Keep quantity, line totals and pickup details visible while the buyer chooses a slot. Show remaining time on a hold. Mark full slots with text. Before payment show the final amount and simulation label. On success display a receipt with order reference, pickup instructions and “View my order”. If a hold expires, keep the basket and let the buyer select another time.

**Acceptance checks** — Verify basket edits, out-of-stock recovery and rejection of client-supplied totals. Race two independent requests for the final unit and then for the final slot. Exactly one succeeds in each test and the loser retains no partial hold. Replay a payment and a cancellation. Verify one receipt, one refund and one release. Reject late payment on expired holds. Paid, uncollected orders remain outside recognised sales.

Also test a stopped worker, a confirmation exactly at expiry, payment racing expiry, a retry after payment failure, a price change during a hold, mixed-cost batches and a slot reduction below committed capacity. With KSh 5,000 cash before a KSh 10,500 prepayment, confirm KSh 15,500 cash, KSh 10,500 customer deposits and KSh 5,000 spendable. Block a KSh 5,001 expense despite enough total cash.

**T05.1 verified 17 December 2026.** Staff can create and edit future Nairobi pickup windows under Shop overview. [Phone](docs/pickup-360.png) and [desktop](docs/pickup-1440.png) Chrome checks covered invalid times, a simulated full slot, fixed booked times and a capacity increase. The [worker guide](docs/pickup.md) covers due jobs and operator replay. No migration required.

Disposable MySQL tests ran the Rust API and competing workers. They covered access denials, command replay, rescheduling, capacity below commitments, release rollback, simulated crash recovery from a persisted lease, expiry with one stock release, paid-order preservation, three failed attempts and repaired replay. Test fixtures set deadlines directly. Buyer holds, payment races and confirmation at the exact deadline remain open for T05.2–3.

Passed formatting, lint with informational findings, type checking, contract comparison, build, three schema checks, 6 Rust tests, 26 Jest unit tests, 22 integration tests and 28 Chrome checks with one worker. The pnpm audit reported no known vulnerabilities. Native 200% zoom and load testing remain open.

**T05.2 verified 17 December 2026.** [Buyer basket and reservations](docs/basket.md) use one active hold per buyer. Two independent MySQL buyer sessions raced for the final unit and then the final slot. Each race produced one successful hold and one conflict. The loser kept the basket with no partial hold. Checked ownership, supplied totals, blocked stock, stale prices and pickup times, frozen prices, mixed FIFO costs, replay and both expiry paths. The hold ends at the earlier of 15 minutes or slot start. No new migration.

Inspected price review at [360px](docs/basket-360.png) and [1440px](docs/basket-1440.png) and the [phone](docs/hold-360.png) and [desktop](docs/hold-1440.png) countdown. The browser fixture changed KSh 350 to KSh 360.50 per box. Reserving three boxes held KSh 1,081.50 of produce and reduced availability from 40 to 37. Advancing the disposable order deadline restored 40 available and kept three in the basket. No payment or user trial occurred.

Passed 7 Rust tests, 26 Jest unit tests, 23 integration tests and 30 Chrome checks with one worker. Format, lint (informational findings), type checking, contract, build and all three schema comparisons passed. The pnpm audit found no known vulnerabilities. Native 200% zoom and load trials remain open. T05.3 remained pending at this stage.

**T05.3 verified 17 December 2026.** [Checkout and My orders](docs/checkout.md) cover simulated success and failure, retries, private receipts, cancellation, refunds and pickup reminders. Verified the exact deadline with the worker stopped, concurrent expiry, replay, owner isolation, rollback and one linked refund and release. No migration required.

Case D reserved 30 of 40 boxes at KSh 350. Cash rose from KSh 5,000 to KSh 15,500 with KSh 10,500 in deposits, KSh 5,000 spendable and no sales or cost of goods sold. The fixture posting adapter rejected a KSh 5,001 expense. Refund restored KSh 5,000 cash, zero deposits and 40 available boxes.

Passed 9 Rust, 26 Jest unit, 24 integration and 30 Chrome tests. Inspected checkout, receipt and refund at 360 and 1440 px. Format, lint, type checks, contract, build, schema checks and pnpm audit passed. MySQL EXPLAIN used the cooperative and buyer history index for newest-first order IDs. Native 200% zoom, load tests and human trials remain open.

### T06 — Pickup and handover

- [ ] After T05, build the staff queue ordered by slot. Track paid, packing, ready and collected states. Show each status in the buyer’s order history. Record arrival and handover separately. Support missed pickup review and cancellation of orders affected by confirmed stock loss. Keep codes out of logs and shared displays.

**Screen** — Give staff a time-ordered queue with order search, a status filter and a clear next action per row. On mobile use labelled rows showing time, reference, quantity and state. After handover show confirmation and return to the same queue position. Never expose a valid collection code in shared screenshots.

**Acceptance checks** — Reject invalid codes, premature collection, repeated handover and cancellation after pickup. Confirm one successful handover converts reserved stock to collected stock exactly once. Verify the buyer sees the new status and staff can measure waiting time. Race cancellation against handover. Exactly one outcome may commit. Test a missed pickup and damaged reserved stock. Confirm each refund, release and code invalidation occurs once. Reconcile the affected batch before reopening sales.

**1 January 2027 · Waiting buyers.** [Run 53142648199](https://github.com/membli7/sokocampus/actions/runs/53142648199) passed 299 tests and restored 43 tables on the previous revision. Added [staff filtering by recorded arrival](docs/handover.md#waiting-buyers). Local production web build, Prisma generation, contract check, changed JS formatting and lint, 47 unit tests, lockfile audit and both focused browser cases passed. Inspected synthetic 360, 390 and 1440 pixel layouts and a 720 pixel viewport at 200% CSS zoom. The queue axe scan found no violations in the selected WCAG A and AA rules at 390 pixels and at zoom. Verify the 22-order cursor fixture and authenticated handover in CI. Pending checks include peak queue query plans, physical phones and screen readers.

**2 January 2027 · Buyer check-in.** [Run 53177580264](https://github.com/membli7/sokocampus/actions/runs/53177580264) passed 301 tests and restored 43 tables on the previous revision. [The planner keeps checked-in orders visible](docs/student-hub.md#checked-in-pickups-after-the-window-ends--2-january-2027) after the window ends. The four new browser cases failed against the old build. All 16 focused cases passed after the change. Local production build, contract check, Prisma generation, changed JavaScript lint and formatting, 47 unit tests and the lockfile audit passed. Inspected synthetic 360, 390 and 1440 pixel layouts plus 200% CSS zoom at 720 pixels. The pickup region had no selected WCAG A or AA axe violations at 390 pixels or at zoom. Check the branch workflow for the MySQL and authenticated browser journeys. Physical devices, screen readers and peak query plans remain open.

**2 January 2027 · Shared collection devices.** [Run 53245141780](https://github.com/membli7/sokocampus/actions/runs/53245141780) passed 305 tests and restored 43 tables on the previous revision. Added [staff code clearing](docs/handover.md#collection-codes-on-shared-devices) on focus changes, inactivity and explicit dismissal. Six checks reproduced retained digits before the fix. All eight focused mobile and desktop checks passed afterward, including a delayed timer. Local production web build, contract, changed JavaScript formatting and lint, 47 unit tests and dependency audit passed. Inspected empty forms at 360, 390 and 1440 pixels and at 200% CSS zoom on a 720-pixel viewport. The selected WCAG A and AA axe rules flagged no issues on the form at 390 pixels or at zoom. Verify the real test account handover in CI and repeat on physical devices with screen readers and autofill.

## Stage 4 — Reports and evidence

### T07 — Expenses and Shop Overview

- [ ] After T06, let the treasurer enter an expense dated by the server with category, amount, reference and reason, review the resulting cash balance and reverse a mistake with a linked correction. Build the dashboard, source links and CSV from one reporting service.

**Screen** — Put batch and date filters beside the heading. Lead with gross profit and its period. Group sales, cost and remaining stock in one aligned summary. Place upcoming pickups below, with a route to the full queue. Let staff drill into the calculation and export the filtered records. Show projected returns separately from realised results. Make zero activity distinct from a failed report request.

Show period sales, cost of goods sold, gross profit, stock losses, operating expenses and operating profit. Show closing cash, spendable cash, advances, prepaid orders, available and reserved units and inventory value at the period end. Use Nairobi dates with an exclusive next-day cutoff. A batch filter limits sales, costs and stock to that batch. Label cooperative-wide balances and unallocated expenses separately. Never present a batch gross margin as cooperative operating profit.

**Acceptance checks** — Verify cases D and E. Compare filtered screen and CSV against independent calculations, including a local midnight boundary, a different price and quantity and two batches. Reject unauthorised and unaffordable expenses. Confirm an expense replay posts once. Test a reversal and the protected deposit rule. Check retained profit and trace each total to permitted records.

### T07a — Reconciliation and retry recovery

- [ ] After T07, verify all operations against the double-entry rules in AGENTS.md. Build a reconciliation command that compares independent source records to the journal, explains discrepancies by event ID and exits nonzero on imbalance. Test outbox replay, expiring worker leases and recovery after a crash.

**Acceptance checks** — Run A–E with a balance check after every step. Inject a failure between stock consumption and journal posting and verify full rollback. Replay the same request concurrently and confirm a single economic effect. Reuse the key with changed input and verify rejection. In disposable test data introduce a mismatch and verify the command identifies it without modifying the records.

### T08 — Integrated acceptance

- [ ] After T07a, automate the full A–E sequence below against a fresh fixture. Add regression tests for each failure path above. Use MySQL transaction tests with independent connections for races. Run the complete suite and check both modules on phone and desktop.

**Acceptance checks** — Navigate from incoming delivery through receipt, listing, checkout, pickup and report using the correct roles. Check keyboard navigation, visible focus, validation messages, empty states and narrow layouts. Record tested viewport sizes and any unverified checks. Fix regressions before closing this task.

### T08a — Visual and accessibility review

- [ ] After T08, run a browser walkthrough with seeded records. Save a repeatable browser test and capture the views below at 390 × 844 and 1440 × 1024. Also check the layout at 360px, 768px and 200% browser zoom. Store review evidence under docs/ui-review/ or link to equivalent test artifacts.

| View | Required evidence |
| --- | --- |
| Market | In-stock feature, photo fallback, no search results and a clear reset action |
| Checkout | Full slot, expired hold, failed payment recovery and successful simulated receipt |
| Shop receiving | Partial receipt, outstanding units, unpriced batch and published listing |
| Staff queue | Ready order, invalid code feedback and successful collection |
| Shop Overview | A–E fixture totals, filtered details and empty period |

**Acceptance checks** — Complete the buyer journey using only the keyboard. Check reading order, focus recovery, contrast, touch targets and status announcements. Confirm no clipped prices, hidden controls, unintended page scrolling or broken images. Compare the header, colours, spacing and labels across all five screens. Record defects, fixes and repeat checks. Leave this task open if the browser review is incomplete.

### T08b — Automated checks and local recovery

- [ ] After T08, create GitHub Actions checks for pull requests using isolated MySQL, the root verification scripts, dependency audit and container builds. Add structured logs, OpenTelemetry traces and health checks across the API and worker. Document migration compatibility, rollback, backup, restore and failed-job replay.

**Acceptance checks** — Run the pipeline locally where possible. On disposable infrastructure upgrade a prior schema, run the smoke test, restore a backup into a separate database and compare record counts and A–E balances. Stop the worker, enqueue an expiry, restart and verify one release. Exercise simultaneous checkouts with a reproducible load script. Record concurrency, duration, p95 latency, errors and inventory invariants. Distinguish local results from observed remote CI. Do not deploy or connect to live accounts.

Use a repeatable local baseline of 10 concurrent buyers making 100 reservation requests against ample stock and capacity. Target p95 below 2 seconds with zero unexpected errors. Record hardware, versions, dataset and actual results. This is a proposed local target. Run the final-unit and final-slot contention checks separately. Double allocations, unbalanced entries or leaked reservations always fail acceptance.

**29 December 2026 · Recovery checks.** Added a [populated upgrade and restore drill](docs/recovery.md) for private card marks, unread event bookmarks and market balances. Local verification passed 43 JavaScript unit tests, 84 browser cases, the production web build, contract comparison and changed JavaScript formatting and lint. The lockfile audit reported no advisories. Docker was unavailable locally. Check the recovery step on the matching GitHub Actions run for the MySQL result. The worker restart, load and off-host recovery checks remain open.

**29 December 2026 · Interrupted holds.** [Run 52496663799](https://github.com/membli7/sokocampus/actions/runs/52496663799) passed the previous populated recovery drill. Added [Linux worker interruption and retry coverage](docs/pickup.md#interrupted-expiry-drill) and shared the complete reservation check across checkout and release. Local checks passed 43 JavaScript tests, contract comparison, changed test formatting and lint, and the production web build. The lockfile audit reported no advisories. Use the matching Actions integration step for the Rust worker and MySQL results. Next run the 10-buyer baseline and test restoration on a separate disposable host.

**29 December 2026 · Concurrent reservations.** [Run 52547798332](https://github.com/membli7/sokocampus/actions/runs/52547798332) passed the interrupted-worker and 41-table recovery checks. Added the [ten-buyer load test](docs/reservation-load.md) to the integration suite. Local checks passed 43 JavaScript unit tests, the production web build, contract comparison and changed test formatting and lint. The lockfile audit returned no advisories. Local Docker and Cargo were unavailable. For each commit, check the Actions integration log for `reservation-baseline` and the final test result. Still open are an independent-host restore and sustained load measurements.

**30 December 2026 · Reply privacy and recovery.** Added [private read marks](docs/student-hub.md#private-unread-replies--30-december-2026) with access checks, an unread filter and a populated migration and restore test. Check the integration, recovery and two-student browser suites on this commit. Local Docker and Cargo remain unavailable. [Previous CI run](https://github.com/membli7/sokocampus/actions/runs/52600819549) measured 100 reservations by 10 concurrent buyers with zero errors and p95 of 226.67 ms. The 2,264 ms loopback workload does not establish sustained capacity. Independent-host recovery remains open.

**30 December 2026 · Fresh-server recovery.** [Previous CI run](https://github.com/membli7/sokocampus/actions/runs/52649772377) passed 238 unique tests and restored 42 tables on one server. The [updated drill](docs/recovery.md) replaces that server, checks session invalidation and worker readiness, then verifies two learners’ private lists through the API. Local checks passed 44 JavaScript unit tests, the web build and client contract verification. Upgraded the minimatch override from 11.0.10 to 11.0.25 after a moderate advisory in the test dependency chain. Frozen lockfile validation and the revised audit passed with zero advisories. Docker and Cargo were unavailable locally. Check the matching Actions recovery log for the two-instance result. Off-host restore and sustained traffic remain open.

**30 December 2026 · Campus opportunities.** [Run 52690381981](https://github.com/membli7/sokocampus/actions/runs/52690381981) passed 239 unique tests and fresh-server restore for the previous revision. Added a [private gig tracker](docs/student-hub.md#private-gig-tracker--30-december-2026), verified-mode access checks, pagination tests and applied gig recovery evidence. Check the new commit's workflow and exercise the tracker on installed phones before sign-off.

**30 December 2026 · Saved event schedule.** [Run 52735449798](https://github.com/membli7/sokocampus/actions/runs/52735449798) passed 242 unique tests and restored 42 tables with the gig tracker. Added a [private upcoming schedule and local planner checks](docs/student-hub.md#saved-event-schedule--30-december-2026). Verify account switching, filtered pagination, reschedules and hidden events in the new workflow. Repeat on installed mobile browsers with a screen reader before sign-off.

**30 December 2026 · Board mentions.** [Run 52786749440](https://github.com/membli7/sokocampus/actions/runs/52786749440) passed 249 unique checks and the 42-table recovery drill for the saved schedule. Added [public mentions and private read marks](docs/student-hub.md#public-mentions-and-private-read-marks--30-december-2026). Check the updated migration, restore and real-account tests on this commit. Physical-device and sustained-load verification remain open.

**31 December 2026 · Unread activity.** [Run 52838266757](https://github.com/membli7/sokocampus/actions/runs/52838266757) passed 257 unique tests and the 43-table restore for mentions. Added a [combined inbox](docs/student-hub.md#unread-activity--31-december-2026) and checks for independent read marks, audience changes, paging and restored privacy. Local checks passed the contract, edited JS format and lint, 46 JS unit tests, production web build and 94 browser checks with synthetic data. Inspected 360 and 1440 pixel layouts. Pinned Jest’s transitive glob to 15.0.5 and refreshed the lockfile. The frozen lockfile check passed and pnpm audit went from three moderate findings to zero. Verify the frozen install, Rust, authenticated MySQL tests and fresh-server restore in this commit’s workflow. Physical devices, screen readers and sustained load remain open.

**31 December 2026 · Inbox topic filters and load checks.** [Run 52882645733](https://github.com/membli7/sokocampus/actions/runs/52882645733) passed 260 tests and the 43-table restore for the unified inbox. Added [server-side topic filtering and an eight-reader baseline](docs/student-hub.md#filter-unread-activity-by-topic). Local checks passed the contract, changed JS formatting and lint, 46 JS unit tests, production web build and 10 focused browser checks. Inspected 360 and 1440 pixel layouts. Updated Jest’s transitive glob and minimatch pins to 15.0.14 and 11.0.26 after a low-severity advisory. Frozen lockfile validation and pnpm audit passed. Verify the pinned CI build, authenticated browser journey and both activity-baseline measurements. Repeat with sustained mixed reads and writes, physical devices and assistive technology before sign-off.

**31 December 2026 · Planner review.** [Run 52919672970](https://github.com/membli7/sokocampus/actions/runs/52919672970) passed 263 tests and restored 43 tables. Eight readers made 320 full-inbox and 336 topic requests, with p95 of 53.90 ms and 26.99 ms respectively on that CI host. Added [planner navigation and event revalidation](docs/student-hub.md#review-event-changes-in-the-planner--31-december-2026). Local contract, changed JS formatting and lint, 47 JS units, production web build, 10 focused browser checks and dependency audit passed. Inspected synthetic alerts at 360 and 1440 pixels. Check the authenticated dual-session reschedule in branch CI. Test focus and calendar import on installed phones and continue sustained mixed-load verification before release.

**31 December 2026 · Saved course practice.** [Run 52961593944](https://github.com/membli7/sokocampus/actions/runs/52961593944) passed 270 tests and the 43-table recovery drill on the previous revision. Added [private course counts and practice shortcuts](docs/student-hub.md#saved-courses--31-december-2026) and checked the two learners' distinct marks in recovery assertions. The contract, changed JS formatting and lint, 47 JS unit tests, production web build, dependency audit and eight focused browser checks passed locally. Inspected synthetic 360 and 1440 pixel layouts. Verify the MySQL exclusions, two-session practice and restored counts in branch CI. Remaining checks include installed phones, screen readers and sustained mixed load with large bookmark sets.

**1 January 2027 · Shared windows.** [Run 53004512052](https://github.com/membli7/sokocampus/actions/runs/53004512052) passed 276 tests and the 43-table recovery drill on the previous revision. Added [window focus checks and pickup privacy](docs/student-hub.md#returning-to-a-shared-window--1-january-2027). All four new mobile cases failed against the prior build. All 34 focused phone and desktop checks passed after the change. Inspected the session, receipt and planner layouts at 360 and 1440 pixels. The local production web build, contract, changed-file formatting and lint, 47 JavaScript unit tests and lockfile audit passed. Check the authenticated session swap in CI. Test split-screen use, installation, suspension and screen readers on physical devices. Sustained mixed load remains open.

**1 January 2027 · Study and inbox load.** [Run 53045260610](https://github.com/membli7/sokocampus/actions/runs/53045260610) passed 284 tests and restored 43 tables on the previous revision. Practice queries now select answer text only for a reveal. Added a [one-minute mixed workload](docs/student-hub.md#mixed-study-and-inbox-load--1-january-2027) across 16 student sessions with stale retries and per-account state checks. Local contract comparison, Prisma generation, changed JavaScript formatting and lint, 47 JavaScript unit tests, production web build and lockfile audit passed. Check the matching GitHub Actions run for Rust and MySQL results, including the study-mixed record. Longer load trials, physical device installation and screen reader checks remain open.

**1 January 2027 · Unread posts in the planner.** [Run 53079332302](https://github.com/membli7/sokocampus/actions/runs/53079332302) passed 285 tests and restored 43 tables. The prior mixed study check completed 2,448 requests in 60.004 seconds with p95 of 22.34 ms for writes on that runner. Added [private unread counts and direct topic navigation](docs/student-hub.md#unread-posts-in-my-planner--1-january-2027). Local contract, changed JavaScript formatting and lint, 47 JavaScript unit tests, lockfile audit and web build passed. Inspected 360 and 1440 pixel layouts. Verify multi-account counts, the two-session event journey and the restored summary in branch CI. Physical devices, screen readers and longer peak load trials remain open.

**1 January 2027 · Offline practice and updates.** [Run 53110025381](https://github.com/membli7/sokocampus/actions/runs/53110025381) passed 293 tests and restored 43 tables on the previous revision. Expanded [offline practice](docs/student-hub.md#updating-offline-practice--1-january-2027) to 12 questions, verified active worker replies and added retry without discarding drafts. The local production web build, contract, changed-file formatting and lint, lockfile audit, 47 JavaScript unit tests and 14 focused browser cases passed. Inspected phone and desktop layouts and scanned the expanded offline page with axe. Check the signed-out launch in branch CI. Installed Android and iOS upgrades, screen readers and sustained peak load remain release checks.

The same-URL upgrade trial caught a stale readiness check in `dbd5eb4`. Both new regression cases failed before the fix. After waiting for the update check, all 16 focused browser cases, 47 unit tests, the contract check, changed-file lint and formatting and the web build passed. Verified the actual transition from three to 12 questions with unsubmitted drafts at both viewport sizes.

**2 January 2027 · Planner opportunities.** [Run 53275047693](https://github.com/membli7/sokocampus/actions/runs/53275047693) passed 313 distinct tests and 43-table recovery on the preceding revision. Added [private gig counts and tracker shortcuts](docs/student-hub.md#my-opportunities-in-the-planner). Local checks passed for the web build, client contract, changed JS/JSX lint and formatting, 47 unit tests and 18 focused browser cases. Reviewed the panel at 360 × 800, 390 × 844, 1440 × 1024 and 720 × 1400 with 200% CSS zoom. Scoped axe checks at 390 and at CSS zoom returned no violations. Verify Rust, MySQL isolation across pages and both block directions, signed-in navigation and recovery in branch CI. Physical installs, browser zoom, assistive technology and sustained load remain open.

### T09 — Reproducible handoff and BBIT evidence

- [ ] After T08a and T08b, repeat setup from a clean checkout and update the README with tested commands, safe reset instructions, roles and a short A–E walkthrough. Prepare a concise project report and evaluation worksheet.

**Acceptance checks** — Verify that another clean run reproduces A–E without manual database edits. Include the problem, objectives, scope, feasibility assumptions, functional and quality requirements, limitations and recommendations. Include a use case diagram, an entity relationship diagram, a system architecture diagram and a data flow diagram showing the receipt-to-pickup workflow. Map each objective to milestone IDs, checks and observed results. Explain the simulation boundary and outstanding fieldwork.

## Financial acceptance fixture

Run these steps in order with no other transactions or delivery charges. Use separate fixtures for failure tests.

| Case | Action | Expected outcome |
| --- | --- | --- |
| A | Seed KSh 15,000 in opening shop funds using a balanced opening entry. | Cash and opening capital are KSh 15,000 each. Sales, deposits and inventory are zero. |
| B | Seed a paid supply order for 40 boxes at KSh 250 each. | Debit supplier advances and credit cash by KSh 10,000 once. Cash is KSh 5,000. No stock is available yet. |
| C | Receive all 40 and list at KSh 350 each. | 40 available. Supplier advances are zero. Projected gross profit is KSh 4,000. Recognised sales are zero. |
| D | Prepay 30 boxes, then hand them over. | Sales KSh 10,500. Cost of goods sold KSh 7,500. Gross profit KSh 3,000. Ten boxes remain worth KSh 2,500. |
| E | Pay a KSh 500 operating expense. | Operating profit KSh 2,500. Cash KSh 15,000. Cash plus inventory equals KSh 17,500. |

Pause after prepayment in D. Cash is KSh 15,500, deposits are KSh 10,500, 30 units are reserved, 10 are available and recognised sales remain zero. After handover, deposits and reservations are zero. After E, KSh 15,000 cash + KSh 2,500 inventory = KSh 15,000 opening capital + KSh 2,500 retained profit.

## Verification commands

These are planned commands. Document the pinned tools, environment files, Playwright installation and separate disposable databases before running them. Wait for MySQL readiness. Apply migrations separately to the selected demo and test databases. Never seed the main acceptance fixture with unrelated transactions.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait mysql
pnpm db:migrate
pnpm db:check
pnpm db:seed:demo
pnpm format:check
pnpm lint
pnpm typecheck
pnpm contract:check
pnpm test:unit
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm audit
pnpm finance:reconcile
```

Use `db:check` for migration history and schema drift. Use `contract:check` for generated client drift. Run the demo walkthrough before comparing reconciliation totals with case E. Integration and browser suites must use their own isolated fixtures.

Make pnpm dev start the local web, API and worker. Make the E2E script start and stop its own test services. Have CI apply migrations to a clean database and check migration drift. Run the seed and reconciliation commands only against dedicated demo data. Keep load tests and restore drills separate from normal development startup.

A missing dependency, unavailable browser or skipped concurrency test is an open verification gap. Report it accurately. Do not substitute SQLite results for MySQL concurrency checks.

## Human evidence and optional work

Prepare interview questions for a buyer, treasurer and shop staff member, plus a worksheet comparing walk-in paper records with scheduled app pickups. Capture sample size, median arrival-to-handover time, absolute stock discrepancy and report preparation time. Leave actual interviews, consent, trial results and supervisor approval to humans. Never fabricate evidence. Missing field data does not block software implementation.

Stop after verified core delivery unless the user requests an extension. Keep campus housing and jobs, a simulated loan register, demand forecasting against a previous-week baseline and a payment-provider sandbox as separate follow-up tasks.
