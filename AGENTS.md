# SokoCampus engineering standards

Follow the [architecture decisions](docs/architecture.md). Keep business rules independent of Axum and SQLx. Inject persistence adapters into application functions and check role and record scope before fetching data. Apply the release scope in task.md. Preserve My chama records while that view remains deferred.

Read [the delivery checklist](task.md) and any instructions closer to the files you edit. This file defines the rules that apply across milestones. Use the [README](README.md) for project scope, assumptions and the demonstration.

## Working in this repository

1. Identify the requested outcome and the relevant checklist item. For an open-ended implementation request, start with the earliest unblocked core item.
2. Inspect the current files, existing tests and local changes. Preserve unrelated work. If only planning documents exist, treat the application as unbuilt.
3. Choose a small change that can be demonstrated and tested. Follow the same transaction through every affected view. Update tests and documentation alongside the code.
4. Mark a task complete only when its acceptance criteria have been verified. Leave interviews, user trials and academic sign-off open until evidence exists.

## Product scope

Build one web application for one campus, one student cooperative, multiple farmers and one pickup point. The three views share the same records.

| View | Primary workflow |
| --- | --- |
| My chama | Record contributions, compare farmer quotes, vote on a purchase and track spending. |
| Campus market | Browse received stock, reserve a pickup slot, simulate payment and view a receipt. |
| Shop overview | Receive goods, manage the queue, confirm collection and reconcile stock and profit. |

Prioritise this workflow. Housing, jobs, loans, demand forecasting and provider integration are optional extensions unless the user requests them. Use fictional identities and simulated M-Pesa transactions in the demo. Never initiate real payments or request live credentials.

## Implementation conventions

- Use JavaScript and JSX in the pnpm workspace and Rust for the API and worker. Pin the Node.js runtime and package manager, commit the lockfile and validate environment configuration on startup.
- Build apps/web with Next.js App Router, React, Tailwind CSS and accessible Radix primitives. Keep interactive client components small. Use a generated OpenAPI client. The frontend must never connect directly to MySQL or issue financial postings.
- Build the API in backend/src/server with Axum, versioned REST endpoints under /api/v1, validated DTOs and a published OpenAPI schema. Return stable error codes, field errors and a request ID. Use cursor pagination for long histories. Keep domain rules in shared Rust modules used by the API and worker.
- Use MySQL with InnoDB, SQLx at runtime and Prisma for migrations and local fixtures. Keep reviewed SQL migrations in source control. Use parameterised SQL for locking queries when necessary. Model money as DECIMAL(18,2), transmit decimal strings and keep arithmetic out of JavaScript floating point. Index ownership, lookup and queue queries. Inspect representative query plans using EXPLAIN.
- Use same-origin routing and server-managed sessions with protected cookies. Prefer established authentication libraries. Enforce role and record checks inside the API. Apply rate limits to sign-in and collection attempts. Keep private responses out of shared caches.
- Store instants in UTC, return ISO 8601 timestamps with an explicit offset and use Africa/Nairobi for display and local date boundaries. Display money as KSh. Use stable IDs to trace purchases, batches, orders, payments and stock movements.
- Include migrations with schema changes. Preserve existing records. Keep secrets in environment variables and use placeholders in examples. Restrict demo reset commands to explicitly selected disposable data.
- Use one navigation system across all views. Provide labelled controls, visible keyboard focus, text status indicators and useful empty, error and success states. Check phone and desktop layouts.

## Product design

Use the same SokoCampus wordmark, navigation and colour system across the public market and cooperative workspace. Use produce photography in the market, side-by-side decisions in My chama and aligned financial totals in Shop overview. The written specification is sufficient to start without reference mockups.

### Identity and reusable styles

Define named CSS custom properties in one shared stylesheet. Use shared React components in packages/ui for the header, page heading, buttons, field errors, status labels, money values, order rows and empty states. Keep page-specific CSS limited to composition.

| Element | Default design | Use |
| --- | --- | --- |
| Brand | Forest #104B38 with white text | Basket mark, selected navigation and primary buttons |
| Surfaces | Canvas #F8F8F3, white panels, pale sage #E7F1E9 | Separate areas with spacing first. Reserve panels for decisions or grouped data. |
| Text | Ink #182821, secondary #53635A | Labels and descriptions remain readable on light backgrounds. |
| Accent | Burnt orange #A43C12, pale peach #FFF0E5 | Highlight a deadline or attention item. Pair colour with words and an icon. |
| Type | Source Sans 3 or system sans, Georgia for market feature titles only | 16px body, 14px supporting text, 32px workspace titles, 40–52px feature titles on desktop. Use tabular figures for amounts. |
| Spacing | 4, 8, 12, 16, 24, 32, 48, 64px | 16px phone gutters, 32px desktop gutters, 1200px maximum content width. |
| Controls | 44px minimum touch target, 10px corners, 20px outline icons | Use one icon family, visible labels and a contrasting focus ring. |

