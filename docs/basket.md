# Buyer reservations

Follow the [demo walkthrough](../README.md#reserve-a-basket). The existing workflow schema supports reservations. There is no new migration. If reverting the web or API, keep a compatible expiry worker running until outstanding holds settle. Preserve order, movement and outbox history.

## Contract

An active campus BUYER session is required for `/api/v1/basket`. The API resolves the buyer from the session. GET returns the buyer's lines, decimal string prices, line totals, total and a review fingerprint. Before reservation it includes live availability and future pickup windows. Supply the returned slot page's `next` UUID as `cursor`. During a hold the response uses the frozen quantities and unit prices and includes the pickup window, order reference, expiry and remaining milliseconds.

POST requires the same origin, CSRF header and a fresh UUID `key`. Reuse that key and identical fields after an uncertain result. A replay returns the saved result. GET shows current state even if the original hold has since expired.

| Action | Other inputs | Effect |
| --- | --- | --- |
| set | listingId, quantity | Set a whole quantity against available stock. Zero removes the buyer's line even if the listing has closed. |
| reserve | slotId, startsAt, endsAt, review | Check the reviewed window and basket, then reserve all lines and one pickup place. Return orderId and total. |
| expire | orderId | Recheck database time for the caller's active hold. Release a due hold using the worker's transaction logic. With no active hold this is a harmless retry. |

Unknown fields including totals and owner IDs return 400. Missing sessions or buyer privileges return 401 or 403. A 409 means the caller should check current state. For BASKET_CHANGED review the new prices and quantities. For OUT_OF_STOCK adjust or remove the line. For SLOT_UNAVAILABLE choose another time. ACTIVE_HOLD protects an existing reservation. Reusing a key with different fields produces IDEMPOTENCY_CONFLICT.

## Transaction and expiry

The buyer account lock serialises basket changes and limits the buyer to one active hold. A reservation checks for a held order, conditionally claims the reviewed future slot and locks listings in ID order. It verifies the review fingerprint against server data, locks candidate batches in ID order and allocates by receipt time with batch ID as the tie-breaker. Blocked batches are excluded. Each allocation carries the cost and extra cents left after prior consumption, losses and other reservations. Reservation increases reserved quantity while on-hand stays unchanged.

The HELD order, lines, reservations, movements, slot commitment, idempotent result and expiry job commit together. Failure rolls everything back. No journal entry is made. The database sets expiry to the earlier of 15 minutes or pickup start. The timer is advisory. The [worker](pickup.md) and buyer expiry command lock the same order. The basket persists through expiry. See [checkout](checkout.md) for payment, cancellation and refund rules.

## Query plans

On the small disposable integration database, EXPLAIN used the cooperative/listing index for ordered basket IDs and the primary key prefix for both active-order and reserved-allocation lookups. These plans cover a tiny fixture. Recheck buyer and batch selectivity under the isolated load drill before drawing performance conclusions.

## Reproduction

Use the [local toolchain](foundation.md) and disposable integration and E2E databases. Run `pnpm test:integration`, `pnpm build` and `pnpm test:e2e --workers=1` with the installed Chrome channel. The integration fixture uses two signed-in buyers, one available unit with two places, then three units with one place. It changes fixture deadlines to exercise expiry without altering the system clock. The browser test changes a fictional listing price between review and reservation, checks that three boxes reduce availability from 40 to 37, then advances the order to expiry and checks that availability returns to 40. These are synthetic checks.
