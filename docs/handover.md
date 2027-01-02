# Pickup queue and handover

Use the [demo setup](foundation.md), the existing seven migrations and the same private receipt key as checkout. Start the app with `pnpm dev`. Use separate private browser sessions for the fictional buyer and staff. Follow the [walkthrough](../README.md#collect-an-order). All payments and refunds are simulated.

## Staff actions

The API checks active campus staff membership on every request. A treasurer needs a separate staff grant. The queue excludes names, contact details, payment references and collection codes.

`GET /api/v1/shop/queue` returns up to 20 rows at a time. Pass the returned `next` as `cursor` with the same filters. Use `search` for the first 4–36 characters of an order reference. ACTIVE, PAID, PACKING, READY, MISSED, BLOCKED and COLLECTED use pickup start and order ID order. WAITING uses arrival time and order ID. Active orders include unpaid holds only when their stock is blocked. Past-window orders stay reserved. Refresh to see elapsed time, new orders or changes made by another user.

### Waiting buyers

1. As fictional staff, open **Shop overview → Pickup queue**. Find a paid order and choose **Record arrival**. Do this only when the buyer checks in.
2. Clear the order reference, select **Waiting buyers** under **Order status** and apply the filters. Paid, packing and ready orders with an arrival appear together, longest wait first. The displayed time range is the pickup window. Early arrivals still wait for their slot to start. A stock dispute still blocks handover.
3. Complete collection with the buyer present. The confirmation stays in place until refresh. **Refresh queue** updates this page. Reapply the filters to restart at the longest wait. A collected or cancelled order can still anchor the next page without appearing in the results.

This view uses the existing staff scope, arrival timestamps and order actions. No migration or new permissions are required. Roll out the API before the client. For rollback revert the client first, then the API. The regular active queue remains available throughout.

The checkout integration test uses a disposable 22-order read fixture with two buyers and tied arrivals across the page boundary. It closes the cursor order between requests. The separate checkout browser journey filters by arrival before simulated handover. Run `pnpm test:e2e waiting.spec.js basket.spec.js --workers=1` after the build to exercise keyboard paging, access loss and collection. Measure the arrival sort with a peak-sized queue and MySQL EXPLAIN before release.

### Changing an order

`POST /api/v1/shop/queue` requires a session, matching origin, CSRF token, UUID request key, orderId and action. Only collect and damage take an extra field. A successful response includes the order ID and resulting state.

| Action | Required conditions | Effect |
| --- | --- | --- |
| pack | Paid | Start packing |
| ready | Packing | Mark ready |
| arrive | Paid, packing or ready, first arrival | Save staff ID and database time independently of preparation |
| collect | Ready, arrived, slot started, valid ten-digit code in `code`, verified payment and available reserved stock | Complete handover once and invalidate the code |
| missed | Slot ended with no recorded arrival, paid and uncollected | Cancel and refund the order |
| damage | Open count identified by `countId` with evidence of shortage or spoilage on a reserved batch | Cancel the affected order and refund it if paid |

A recorded arrival prevents a no-show refund. A buyer arriving late may still collect. Waiting time runs from arrival to completion, or to the current database time for an open order. The completed booking still counts against slot capacity.

For damage, record the [physical count](counts.md) first. In **Pickup queue**, filter by **Stock on hold**. Review the affected orders and choose **Resolve stock loss** for each. Confirmation releases the whole order and its booking. A disputed batch stays paused. The treasurer reviews the loss separately in **Stock counts** after all holds are resolved. Recount instead if the discrepancy was a counting mistake.

### Collection codes on shared devices

Once staff record arrival for a ready order and the slot opens, check the order reference with the buyer. In **Pickup queue**, enter the ten digits in that order’s **Collection code** field. Tab to **Confirm collection** and press Enter, or tap the button. Wait for the server confirmation before handing over the goods.

**Clear code** or Escape in the field erases the entry. The field also clears after one minute without edits, when focus moves outside the form, when the window loses focus or when the page is hidden. The form checks the deadline again at submission in case the browser delayed the timer. A cleared entry leaves the order unchanged. Ask the buyer to reopen the receipt if necessary. Submission clears the field before the response arrives. If the result is uncertain, check the queue before retrying.

This change affects staff input only. It does not revoke the buyer’s code, cancel a request already sent or change the server’s handover rules. No migration is needed. Reverting the web change restores the former field behavior. Run the collection-privacy and basket browser specs against disposable fixtures. Only capture empty fields. Check focus, tab switching and password manager behavior on real shared devices before release.

## Atomicity and recovery

The API locks the staff account, fund, order and slot. Collection checks the payment against the deposit journal and frozen line total, verifies the order-bound code and checks the reserved quantity for each line. It updates batches in ID order, consumes allocations at their original costs and records stock movements. It debits deposits and credits sales at the selling price, then debits cost of goods sold and credits inventory at allocated cost. The handover links both entries. All changes, the code invalidation and the command result commit together. Buyer cancellation and staff collection serialize on the same fund and order.

Retry a lost response with identical input and the same key. The stored response contains no code. A changed retry or stale order returns 409. Check the order again before handing over goods. An invalid code or blocked stock also returns 409. The local API limits verification to five attempts per order and 60 per staff account per minute per process. On 429 wait a minute. Invalid input returns 400, missing access 401 or 403, an unknown order 404 and a database failure 503. Never put the code into a search, URL, log or screenshot.

## Verification

Run `pnpm test:integration`, `pnpm build` and `pnpm test:e2e --workers=1` with Chrome configured as in [setup](foundation.md). MySQL EXPLAIN on the populated E2E queue used the cooperative and state index for orders, the slot primary key and indexed line, allocation and count lookups. Ordering by slot and reference used a temporary table and filesort. This small fixture does not establish performance under load.

The [integration fixture](../tests/integration/checkout.test.js) uses disposable MySQL and a fixed clock. The first scenario verifies case D without competing transactions. A separate scenario checks refunds, contention and disputed stock. The 37-second arrival interval is synthetic. The [browser scenario](../tests/browser/basket.spec.js) moves a disposable slot start into the past to exercise collection without waiting. It keeps codes hidden in the captures.

| Chrome viewport | Paid | Ready with arrival | Handover |
| --- | --- | --- | --- |
| 360 px | [Queue](queue-360.png) | [Ready](ready-360.png) | [Collected](collected-360.png) |
| 1440 px | [Queue](queue-1440.png) | [Ready](ready-1440.png) | [Collected](collected-1440.png) |
