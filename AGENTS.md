SokoCampus | Engineering standards for coding agents
These instructions apply throughout the repository. Read task.md for the delivery milestones and acceptance criteria. Read any more specific guidance in the directories you edit.
Start each task
1. Identify the requested outcome and the relevant checklist item. For an open-ended implementation request, start with the earliest unblocked core item.
2. Inspect the current files, existing tests and local changes. Preserve unrelated work. If only planning documents exist, treat the application as unbuilt.
3. Choose a small change that can be demonstrated and tested. Follow the same transaction through every affected view. Update tests and documentation alongside the code.
4. Mark a task complete only when its acceptance criteria have been verified. Leave interviews, user trials and academic sign-off open until evidence exists.
Product scope
Build one web application for one campus, one student cooperative, multiple farmers and one pickup point. The three views share the same records.
View	Primary workflow
My chama	Record contributions, compare farmer quotes, vote on a purchase and track spending.
Campus market	Browse received stock, reserve a pickup slot, simulate payment and view a receipt.
Shop overview	Receive goods, manage the queue, confirm collection and reconcile stock and profit.


Prioritise this workflow. Housing, jobs, loans, demand forecasting and provider integration are optional extensions unless the user requests them. Use fictional identities and simulated M-Pesa transactions in the demo. Never initiate real payments or request live credentials.
Implementation conventions
- Use a pnpm workspace and strict TypeScript throughout. Pin the Node.js runtime and package manager, commit the lockfile and validate environment configuration on startup.
- Build apps/web with Next.js App Router, React, Tailwind CSS and accessible Radix primitives. Keep interactive client components small. Use a generated OpenAPI client. The frontend must never connect directly to MySQL or issue financial postings.
- Build apps/api with NestJS, versioned REST endpoints under /api/v1, validated DTOs and a published OpenAPI schema. Return stable error codes, field errors and a request ID. Use cursor pagination for long histories. Keep domain rules in shared services used by the API and apps/worker.
- Use MySQL with InnoDB and Prisma. Keep reviewed SQL migrations in source control. Use parameterised SQL for locking queries when necessary. Model money as DECIMAL(18,2), transmit decimal strings and keep arithmetic out of JavaScript floating point. Index ownership, lookup and queue queries. Inspect representative query plans using EXPLAIN.
- Use same-origin routing and server-managed sessions with protected cookies. Prefer established authentication libraries. Enforce role and record checks inside the API. Apply rate limits to sign-in and collection attempts. Keep private responses out of shared caches.
- Use decimal amounts and display Kenyan shillings as KSh. Store timezone-aware timestamps and display pickup times in Africa/Nairobi. Use stable IDs to trace purchases, batches, orders, payments and stock movements.
- Include migrations with schema changes. Preserve existing records. Keep secrets in environment variables and use placeholders in examples. Restrict demo reset commands to explicitly selected disposable data.
- Use one navigation system across all views. Provide labelled controls, visible keyboard focus, text status indicators and useful empty, error and success states. Check phone and desktop layouts.
Product design standards
SokoCampus should look like one Kenyan cooperative with a public shop and a connected workspace. Use the market concept's woven basket and produce photography, the shop overview's clear financial hierarchy and the proposal's side-by-side decision layout. The original concepts explore different brands. Apply the following shared design to all three.
Identity and reusable styles
Define named CSS custom properties in one shared stylesheet. Use shared React components in packages/ui for the header, page heading, buttons, field errors, status labels, money values, order rows and empty states. Keep page-specific CSS limited to composition.
Element	Default design	Use
Brand	Forest #104B38 with white text	Basket mark, selected navigation and primary buttons
Surfaces	Canvas #F8F8F3, white panels, pale sage #E7F1E9	Separate areas with spacing first. Reserve panels for decisions or grouped data.
Text	Ink #182821, secondary #53635A	Labels and descriptions remain readable on light backgrounds.
Accent	Burnt orange #A43C12, pale peach #FFF0E5	Highlight a deadline or attention item. Pair colour with words and an icon.
Type	Source Sans 3 or system sans, Georgia for market feature titles only	16px body, 14px supporting text, 32px workspace titles, 40–52px feature titles on desktop. Use tabular figures for amounts.
Spacing	4, 8, 12, 16, 24, 32, 48, 64px	16px phone gutters, 32px desktop gutters, 1200px maximum content width.
Controls	44px minimum touch target, 10px corners, 20px outline icons	Use one icon family, visible labels and a contrasting focus ring.