Use a single basket wordmark in every view. If original artwork is unavailable, create a simple original SVG mark. Use licensed or project-owned photos with consistent crops, descriptive alt text and recorded provenance. Use a deliberate branded fallback for unavailable photos. Do not embed a full mockup as a screen, depend on remote placeholder images or mix unrelated illustration styles.

### Layout and interaction

- Use a persistent header with the wordmark, role-appropriate destinations and account menu. Highlight the current destination. Preserve navigation order and vocabulary across pages. Collapse it into a labelled menu on narrow screens.
- Show one obvious primary action for the current decision. Keep secondary actions quieter. Put amount, quantity, destination and consequences beside any financial confirmation. Keep destructive actions visually distinct.
- Keep shopping pages image-led. Keep operations pages compact and scannable with aligned numeric columns, plain-language statuses and direct links to the records behind totals. Avoid decorative charts, repeated gradients, oversized welcome banners and a separate card for every number.
- Use short, specific copy. Prefer “Choose pickup time”, “Approve KSh 10,000 purchase” and “Confirm collection”. Tell users how to recover from an error. Preserve valid form inputs. Label simulated payments before submission and on receipts.
- Design keyboard, pointer and touch behaviour together. Use semantic controls, visible focus and text alternatives. Return focus on dialog close, announce asynchronous results and respect reduced motion. Target a contrast ratio of at least 4.5:1 for body text and 3:1 for large text and essential control boundaries.
- Keep the primary workflow usable at 360px and 200% zoom. Let content wrap. Convert wide rows into labelled lists where practical. Keep any essential horizontal scrolling inside the table region. Sticky actions must never obscure fields, errors or focused controls.

### Evidence for visual changes

Inspect rendered screens using the actual application and seeded data. Compare hierarchy, alignment, typography, image crops and control states across roles. Capture reproducible screenshots using fictional data and hide private codes. Fix defects and recheck. Report any viewport or interaction you could not inspect. A passing backend suite alone cannot establish visual quality.

## Access and ownership

Resolve active roles and cooperative membership on the server for every request and job. Deny unlisted actions. A person with multiple roles must independently qualify for each action. Scope reads, writes, direct URLs and exports before fetching records. Derive prices, totals, actor and payment state on the server. Validate authorised financial inputs against their source documents.

| Role | Can see | Can do |
| --- | --- | --- |
| Visitor | Published market listings and pickup information | Search and filter. Sign in to order. |
| Buyer | Own basket, orders, receipts and private collection code | Reserve, simulate payment and cancel own uncollected orders. |
| Farmer | Own quotes and resulting supply orders | Create, revise and withdraw own quotes. |
| Member | Own contributions, cooperative totals, proposed terms and vote counts | Cast one vote on an eligible proposal. |
| Treasurer | Cooperative finances, contributions, quotes, purchases and exception records | Record contributions and expenses, propose and pay for approved purchases, set selling prices, record supplier refunds, approve stock losses and export financial reports. |
| Shop staff | Supply lines, batches, operational queue and cooperative shop reports | Receive deliveries, manage slots, record counts and damage, pack orders, record arrival, confirm collection, process missed pickups and export shop reports. |

Limit shop reports and exports to operational and financial figures with safe source references. Exclude member contribution details, buyer identities and codes. Authorise each drill-down separately. Show a restricted summary when a source record is private. Never log collection codes, passwords, session tokens or raw payment data.

Use a documented local management command for fictional account creation, role assignment, membership suspension and demo password recovery. Require an authorised local operator, an explicit demo database and an audit trail. Revoke affected sessions after a role change or reset. Signed-in users can change their own password after confirming the current one. Keep membership administration outside checkout and voting.

## Business rules

These are the project's local demonstration policies. Record changes to them in the corresponding acceptance tests.

### Proposals and spending

