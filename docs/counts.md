# Batch counts and loss approval

Use the [local setup](foundation.md) with the disposable demo and test databases. Run `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:test` and `pnpm db:check` before restarting the API and web app. The [walkthrough](../README.md#reconcile-a-batch) uses one fictional delivery. Keep the product's original receiving unit for physical counts even if its public label changes.

## Review and correction

Staff count all physical units including reserved and damaged units. Spoiled units are a subset of that count. An unexplained difference or any spoilage pauses the batch. Other batches remain available. Staff must explain a discrepancy and each recount. A recount closes the prior observation and records a new one against the same batch. A matching recount with no damage clears the pause without changing stock. A surplus requires investigation and cannot create inventory or be approved as a loss.

The treasurer reviews the latest unresolved count. Lost units equal expected minus observed plus spoiled. The server starts with the allocated receipt cost and subtracts the quantity and value of prior collections and losses. It uses the remaining extra-cent units first. A cost mismatch stops approval. Each approval links the evidence, staff member, treasurer, loss, movement and journal. Inventory and operating profit fall by the allocated cost. Cash stays unchanged.

Any reserved quantity or active allocation blocks loss approval. Reservations and handovers check for a pause. Use the [pickup queue](handover.md) to resolve affected reservations and refunds before approval. The paid-order fixture checks that handover fails while the batch is paused and that only the approved loss reduces physical stock.

## API and concurrency

Both endpoints use the current session's cooperative. Only shop staff and treasurers can read batches.

- `GET /api/v1/shop/counts` returns 20 batches per page with paused batches first, then receipt time and ID descending. Pass the returned `next` as `cursor`. Refresh from page one after a review changes the order. MySQL EXPLAIN on the local browser fixture used a reverse lookup on `Batch_cooperativeId_blocked_createdAt_id_idx` with a 21-row limit.
- `POST /api/v1/shop/counts` requires a same-origin request, X-CSRF, batchId, version and a UUID key. Staff submit action `count` with expected, observed, spoiled and optional reason of up to 500 characters. Treasurers submit action `approve` with countId. The API rejects additional fields including client-supplied costs.
- Invalid input returns 400, unauthenticated requests 401, denied actions 403 and inaccessible batches 404. Conflicts return 409. Refresh and review on COUNT_CHANGED. Resolve SURPLUS by recount, RESERVED by resolving orders and COST_MISMATCH by checking source records.

The transaction locks the account, rechecks membership, locks the cooperative fund for approval and then locks the scoped batch. It checks the version and current evidence under lock. Reuse the same actor, action, key and payload to recover a successful result after a lost response. Different input under that key returns IDEMPOTENCY_CONFLICT. A new key cannot approve a closed count.

## Verification and recovery

Run `pnpm test:unit`, `pnpm test:integration`, `pnpm build` and `pnpm test:e2e --workers=1` with PLAYWRIGHT_CHANNEL set to chrome. The receiving journey captures staff-count.png and approve-loss.png on both screen sizes. The integration fixture checks the journal impact independently of the future reporting screen.

Migration 202612170002_stock_review adds a batch version and a spoiled quantity defaulting to zero. On application rollback retain both columns, all paused flags and audit history. Keep count writes disabled until the compatible API is back. Repair schema issues with a reviewed forward migration and correct posted amounts through authorised compensating entries.