Use a single basket wordmark in every view. If original artwork is unavailable, create a simple original SVG mark. Use licensed or project-owned photos with consistent crops, descriptive alt text and recorded provenance. Use a deliberate branded fallback for unavailable photos. Do not embed a full mockup as a screen, depend on remote placeholder images or mix unrelated illustration styles.
Layout and interaction rules
- Use a persistent header with the wordmark, role-appropriate destinations and account menu. Highlight the current destination. Preserve navigation order and vocabulary across pages. Collapse it into a labelled menu on narrow screens.
- Show one obvious primary action for the current decision. Keep secondary actions quieter. Put amount, quantity, destination and consequences beside any financial confirmation. Keep destructive actions visually distinct.
- Keep shopping pages image-led. Keep operations pages compact and scannable with aligned numeric columns, plain-language statuses and direct links to the records behind totals. Avoid decorative charts, repeated gradients, oversized welcome banners and a separate card for every number.
- Use short, specific copy. Prefer “Choose pickup time”, “Approve KSh 10,000 purchase” and “Confirm collection”. Tell users how to recover from an error. Preserve valid form inputs. Label simulated payments before submission and on receipts.
- Design keyboard, pointer and touch behaviour together. Use semantic controls, visible focus and text alternatives. Return focus on dialog close, announce asynchronous results and respect reduced motion. Target a contrast ratio of at least 4.5:1 for body text and 3:1 for large text and essential control boundaries.
- Keep the primary workflow usable at 360px and 200% zoom. Let content wrap. Convert wide rows into labelled lists where practical. Keep any essential horizontal scrolling inside the table region. Sticky actions must never obscure fields, errors or focused controls.
Evidence for visual changes
Inspect rendered screens using the actual application and seeded data. Compare hierarchy, alignment, typography, image crops and control states across roles. Capture reproducible screenshots using fictional data and hide private codes. Fix defects and recheck. Report any viewport or interaction you could not inspect. A passing backend suite alone cannot establish visual quality.
Enforce access on the server
Scope queries to the signed-in user's role and ownership before reading or changing a record. Check direct URL requests, form submissions and CSV exports. Never trust a client-supplied role, price, amount or payment status.
- Farmers manage their own quotes. Members can vote once per proposal within their chama.
- Treasurers record contributions and authorised purchases. Shop staff receive stock and confirm handovers.
- Buyers see only their own orders and receipts. Keep collection codes and personal details out of public queues and logs.
- Record the actor, timestamp, source record and amount or quantity for financial and stock changes. Correct posted entries with traceable adjustments.
Protect the business rules
1. Purchasing. Compare quotes using the same units and include delivery costs. Check the configured approval threshold and available funds again when spending. Charge each approved purchase once. Record actual quantities on receipt and flag shortages.
2. Reservations. Reserve stock and slot capacity together in a database transaction. Lock or conditionally update the affected rows and enforce uniqueness in the database. If either resource is unavailable, roll back both changes.
3. Payment. Use a unique transaction reference. Repeated confirmations must return the existing outcome. Release unpaid reservations once on failure or expiry. A late confirmation must never revive an expired booking.
4. Cancellation. Before collection, refund a paid cancellation once and release its stock and slot. Reject repeat refunds and cancellation after handover.
5. Collection. Verify a paid, ready order and its single-use code in one transaction. Record arrival and handover separately. Convert reserved units to collected units once. Never deduct the same units twice.
6. Reporting. Recognise sales and cost of goods sold at handover. Show prepaid orders awaiting pickup separately. Keep contributions out of revenue and unsold inventory out of cost of goods sold. Reconcile the dashboard and CSV using the same filters and calculations.
Architecture and data ownership
Keep the NestJS API a modular monolith. Run the web, API and background worker as separate processes from one versioned workspace. Keep a single database transaction for changes that must succeed together. Introduce another service only when measured operational needs justify the added failure modes.
Domain	Owns	Contract
Identity	Memberships, roles, cooperative scope	Resolve permissions on each request and job.
Procurement	Quotes, votes, purchase approvals	Emit one authorised purchase per proposal.
Inventory	Receipts, batches, holds and movements	Expose atomic reserve, release and consume operations.
Orders and pickup	Order lifecycle, slots and handovers	Coordinate stock, payment and ledger operations.
Payments	Simulator, event history and refunds	Deduplicate external references and validate transitions.
Finance	Journal entries, balances and reports	Accept balanced postings and expose reconciled read models.