1. Compare quotes for the same product, grade and unit. Delivered unit cost includes delivery. The treasurer selects a quote and publishes the quantity, complete cost, proposed selling price, projected gross profit, voting deadline, eligible member IDs and approval threshold. Reject an unreachable threshold. Keep the eligibility list private. New members can vote on the next proposal.
2. Move a draft to **open** on publication. Only active members on the captured list may vote. Votes are final, either yes or no. Close as **approved** on reaching the threshold or **rejected** when the remaining votes cannot reach it. Expire open and approved but unpaid proposals at the deadline. Check time on every vote and purchase.
3. Keep published terms immutable. A quote revision or withdrawal before payment invalidates the old proposal, including any approval. Removing or suspending an eligible voter before payment invalidates the proposal and requires a new vote. Preserve the old record and votes. Never carry votes over. A paid purchase retains the agreed terms.
4. In one transaction lock the proposal, validate current terms, eligibility, approvals and deadline, then check funds and post the purchase once. Mark it **purchased**. Approval alone neither reserves money nor creates stock. Serialise all cash changes on the same cooperative balance record, including different purchases and expenses.
5. **Spendable cash = cash balance − outstanding customer deposits.** The demo pays suppliers immediately and has no other reserved commitments. Protect deposits until handover or refund. Show any negative result as a discrepancy and block discretionary spending. Apply the same spendable cash check to purchases and expenses. Require positive amounts, an actor, a source reference and a reason for expenses. Retain operating profit in the cooperative. Dividends are outside scope.

### Receiving and stock

- Record accepted and rejected quantities separately against purchase lines. Only accepted units create stock. Never exceed the unreceived, unrefunded quantity. Identify each receipt uniquely. Keep rejected and missing units outstanding until replacement or a recorded simulated supplier refund. A refund closes only the corresponding outstanding quantity and advance.
- Allocate total purchase cost including delivery in integer cents across ordered units. Give the first units in receipt order one extra cent until the remainder is exhausted. Allocate refunded undelivered units from the end. Preserve the allocation through reservations, releases, handovers and write-offs.
- The treasurer sets a positive selling price before listing. Pick the oldest available batch first, breaking ties by batch ID. Store each allocation and its cost. Freeze sale prices and quantities when reserving. Future price changes apply only to new holds.
- Record physical counts by batch. Compare against on-hand units including reserved units. Record discrepancies with the actor, timestamp and reason. Block new reservations and handovers from affected batches pending review. Recount or correct a source record through a linked adjustment. Never recognise unexplained surplus as free inventory.
- For confirmed shortages or spoilage, release affected holds and refund affected paid orders before writing off the affected units. Require staff evidence and treasurer approval. Remove the lost units once at allocated cost and post the loss. Resume sales only when the count reconciles.

### Checkout and collection

| Starting state | Event and conditions | Result |
| --- | --- | --- |
| Basket | Buyer selects a future slot and available stock | Create a timed hold on both resources or neither. |
| Held | Simulated success before expiry | Mark paid, post the deposit and issue one receipt and private code. |
| Held | Failure, cancellation or expiry | Close as failed, cancelled or expired. Release both resources once. Preserve basket contents for a new attempt. |
| Paid | Staff start preparation | Packing |
| Packing | Staff finish preparation | Ready |
| Ready | Staff verify arrival, payment and a valid single-use code | Collected. Consume allocations, complete slot usage and post both handover entries atomically. |
| Paid, packing or ready | Buyer cancels or staff resolve a missed pickup or confirmed stock loss | Cancel and refund once in the same transaction. Release allocations and slot, invalidate the code and retain the refund record. |

- Slot capacity counts orders. Keep completed bookings against capacity. Reject capacity reductions below committed bookings and changes to booked times. A hold ends at the earlier of its timeout or slot start. Only the buyer who placed the hold may voluntarily cancel it. Check the database clock during confirmation even when the expiry worker is offline.
- Record arrival separately from preparation and handover. After slot end, flag uncollected paid orders for staff review. Keep their deposits and reservations until staff complete a valid pickup or explicitly cancel and refund a missed order. Never resell reserved stock automatically.
- Lock or conditionally update all affected rows in one transaction. A late payment cannot revive a closed booking. Replaying the same request returns its recorded outcome. A new request cannot cause another refund or handover. Reject cancellation after collection. A release never adds physical units to on-hand stock.

## Architecture and data ownership

Keep the Rust API a modular monolith. Run the web, API and background worker as separate processes from one versioned workspace. Keep a single database transaction for changes that must succeed together. Introduce another service only when measured operational needs justify the added failure modes.

| Domain | Owns | Contract |
| --- | --- | --- |
| Identity | Memberships, roles, cooperative scope | Resolve permissions on each request and job. |
| Procurement | Quotes, votes, purchase approvals | Emit one authorised purchase per proposal. |
| Inventory | Receipts, batches, holds and movements | Expose atomic reserve, release and consume operations. |
| Orders and pickup | Order lifecycle, slots and handovers | Coordinate stock, payment and ledger operations. |
| Payments | Simulator, event history and refunds | Deduplicate external references and validate transitions. |
| Finance | Journal entries, balances and reports | Accept balanced postings and expose reconciled read models. |

