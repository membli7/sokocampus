# Pickup queue and handover

Use the [demo setup](foundation.md), the existing seven migrations and the same private receipt key as checkout. Start the app with `pnpm dev`. Use separate private browser sessions for the fictional buyer and staff. Follow the [walkthrough](../README.md#collect-an-order). All payments and refunds are simulated.

## Staff actions

The API checks active campus staff membership on every request. A treasurer needs a separate staff grant. The queue excludes names, contact details, payment references and collection codes.

`GET /api/v1/shop/queue` returns 20 rows at a time in pickup start and order ID order. Pass the returned `next` as `cursor`. Use `search` for the first 4–36 characters of an order reference and `status` for ACTIVE, PAID, PACKING, READY, MISSED, BLOCKED or COLLECTED. Active orders include unpaid holds only when their stock is blocked. Past-window orders stay reserved. Before staff interact, the visible queue checks for changes every five seconds. After an action, edited rows stay at their current position and continue checking active orders individually. Refresh the queue to apply the filters again and see new arrivals. The visible buyer history checks active orders every five seconds. A changed status reloads an open receipt so the old code disappears after collection or refund.

`POST /api/v1/shop/queue` requires a session, matching origin, CSRF token, UUID request key, orderId and action. Collect requires the private code. Damage and release require the matching stock count reference. A successful response includes the order ID and resulting state.

| Action | Required conditions | Effect |
| --- | --- | --- |
| pack | Paid | Start packing |
| ready | Packing | Mark ready |
| arrive | Paid, packing or ready, first arrival | Save staff ID and database time independently of preparation |
| collect | Ready, arrived, slot started, valid ten-digit code in `code`, verified payment and available reserved stock | Complete handover once and invalidate the code |
| missed | Slot ended with no recorded arrival, paid and uncollected | Cancel and refund the order |
| left | Slot ended with an arrival recorded and goods still uncollected | Confirm the buyer left without collecting and refund once |
| damage | Paid order with a reserved batch affected by an open shortage or spoilage count identified by `countId` | Cancel and refund the order |
| release | Unpaid hold affected by the same kind of count, identified by `countId` | Release the hold without a payment or refund |

Filter by **Past pickup time** for overdue orders. Use **Resolve missed pickup** if nobody arrived. If arrival was recorded, verify the buyer is no longer waiting before selecting **Buyer left without collecting**. The server rejects a stale no-show decision after an arrival. A buyer arriving late may still collect until a refund commits. Waiting time runs from arrival to completion, or to the current database time for an open order. The completed booking still counts against slot capacity.

For damage, record the [physical count](counts.md) first. In **Pickup queue**, filter by **Stock on hold**. Match the count reference to the evidence in **Stock counts**, review the affected orders and choose **Resolve stock loss** for each. Confirmation releases the whole order and its booking. If payment beats release, the unpaid action fails. Refresh and review the refund amount. Blocked stock cannot be packed, marked ready or handed over. A disputed batch stays paused. The treasurer reviews the loss separately in **Stock counts** after all holds are resolved. Recount instead if the discrepancy was a counting mistake.

## Atomicity and recovery

The API locks the staff account, fund, order and slot. Collection checks the payment against the deposit journal and frozen line total, verifies the order-bound code and checks the reserved quantity for each line. It updates batches in ID order, consumes allocations at their original costs and records stock movements. It debits deposits and credits sales at the selling price, then debits cost of goods sold and credits inventory at allocated cost. The handover links both entries. All changes, the code invalidation and the command result commit together. Buyer cancellation and staff collection serialize on the same fund and order.

Retry a lost response with identical input and the same key. The stored response contains no code. A changed retry or stale order returns 409. Check the order again before handing over goods. An invalid code or blocked stock also returns 409. The local API limits verification to five attempts per order and 60 per staff account per minute per process. On 429 wait a minute. Invalid input returns 400, missing access 401 or 403, an unknown order 404 and a database failure 503. Never put the code into a search, URL, log or screenshot.

## Verification

Run `pnpm test:integration`, `pnpm build` and `pnpm test:e2e --workers=1` with Chrome configured as in [setup](foundation.md). MySQL EXPLAIN on the populated E2E queue used the cooperative and state index for orders, the slot primary key and indexed line, allocation and count lookups. Ordering by slot and reference used a temporary table and filesort. This small fixture does not establish performance under load.

The [integration fixture](../tests/integration/checkout.test.js) uses disposable MySQL and a fixed clock. The first scenario verifies case D without competing transactions. Separate scenarios check refunds, contention, disputed stock and pagination across 22 paid orders in two windows. The 37-second arrival interval is synthetic. The [browser scenario](../tests/browser/basket.spec.js) moves a disposable slot start into the past to exercise collection without waiting. It checks invalid code recovery, automatic buyer updates, a missed pickup refund, a damaged stock refund and the treasurer approving one spoiled box. It keeps codes hidden in the captures.

| Chrome viewport | Paid | Ready with arrival | Handover |
| --- | --- | --- | --- |
| 360 px | [Queue](queue-360.png) | [Ready](ready-360.png) | [Collected](collected-360.png) |
| 1440 px | [Queue](queue-1440.png) | [Ready](ready-1440.png) | [Collected](collected-1440.png) |

| Chrome viewport | Buyer receipt | No-show review | Stock loss review |
| --- | --- | --- | --- |
| 360 px | [Receipt](buyer-collected-360.png) | [Missed](missed-360.png) | [Damage](damage-360.png) |
| 1440 px | [Receipt](buyer-collected-1440.png) | [Missed](missed-1440.png) | [Damage](damage-1440.png) |
