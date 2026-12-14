SokoCampus | AI coding agent execution plan
Build and verify a runnable Next.js and NestJS application backed by MySQL/InnoDB for a student cooperative. Connect My chama, Campus market and Shop overview to the same persistent data. A purchase approved by members must be traceable through stock receipt, student checkout, collection and the financial report.
Start or resume here
1. Read AGENTS.md and any instructions covering the files you will change. Inspect the repository, existing tests and working tree. Preserve user edits. If the repository contains only planning files, begin at T01.
2. If the user assigned a specific task, limit work to that task and its necessary prerequisites. Otherwise implement all core tasks T01–T09, including T01a, T07a, T08a and T08b. Start with the first unchecked task whose dependencies are satisfied. Write and test the code in this run. A plan, mock screen or progress report alone does not complete a task.
3. Check existing behaviour before adding code. Reuse working implementations. For each task, add or update tests, implement the smallest complete workflow, run the checks and fix failures. Reopen a checked task if verification reveals a regression.
4. Change [ ] to [x] only after its acceptance checks pass. Immediately beneath that task record the command or manual steps, observed result and relevant files. Keep test output concise and omit secrets. Continue to the next ready task without waiting for approval between tasks.
5. If blocked, try a safe alternative, leave the box open and record the failed check, cause and next action under the task. Continue independent work. Ask the user only for a genuinely missing decision, access or data. On resumption, retry blocked checks and update stale notes.
6. Finish with completed IDs, changed files, setup and demo commands, checks actually run, failures and remaining work. Distinguish implemented code from verified behaviour.
Implementation boundaries
- Use one campus, one cooperative, multiple farmers and one pickup point. Use the strict TypeScript workspace and module boundaries in AGENTS.md, decimal KSh amounts and Africa/Nairobi display time. Follow existing repository conventions where compatible.
- Use fictional accounts and a local M-Pesa simulator. Keep real funds, live credentials and external deployment outside this assignment. Never reset existing user data.
- Apply the access, transaction and accounting rules in AGENTS.md. Enforce them on the server. Use the figures below as test fixtures only. Derive all displayed totals from stored transactions.
- Keep the vote threshold, pickup capacity and reservation expiry configurable. For the demo require eight approvals, include a slot with one place and use a 15-minute reservation timeout. Document assumptions in the README.
Core backlog
T01 — Runnable foundation
- [ ] Create the pnpm workspace with Next.js web, NestJS API, a worker entry point, shared React UI and generated API client packages. Add Docker Compose for MySQL/InnoDB, Prisma schema and migrations, sample environment settings, lockfile, README and root scripts listed below. Implement liveness and readiness endpoints, a versioned OpenAPI contract and a browser-to-API smoke test.
Verify — In a clean local environment, install the declared dependencies, migrate a disposable MySQL database and run the smoke test. Confirm the entry page loads using only local dependencies. Record the exact commands so another agent can repeat them.
T01a — Establish the visual system before building feature screens
- [ ] After T01, implement the shared SokoCampus header, basket mark, typography, palette, spacing and responsive layout specified in AGENTS.md. Build reusable React components for buttons, fields, status labels, alerts, price summaries, product tiles and tables. Render them in a development-only component preview or test fixture.
Verify — Render the preview at 390px and 1440px. Test default, hover, keyboard focus, pending, disabled, error and success states. Check a long product name, a missing image, KSh 1,250,000.00 and an empty list. Record the component paths and screenshot locations. Reuse these components in T02–T07.
T02 — Accounts, records and demo data
- [ ] After T01a, implement authentication, role and ownership checks, and the relationships needed for members, farmers, contributions, quotes, proposals, votes, purchases, batches, stock movements, orders, lines, payments, slots, handovers and expenses. Add migrations and a repeatable demo seed command. Limit any reset to explicitly identified demo data.
Verify — Seed twice without duplicating records. Test direct requests as a farmer, member, treasurer, shop worker, buyer and anonymous visitor. Reject cross-account reads and writes, including forged IDs and unauthorised exports. Provide a role-by-role demo login procedure using fictional accounts.
T03 — Contributions and purchase approval
- [ ] After T02, build My chama. Record contributions, allow farmers to manage their own quotes and compare delivered unit costs. Let members inspect projected profit and vote once per proposal. Authorise spending only after checking votes and available cash in the same database transaction.
Design My chama — Open proposals from a list showing supplier, requested amount and voting status. On desktop, put the supplier image, quantity, delivered unit cost and projected return on the left. Put available funds, requested amount, balance after purchase, vote progress and the decision on the right. At phone width show the amount and remaining balance first, then terms and voting controls. After voting, display the recorded decision and next step. Distinguish an individual vote from final approval.