- Keep the first deployment scoped to one cooperative. Use explicit membership relationships and enforce ownership in queries. Use a second fictional cooperative in isolation tests. Do not build a full multi-tenant control panel.
- Keep sensitive decisions in server-side commands shared by API routes, jobs and management commands. Document inputs, permission requirements, state transitions and failure responses for each mutation.
- Use database constraints for uniqueness, positive quantities and valid references. Document a consistent lock order across checkout, expiry, refunds and handovers. Lock the relevant rows or use conditional updates and check the affected count. Keep remote calls outside database transactions.
- For retryable writes, persist a scoped idempotency key, request fingerprint and outcome with the business change. Replays return the original result. Reject reuse with different inputs. Different request keys must still respect business uniqueness.
- Use a transactional MySQL outbox for expiry and notifications. A polling worker claims work under a time-limited lease. Record pending work in the same transaction as its source event. Make handlers safe to retry after a crash. Bound retries, surface exhausted work and provide a documented replay path. Never use an in-memory cache as the authority for money or availability.
Financial controls
Use immutable double-entry journal entries in KSh with two decimal places. Require balanced debit and credit totals before posting. Give each posting a unique source event and retain the relationship between a reversal and its original entry. Use one posting service for all writers. Treat the following as the project's accounting model for the simulated cash-purchase flow.
Event	Debit	Credit
Member funds deposited as capital	Cash	Member capital
Supplier paid before delivery	Supplier advances	Cash
Goods received at allocated cost	Inventory	Supplier advances
Order prepaid	Cash	Customer deposits
Prepaid order refunded before pickup	Customer deposits	Cash
Handover, at selling price	Customer deposits	Sales revenue
Same handover, at batch cost	Cost of goods sold	Inventory
Operating expense paid	Operating expense	Cash


Commit both handover postings, stock consumption and order completion together. Retain undelivered costs as an outstanding advance. Document rounding and allocate any remainder deterministically. Reconcile cash, supplier advances, customer deposits and inventory against independent event or movement records. Flag differences with source IDs. Never silently alter a balance to make the report agree.
Operations and delivery
- Keep local, CI and staging configuration separate. Protect state-changing requests with CSRF tokens and origin checks for cookie sessions. Disable debug mode in staging, require secure session settings and keep credentials and raw payment details out of source, logs and test evidence.
- Emit structured logs with request or job IDs, operation, outcome and duration. Track latency, failures, queue age and reconciliation mismatches. Use low-cardinality metric labels. Provide separate liveness and dependency readiness checks without exposing internal diagnostics publicly.
- Pin application dependencies and record the supported Node.js and MySQL versions. Keep CI on the same MySQL major version as the target environment. Run formatting, lint, migration checks, tests and a dependency audit on changes. Document any unresolved finding.
- Prefer additive schema changes, resumable backfills and delayed removal. Test upgrades on disposable data. Document application rollback and a safe forward repair for irreversible migrations. Never assume reversing a migration restores deleted data.
- Use isolated infrastructure for load, fault and restore drills. Keep all actual deployments, public endpoints, real payments and changes to live data outside this assignment.
Verify changes
Follow the root command contract in task.md. Run focused tests during development, then the complete pipeline before handoff. Use Jest for domain tests, Supertest against the NestJS API, real MySQL with disposable fixtures for integration tests and Playwright for browser journeys. Check generated client drift against the OpenAPI schema.

For schema changes, also apply migrations to a fresh disposable database. Use MySQL/InnoDB transaction tests with independent connections for competing requests. Verify that only one buyer can claim the last slot or unit. Cover duplicate votes, insufficient funds, failed and replayed payments, cancellations, reused pickup codes and cross-account access.
Financial regression case
Use the A–E fixture in task.md as test data. Keep all values configurable in the application.
Event	Expected result
Start with KSh 15,000 and six of eight required approvals	Spending is blocked.
Obtain all eight approvals, buy and receive 40 boxes at KSh 250	Cash is KSh 5,000. Stock is 40 boxes.
Sell and hand over 30 boxes at KSh 350	Revenue is KSh 10,500. Cost of goods sold is KSh 7,500. Gross profit is KSh 3,000.
Pay KSh 500 in operating expenses	Operating profit is KSh 2,500. Cash is KSh 15,000. The ten remaining boxes are worth KSh 2,500 at cost.


The final reconciliation assumes no other transactions. Cash plus inventory equals opening contributions plus operating profit, or KSh 17,500 on each side.
Hand off the work
- Report what changed, which checks ran, their results and any remaining blockers. If a command cannot run, give the reason and distinguish unverified behaviour from a passing test.
- Document new setup steps, migrations and how to reproduce the affected workflow with fictional data. For UI changes, describe the path through the screens.
- Separate simulated outcomes from observed trial results. Never invent interviews, citations, measurements or improvements. For evaluation work, record sample size, method and limitations.