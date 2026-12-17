# Simulated M-Pesa checkout

Follow the [local setup](foundation.md) and [buyer walkthrough](../README.md#simulate-checkout-and-refunds). Use a fictional buyer, listed stock and a future pickup slot. No migration or provider credentials are needed. Run the [worker](pickup.md) to process expiry and pickup reminders.

## Buyer contract

All three endpoints require an active buyer and restrict records to that buyer and cooperative. Private responses must stay out of shared caches. POST requires a matching origin and CSRF token.

- `POST /api/v1/orders` accepts only `orderId`, a UUID request `key` and an `action` of `pay`, `fail` or `cancel`. The server uses the stored reservation total. Retry a lost response with the same key and inputs to recover the recorded order ID and state. A later refund does not change that response.
- `GET /api/v1/orders` gives current states and totals, newest first, 20 at a time. Pass the returned `next` as `cursor`. Collection codes never appear in the list.
- `GET /api/v1/receipt?orderId=UUID` returns the paid lines, pickup time, simulated reference and any refund. Only an active, uncollected receipt can return its private code. The UI initially hides it. The database stores authenticated ciphertext bound to the order ID and a keyed verification hash. Keep the original receipt key private.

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

Run `pnpm test:integration` on disposable MySQL. [Case D](../tests/integration/checkout.test.js) exercises retries, cross-account denial, rollback, competing expiry and payment, and the exact deadline. The debug API accepts a fixed test clock only for the integration database. [Case E](report.md) uses the treasurer API to verify expense review, protected deposits, replay and correction.

Run `pnpm build` then `pnpm test:e2e --workers=1`. The [buyer journey](../tests/browser/basket.spec.js) captures fictional records with the collection code hidden.

| Chrome viewport | Reservation | Paid | Cancelled |
| --- | --- | --- | --- |
| 360 px | [Checkout](checkout-360.png) | [Receipt](receipt-360.png) | [Refund](refunded-360.png) |
| 1440 px | [Checkout](checkout-1440.png) | [Receipt](receipt-1440.png) | [Refund](refunded-1440.png) |