Verify — Test duplicate and ineligible votes, insufficient funds, two simultaneous purchase requests and a repeated approval. A successful purchase debits cash once. It creates no sellable stock before receipt. Run cases A and B below.
T04 — Stock receipt and market listings
- [ ] After T03, record actual deliveries against purchase lines. Flag shortages, create batch-linked movements and publish received products with farm, image, unit, price, pickup point and availability. Build the student market view.
Design Campus market — Lead with the campus location and a featured weekly box. Pair an editorial produce photo with the seller, price, pickup location and “Choose pickup time”. Below it, provide search, availability filtering and a product grid using consistent 4:3 photos. Use three columns on wide screens, two where they fit and one on small phones. Stack the feature on mobile. Keep a sold-out listing informative and offer a way back to available products.

Verify — Order 40 boxes and receive 38 in a separate shortage test. Show 38 available and two outstanding. A replay of the same receipt adds zero units. Verify a later delivery of two closes the shortage. Run case C with a fully received batch.
T05 — Checkout, slots and simulated payment
- [ ] After T04, reserve units and slot capacity atomically. Implement simulated success, failure, expiry, cancellation, refund and receipt retrieval. Store unique event references. Add a documented way to release expired holds and test it with a controlled clock.
Design checkout — Keep quantity, line totals and pickup details visible while the buyer chooses a slot. Show remaining time on a hold. Mark full slots with text. Before payment show the final amount and simulation label. On success display a receipt with order reference, pickup instructions and “View my order”. If a slot expires, keep the basket and let the buyer select another time.

Verify — Race two independent requests for the final unit and then for the final slot. Exactly one succeeds in each test and the loser retains no partial hold. Replay a payment and a cancellation. Verify one receipt, one refund and one release. Reject late payment on expired holds. Paid, uncollected orders remain outside recognised sales.
T06 — Pickup and handover
- [ ] After T05, build the staff queue ordered by slot. Track paid, packing, ready and collected states. Record arrival and handover times. Require a valid single-use collection code and a paid, ready order. Keep codes out of logs and public displays.
Design pickup — Give staff a time-ordered queue with order search, a status filter and a clear next action per row. On mobile use labelled rows showing time, reference, quantity and state. After handover show confirmation and return to the same queue position. Never expose a valid collection code in shared screenshots.

Verify — Reject invalid codes, premature collection, repeated handover and cancellation after pickup. Confirm one successful handover converts reserved stock to collected stock exactly once. Verify the buyer sees the new status and staff can measure waiting time.
T07 — Financial reporting
- [ ] After T06, build Shop overview. Show cash, available and reserved units, prepaid orders, collected sales, cost of goods sold, gross profit, expenses and operating result. Add batch filters and CSV export using the same calculation code. Link each total back to its source records.
Design Shop overview — Put batch and date filters beside the heading. Lead with gross profit and its period. Group sales, cost and remaining stock in one aligned summary. Place upcoming pickups below, with a route to the full queue. Let staff drill into the calculation and export the filtered records. Show projected returns separately from realised results. Make zero activity distinct from a failed report request.

Verify — Run cases D and E. Compare the filtered page and CSV against independently calculated expected values. Verify unsold inventory and member contributions do not inflate profit. Repeat with different quantities and prices to detect hard-coded results.
T07a — Prove accounting integrity and recovery from retries
- [ ] After T07, verify all operations against the double-entry rules in AGENTS.md. Build a reconciliation command that compares independent source records to the journal, explains discrepancies by event ID and exits nonzero on imbalance. Test outbox replay, expiring worker leases and recovery after a crash.
Verify — Run A–E with a balance check after every step. Inject a failure between stock consumption and journal posting and verify full rollback. Replay the same request concurrently and confirm a single economic effect. Reuse the key with changed input and verify rejection. In disposable test data introduce a mismatch and verify the command identifies it without modifying the records.
T08 — Integrated acceptance and usability
- [ ] After T07a, automate the full A–E sequence below against a fresh fixture. Add regression tests for each failure path above. Use MySQL transaction tests with independent connections for races. Run the complete suite and check all three views on phone and desktop.
Verify — Navigate from proposal through purchase, listing, checkout, pickup and report using the correct roles. Check keyboard navigation, visible focus, validation messages, empty states and narrow layouts. Record tested viewport sizes and any unverified checks. Fix regressions before closing this task.
T08a — Review the rendered product and fix visual defects
- [ ] After T08, run a browser walkthrough with seeded records. Save a repeatable browser test and capture the views below at 390 × 844 and 1440 × 1024. Also check the layout at 360px, 768px and 200% browser zoom. Store review evidence under docs/ui-review/ or link to equivalent test artifacts.
View	Required evidence
Market	In-stock feature, photo fallback, no search results and a clear reset action
Checkout	Full slot, expired hold, failed payment recovery and successful simulated receipt
My chama	Six of eight approvals, recorded vote and fully approved proposal
Staff queue	Ready order, invalid code feedback and successful collection
Shop overview	A–E fixture totals, filtered details and empty period