- Keep the first implementation scoped to one cooperative. Use explicit membership relationships and enforce ownership in queries. Use a second fictional cooperative in isolation tests. Do not build a full multi-tenant control panel.
- Keep sensitive decisions in server-side commands shared by API routes, jobs and management commands. Document inputs, permission requirements, state transitions and failure responses for each mutation.
- Use database constraints for uniqueness, positive quantities and valid references. Document a consistent lock order across checkout, expiry, refunds and handovers. Lock the relevant rows or use conditional updates and check the affected count. Keep remote calls outside database transactions.
- For retryable writes, persist a scoped idempotency key, request fingerprint and outcome with the business change. Replays return the original result. Reject reuse with different inputs. Different request keys must still respect business uniqueness.
- Use a transactional MySQL outbox for expiry and notifications. A polling worker claims work under a time-limited lease. Record pending work in the same transaction as its source event. Make handlers safe to retry after a crash. Bound retries, surface exhausted work and provide a documented replay path. Never use an in-memory cache as the authority for money or availability.

## Financial controls

Use immutable double-entry journal entries in KSh with two decimal places. Require balanced debit and credit totals before posting. Give each posting a unique source event and retain the relationship between a reversal and its original entry. Use one posting service for all writers. Treat the following as the project's accounting model for the simulated cash-purchase flow.

| Event | Debit | Credit |
| --- | --- | --- |
| Member funds deposited as capital | Cash | Member capital |
| Supplier paid before delivery | Supplier advances | Cash |
| Goods received at allocated cost | Inventory | Supplier advances |
| Order prepaid | Cash | Customer deposits |
| Prepaid order refunded before pickup | Customer deposits | Cash |
| Handover, at selling price | Customer deposits | Sales revenue |
| Same handover, at batch cost | Cost of goods sold | Inventory |
| Operating expense paid | Operating expense | Cash |
| Supplier refunds an outstanding advance | Cash | Supplier advances |
| Approved shortage or spoilage | Inventory loss expense | Inventory |

Commit both handover postings, stock consumption and order completion together. Retain undelivered costs as an outstanding advance. Document rounding and allocate any remainder deterministically. Reconcile cash, supplier advances, customer deposits and inventory against independent event or movement records. Flag differences with source IDs. Never silently alter a balance to make the report agree.

Use a unique posting identity per source event and entry type so both handover entries can coexist. Record the actor, timestamp, source, amount or quantity and any reversal link. Corrections require a reason and an authorised compensating entry. Never overwrite posted history.

Recognise sales and cost of goods sold at collection. Report customer deposits separately. Exclude capital contributions from revenue and unsold inventory from cost of goods sold. Deduct expenses and stock losses once when computing operating profit. Reconcile the dashboard and CSV with identical filters and calculations. See [cases A–E](task.md#financial-acceptance-fixture) for the shared regression test.

## Operations and delivery

- Keep local, CI and staging configuration separate. Protect state-changing requests with CSRF tokens and origin checks for cookie sessions. Disable debug mode in staging, require secure session settings and keep credentials and raw payment details out of source, logs and test evidence.
- Emit structured logs with request or job IDs, operation, outcome and duration. Track latency, failures, queue age and reconciliation mismatches. Use low-cardinality metric labels. Provide separate liveness and dependency readiness checks without exposing internal diagnostics publicly.
- Pin application dependencies and record the supported Node.js and MySQL versions. Keep CI on the same MySQL major version as the target environment. Run formatting, lint, migration checks, tests and a dependency audit on changes. Document any unresolved finding.
- Prefer additive schema changes, resumable backfills and delayed removal. Test upgrades on disposable data. Document application rollback and a safe forward repair for irreversible migrations. Never assume reversing a migration restores deleted data.
- Use isolated infrastructure for load, fault and restore drills. Keep all actual deployments, public endpoints, real payments and changes to live data outside this assignment.

## Verification

Follow the root command contract in task.md. Run focused tests during development, then the complete pipeline before handoff. Use Cargo for Rust domain tests, Jest for JavaScript tests, Supertest against the listening Rust API, real MySQL with disposable fixtures for integration tests and Playwright for browser journeys. Check generated client drift against the OpenAPI schema.

For schema changes, also apply migrations to a fresh disposable database. Use MySQL/InnoDB transaction tests with independent connections for competing requests. Verify that only one buyer can claim the last slot or unit. Cover duplicate votes, insufficient funds, failed and replayed payments, cancellations, reused pickup codes and cross-account access.

## Handoff

- Report what changed, which checks ran, their results and any remaining blockers. If a command cannot run, give the reason and distinguish unverified behaviour from a passing test.
- Document new setup steps, migrations and how to reproduce the affected workflow with fictional data. For UI changes, describe the path through the screens.
- Separate simulated outcomes from observed trial results. Never invent interviews, citations, measurements or improvements. For evaluation work, record sample size, method and limitations.
