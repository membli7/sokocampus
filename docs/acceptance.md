# T08 integrated acceptance

Run from the repository root after [local setup](foundation.md). Use the local MySQL 8.4 instance, Node.js and pnpm versions pinned by the workspace and a Playwright browser. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome. The normal E2E suite and this journey share ports 3200 and 3201, so run them sequentially.

```sh
pnpm build
pnpm test:integration
pnpm test:e2e --workers=1
pnpm test:acceptance
```

For one layout use `pnpm test:acceptance phone` or `pnpm test:acceptance desktop`. [The runner](../scripts/acceptance.js) uses the local MySQL administrator setting from the ignored environment file to create a random database per viewport and grant the existing local app account access. It rejects caller-provided database names. Each run deploys all migrations, compares the schema and starts the production web build with the Rust debug API and worker. The application and tests connect as the app account. The runner revokes the temporary grant and removes only the database it created in a finally block. If the process is forcibly terminated, check the run log for the generated database name before any operator cleanup. No demo reset is required.

## What runs together

[The browser journey](../tests/acceptance/financial.spec.js) starts with an empty journal and independent staff, treasurer and buyer sessions. Every amount is in KSh. The opening and supplier entries use the existing atomic paid supply fixture. Case A is observed inside that transaction. Cases B through E use the read-only [reconciliation command](reconciliation.md) against the same fresh records.

| Step | Evidence |
| --- | --- |
| A | Opening debit to cash and credit to member capital for 15,000. Other balances start at zero. |
| B | Supplier advance 10,000 and cash 5,000. |
| C | Staff receive 40 boxes and schedule a pickup. A zero price produces a validation message. The treasurer lists at 350. Inventory is 10,000, projected profit is 4,000 and realised sales are zero. |
| D | The buyer starts with an empty basket, reserves 30 boxes and prepays 10,500. Spendable cash remains 5,000. An expense of 5,000.01 fails without posting. Staff pack, mark ready, record arrival and confirm the buyer's code. The buyer sees the code become inactive. Revenue is 10,500 against 7,500 cost. |
| E | The treasurer reviews and confirms 500. Seven postings reconcile. Dashboard and CSV show 15,000 cash, ten remaining boxes worth 2,500 and 2,500 retained profit. |

The test advances the fictional slot into the pickup window in its disposable database. It uses a simulated payment and never saves the collection code in the report capture. It checks keyboard expansion, Tab order, a visible focus outline, focus after collection, validation recovery and horizontal overflow across the two active modules. The report summary is saved as `case-e.png` inside the run's ignored `.local/acceptance-*` directory.

## Verified 18 December 2026

Both [360 × 800](case-e-360.png) and [1440 × 1024](case-e-1440.png) Chrome journeys passed. Each used a fresh schema with seven migrations and no drift. The captures show the closing summary. Both exports agreed with the source balances. After the runs, MySQL reported zero temporary acceptance databases and zero remaining acceptance grants.

## Separate failure and race fixtures

Keep the following failures outside the financial baseline so they cannot mask an incorrect opening or closing position.

- [Identity and navigation](../tests/browser/navigation.spec.js) and [delivery permissions](../tests/integration/shop.test.js) cover cooperative boundaries, role grants and direct API denial.
- [Receiving](../tests/integration/receiving.test.js) covers partial and excess deliveries, competing replacement and supplier refund, duplicate references, stock discrepancies, loss approval and rollback.
- [Reservations](../tests/integration/basket.test.js) race independent authenticated requests for the last unit and slot. Check for a single winner, no partial booking, preserved basket, frozen prices and expiry.
- [Checkout and queue](../tests/integration/checkout.test.js) cover payment failure and retry, late payment, private receipt access, invalid and reused codes, handover rollback, cancellation racing collection, missed pickups, damage, expense replay, reversal and mismatch detection.
- [Worker recovery](../tests/integration/pickup.test.js) covers a stopped worker, lease expiry, concurrent reclaim, exhaustion and operator replay. [Report recovery](../tests/browser/report.spec.js) distinguishes an unavailable report from zero activity.

These are local simulations. Native browser zoom, screen reader behaviour, physical devices and human trials are outside this run.