Verify — Complete the buyer journey using only the keyboard. Check reading order, focus recovery, contrast, touch targets and status announcements. Confirm no clipped prices, hidden controls, unintended page scrolling or broken images. Compare the header, colours, spacing and labels across all five views. Record defects, fixes and repeat checks. Leave this task open if the browser review is incomplete.
T08b — Automate delivery and rehearse recovery
- [ ] After T08, create GitHub Actions checks for pull requests using isolated MySQL, the root verification scripts, dependency audit and container builds. Add structured logs, OpenTelemetry traces and health checks across the API and worker. Document migration compatibility, rollback, backup, restore and failed-job replay.
Verify — Run the pipeline locally where possible. On disposable infrastructure upgrade a prior schema, run the smoke test, restore a backup into a separate database and compare record counts and A–E balances. Stop the worker, enqueue an expiry, restart and verify one release. Exercise simultaneous checkouts with a reproducible load script. Record concurrency, duration, p95 latency, errors and inventory invariants. Distinguish local results from observed remote CI. Do not deploy or connect to live accounts.
T09 — Reproducible handoff
- [ ] After T08a and T08b, verify the README from a clean installation. Document setup, demo seeding, local startup, testing, safe demo reset and the role-switching walkthrough. Provide a data model diagram, workflow diagram, acceptance results and a short product walkthrough suitable for a stakeholder demo or BBIT defence explaining cash, inventory and profit.
Verify — Recreate the demo without undocumented manual database edits. Confirm the walkthrough reproduces A–E. Identify the simulated payment boundary and any remaining limitations. Include an evaluation worksheet for human-led trials.
Financial acceptance fixture (A–E)
Run these steps in order with no other transactions or delivery charges. Use separate fixtures for failure tests.
Case	Action	Expected outcome
A	Contribute KSh 15,000. Attempt purchase with six of eight required votes.	Block purchase. Cash remains KSh 15,000.
B	Reach eight approvals and buy 40 boxes at KSh 250 each.	Debit KSh 10,000 once. Cash is KSh 5,000. No stock is available yet.
C	Receive all 40 and list at KSh 350 each.	40 available. Projected gross profit is KSh 4,000. Recognised sales are zero.
D	Collect simulated payments and hand over 30 boxes.	Sales KSh 10,500. Cost of goods sold KSh 7,500. Gross profit KSh 3,000. Ten boxes remain worth KSh 2,500.
E	Pay a KSh 500 operating expense.	Operating profit KSh 2,500. Cash KSh 15,000. Cash plus inventory equals KSh 17,500.


Required verification commands
Implement these root scripts as part of the relevant tasks. These are deliverables, not claims about existing tooling. Document initial environment setup, Playwright browser installation and the separate disposable test database. Wait for MySQL readiness before applying migrations.
pnpm install --frozen-lockfile
docker compose up -d --wait mysql
pnpm db:migrate
pnpm db:seed:demo
pnpm lint
pnpm typecheck
pnpm contract:check
pnpm test:unit
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm finance:reconcile
Make pnpm dev start the local web, API and worker. Make the E2E script start and stop its own test services. Have CI apply migrations to a clean database and check migration drift. Run the seed and reconciliation commands only against dedicated demo data. Keep load tests and restore drills separate from normal development startup.

A missing dependency, unavailable browser or skipped concurrency test is an open verification gap. Report it accurately. Do not substitute SQLite results for MySQL concurrency checks.
Human evidence and optional work
Prepare interview questions for a buyer, treasurer and seller, plus a worksheet comparing walk-in paper records with scheduled app pickups. Capture sample size, median arrival-to-handover time, absolute stock discrepancy and report preparation time. Leave actual interviews, consent, trial results and supervisor approval to humans. Never fabricate evidence. Missing field data does not block software implementation.

Stop after verified core delivery unless the user requests an extension. Keep campus housing and jobs, a simulated loan register, demand forecasting against a previous-week baseline and a payment-provider sandbox as separate follow-up tasks.