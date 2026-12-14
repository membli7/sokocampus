# Shared SokoCampus database

Migration `202612140004_workflows` adds 26 tables alongside the existing nine. It adds a composite unique key to Journal so foreign keys can check cooperative ownership. There is no seed, data replacement or payment provider. These are storage contracts. The business commands and browser screens in T03–T07a remain separate work.

## Follow one transaction

| View | Records and ownership |
| --- | --- |
| Legacy supply records (schema only) | Contribution links a member, recorder and Journal entry. Product identifies a name, grade and unit. FarmerQuote versions store the farmer, quantity limit, price and delivery charge. Proposal selects one version and stores the quantity, full cost, planned price and deadline. EligibleVoter captures the private roster and Vote is unique per roster row. Purchase is unique per proposal. PurchaseLine carries the quantity and cost still being fulfilled. |
| Shop overview | Delivery records accepted and rejected units against a supply line. SupplierRefund records an advance returned. Batch tracks physical and reserved quantities. StockMovement records receipts, reservations, releases, consumption and losses. StockCount and StockLoss retain evidence and approval references. Expense links a reason and category to the ledger. |
| Campus market | Listing stores a product's current price. BasketItem belongs to a buyer. CustomerOrder reserves a PickupSlot. OrderLine freezes quantity and price. Allocation links that line to a Batch and its cost. PaymentEvent tracks simulated success, failure or refund. Receipt references a successful event on that same order. Handover links the order and staff member to distinct sales and cost postings. |

Trace collected stock through Handover → CustomerOrder → OrderLine → Allocation → Batch → Delivery → PurchaseLine → Purchase → Proposal → FarmerQuote. Follow the payment and ledger references separately. Never return the voter roster, private code fields or member transactions in shop reports.

## Transaction boundaries

Check active membership, role, record ownership and database time before each command. Composite foreign keys enforce cooperative scope. Application code must still check product equivalence, approval validity, lifecycle transitions, actor permissions, source amounts and totals across rows. Use the existing posting service for money. A successful schema test does not establish those behaviours.

For commands touching the same resources, lock the cooperative Fund first when money changes, then proposal or order, slot, batches by ID, and affected allocations. Determine FIFO by creation time and batch ID. Revalidate quantities under lock. Keep both handover postings, code invalidation, consumption and completion in one transaction. Record CommandResult for retries and OutboxJob for due work within the same transaction. Store only safe outcomes. Code encryption, collection verification and job processing remain application responsibilities.

## Upgrade and verify

With the local MySQL instance running and the workspace configured, run `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:test`, `pnpm db:check` and `pnpm test:integration`. Restart the API and worker before using newly generated models. The integration test in `tests/integration/workflows.test.ts` uses isolated fictional records. It writes directly through Prisma and the ledger service and does not contact a payment provider.

For a fresh check, provision a separate blank disposable MySQL 8.4 database and run Prisma migrate deploy against that database with all four migrations. Compare the resulting schema with `prisma/schema.prisma`. Never reset a populated database for this check. Roll back application code by retaining the additive tables and index. If DDL stops partway, inspect migration history and actual constraints, complete missing operations on a disposable copy first and resolve migration history only after verification. Preserve all transaction records.

MySQL EXPLAIN on the small integration fixture selected these indexes without a filesort. Recheck on representative volumes before drawing performance conclusions.

- Buyer history uses `CustomerOrder_cooperativeId_buyerId_createdAt_id_idx`.
- The queue filtered by slot and status uses `CustomerOrder_cooperativeId_slotId_state_createdAt_idx`.
- Unblocked batches ordered by receipt time and ID use `Batch_cooperativeId_blocked_createdAt_id_idx`.

## Incoming deliveries

The local command `pnpm demo soko_demo supply` checks the selected database and resolves an active treasurer. The fixture locks the cooperative before checking for the existing line. It posts opening capital and the advance through the shared ledger and writes source records and the operator audit in one READ COMMITTED transaction. A replay returns the existing line even after later receipts. An unrelated non-empty ledger blocks initial setup. No new migration is needed.

`GET /api/v1/shop/incoming` reads the active session. Missing or revoked access returns 401 and a signed-in non-shop role returns 403. The query uses the server's cooperative ID and only paid purchase lines. Outstanding units equal ordered minus received minus refunded. Closed lines are omitted. The response exposes supplier, product, unit, grade, source reference, line ID and quantities. It excludes costs, votes and member records. No HTTP write operation is available for these lines.
