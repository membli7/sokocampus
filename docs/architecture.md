# SokoCampus architecture

## Decision

Keep a JavaScript pnpm workspace with a Rust backend and one MySQL/InnoDB database. Deployable units are the Next.js web process, the Axum modular monolith and the worker. The current release covers Campus Market and Shop Overview. Preserve the cooperative schema and access restrictions for a future My chama release. No live payments or public deployment.

## Dependency direction

- The Next.js application in apps/web uses JavaScript, JSX, shared React components and the generated same-origin client. The checked-in OpenAPI document is the contract source. The API embeds it and the client generator derives allowed operations and a schema fingerprint.
- The Rust API starts in backend/src/bin/api.rs. The server modules handle identity, validate commands, enforce permissions and scope all reads and writes. The worker starts in backend/src/bin/worker.rs. Keep passwords, session tokens and collection codes out of telemetry.
- backend/src/domain.rs holds the framework-independent cost and quantity rules. Use integer cents in Rust and decimal strings at the API boundary. The server injects the SQLx pool, coordinates InnoDB transactions in server/shop.rs and passes the same connection to record and journal writers.
- Prisma manages reviewed SQL migrations, JavaScript demo commands and disposable test fixtures. The legacy calculations in packages/db support fixture comparisons. Neither running backend executable imports Node.js modules. Verify runtime changes against the Rust API and MySQL before updating the fixture expectations.

Organise each layer by business responsibility. Identity owns sessions and membership. Supply owns paid lines. Inventory owns batches, counts, allocation and movement. Orders coordinate holds, payment and collection. Finance alone posts balanced entries. Reporting reads scoped aggregates. Never trust browser totals, ownership or payment state.

## Transaction example

When confirming simulated payment, lock and validate the hold using database time. Commit the deposit, unique payment event, receipt, private code and outbox record in one transaction. A leased worker delivers notifications after commit. Never depend on an SSE connection or a cache to finalise a financial change. Record sales and cost together at collection. See [workflow storage](workflow-schema.md) for the lock order and [acceptance tests](../task.md) for expected balances.

## Phases and verification

| Phase | Deliverable | Evidence before closing |
| --- | --- | --- |
| 1 | Separate domain, application and infrastructure for current operations. Keep existing HTTP contracts. | Import rules, isolated domain and use-case tests, MySQL and API regressions, contract comparison |
| 2 | Centralise role, scope and ownership checks and strengthen session handling. | Anonymous, wrong-role, revoked, expired, cross-account and cross-cooperative denials |
| 3 | Complete receiving, refunds, pricing, market, counts and losses using the ledger. | T03–T04 fixtures A–C, replay and cost allocation tests, phone and desktop walkthroughs |
| 4 | Add transactional outbox, bounded retry, expiring leases and operator replay. | Crash, retry, expiry and exhausted-job tests |
| 5 | Complete holds, simulated payment, cancellation, refunds, queue and collection. | T05–T06 races, code reuse, slot boundaries, receipt privacy and browser journeys |
| 6 | Reconcile stock, advances, deposits, cash and profit with source records. | T07–T07a cases A–E, mismatch detection and CSV parity |
| 7 | Stream authorised change notifications over SSE. Refetch scoped state on reconnect. | Isolation, disconnect and missed-event recovery tests |
| 8 | Installable PWA with offline public assets only. Require connectivity for account and transaction operations. | Offline navigation, sign-out, cache inspection and update recovery |
| 9 | Add structured metrics, traces, backups and documented recovery. | Redaction tests and an isolated restore drill |
| 10 | Measure latency and contention under isolated load. Introduce Redis only for a measured repeat-read bottleneck. | Compare baseline and candidate using the same workload, check stale data and cache outage |

Run focused tests in each phase, record the observed result in task.md and commit each verified phase separately. Leave unfinished milestones open. Retain the root checks, migration safeguards, visual verification and academic evidence requirements.
