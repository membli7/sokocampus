# Simulated M-Pesa checkout

Follow the [local setup](foundation.md) and [buyer walkthrough](../README.md#simulate-checkout-and-refunds). Use a fictional buyer, listed stock and a future pickup slot. No migration or provider credentials are needed. Run the [worker](pickup.md) to process expiry and pickup reminders.

## Buyer contract

All three endpoints require an active buyer and restrict records to that buyer and cooperative. Private responses must stay out of shared caches. POST requires a matching origin and CSRF token.

- `POST /api/v1/orders` accepts only `orderId`, a UUID request `key` and an `action` of `pay`, `fail` or `cancel`. The server uses the stored reservation total. Retry a lost response with the same key and inputs to recover the recorded order ID and state. A later refund does not change that response.
- `GET /api/v1/orders` gives current states and totals, newest first, 20 at a time. Pass the returned `next` as `cursor`. Collection codes never appear in the list.
- `GET /api/v1/receipt?orderId=UUID` returns the paid lines, pickup time, simulated reference and any refund. The summary always returns a null code. Only the signed-in owner can request a fresh display with `&reveal=1`. The database stores authenticated ciphertext bound to the order ID and a keyed verification hash. Keep the original receipt key private.

Invalid inputs return 400, authentication and permission failures 401 or 403, and inaccessible records 404. A 409 indicates a closed order, expired hold, conflicting retry or required review. Refresh the order before deciding what to do next. Retry transient 503 failures with the same key.

## Transaction and deadline

The API locks the buyer account, cooperative fund and scoped order before deciding the outcome. The database clock controls expiry even with the worker stopped. At or after expiry an unpaid hold closes as EXPIRED and releases both resources. If the worker already closed it, a new payment returns HOLD_EXPIRED.

| Action | Result |
| --- | --- |
| Pay a valid hold | Record one payment, debit cash, credit customer deposits, issue one receipt, clear the basket and enqueue a pickup reminder. Keep the booking and stock reserved. |
| Fail payment or cancel a hold | Release the booking and allocations once. Keep the basket for another reservation. |
| Cancel a paid, packing or ready order | Record a simulated refund, reverse the deposit with a linked journal entry, invalidate the code and release both resources in one transaction. |

Release never increases physical stock. Collected orders reject cancellation. The reminder appears on refreshing My orders during the pickup window after the worker processes it. No message leaves the application. See [staff verification and handover](handover.md).

## Reproduce the checks

Run `pnpm test:integration` on disposable MySQL. [Case D](../tests/integration/checkout.test.js) exercises retries, cross-account denial, rollback, competing expiry and payment, and the exact deadline. The debug API accepts a fixed test clock only for the integration database. The expense check uses the fixture posting adapter until the expense workflow is available.

Run `pnpm build` then `pnpm test:e2e --workers=1`. The [buyer journey](../tests/browser/basket.spec.js) captures fictional records with the collection code hidden.

| Chrome viewport | Reservation | Paid | Cancelled |
| --- | --- | --- | --- |
| 360 px | [Checkout](checkout-360.png) | [Receipt](receipt-360.png) | [Refund](refunded-360.png) |
| 1440 px | [Checkout](checkout-1440.png) | [Receipt](receipt-1440.png) | [Refund](refunded-1440.png) |

## Private collection code display · 27 December 2026

In **My orders → View receipt**, choose **Show collection code** only when handing over at the shop. Use **Hide collection code** to clear it immediately or **Cancel code request** while waiting. The display clears after 30 seconds, on tab visibility changes and on page exit. Each display requires a new authenticated read. The timer controls screen visibility only. Previously seen codes remain valid until collection or invalidation.

A blocked reserved batch pauses pickup. Both order history and the receipt include `pickupPaused`. The history suppresses the open-window reminder during a pause. The receipt includes `codeAvailable` and withholds the code during a pause, after refund or collection, and on all summary reads. Internal stock evidence stays in the staff workflow. The buyer can refresh orders after a recount or refund. There is no live push. Staff still recheck stock, payment, arrival and code at handover.

No migration or key change is needed. Upgrade the API and web client together. Old clients cannot show a code against the updated API. Rolling back the API restores automatic delivery of codes and breaks the new reveal request. Never include a code in a URL, log, trace or screenshot.

The local production web build, contract comparison, 33 JavaScript unit checks and 30 browser cases with simulated responses passed. The [privacy scenarios](../tests/browser/receipt-privacy.spec.js) use a simulated clock and lifecycle events at 360 and 1440 pixels. The [checkout fixture](../tests/integration/checkout.test.js) tests real MySQL ownership, stock disputes and invalidation. The browser checkout journey rechecks a receipt left open during staff handover. Check the branch workflow for these results. Before release, verify app switching and screen locking on installed phones, inspect order history query plans at scale and test assistive technology on a private device.

## Stock disputes during an unpaid hold · 27 December 2026

1. In a disposable demo, reserve produce in **Campus market**. Leave checkout open. In a separate staff account, record a shortage on a reserved batch in **Stock counts**.
2. On the original page, try **Simulate payment**. A fresh payment must return 409 `STOCK_BLOCKED`. The basket displays **Payment paused**, the unchanged deadline, **Check stock again** and **Cancel hold**. Refreshing the page should also show the pause. No payment, receipt, journal entry or pickup reminder is created.
3. Correct a mistaken count with a documented recount. Choose **Check stock again**. If time remains, the buyer can explicitly pay again at the frozen price. Checking never submits payment. Cancellation or expiry releases the slot and stock and preserves the basket. For actual damage use the [staff workflow](handover.md).

The optional hold in GET /api/v1/basket includes `pickupPaused`. Internal count evidence stays with staff. For a new pay command, the server locks the slot after the scoped order. It verifies reserved quantities against the order lines and locks batches in ID order before checking the database clock. Any disputed batch pauses the whole order. Inconsistent counters or missing allocations return 409 `REVIEW_REQUIRED`. A pause leaves the transaction uncommitted. A prior successful command still replays its original result.

No migration is needed. Use the updated API before enabling the new checkout. An old web client can only show a generic conflict. Reverting the API removes the payment guard, so suspend simulated checkout during such a rollback.

Local verification passed the production web build, generated contract check, 33 JavaScript unit tests and 34 browser cases with simulated responses. Inspected the paused basket at 360 and 1440 pixels and repeated both new scenarios at 200% CSS zoom on a 720-pixel viewport. The JavaScript lockfile audit reported no advisories. See the branch workflow for Rust, disposable MySQL and browser checkout results. Before release, measure lock waits for large multi-batch baskets under concurrent counting and test held orders after app suspension on physical phones.
