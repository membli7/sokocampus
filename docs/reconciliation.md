# Reconciliation and retry recovery

## Local operator check

Start the local database using the [setup guide](foundation.md). Run `pnpm compile` after Rust changes. Run `pnpm finance:reconcile` from the repository root. The command accepts no target arguments and uses the configured loopback demo database and the campus cooperative. It requires local operator access to the project configuration. It never seeds, repairs or posts. The integration suite runs the same checker against disposable fixtures using a debug build.

The JSON contains `balanced`, the number of expected `postings`, expected KSh balances as decimal strings and an `issues` array. A nonzero exit must stop any automated sign-off.

| Exit | Meaning | Operator action |
| --- | --- | --- |
| 0 | Sources, journal and stored balances agree | Compare the figures with the current walkthrough step. |
| 1 | Discrepancy | Preserve the output. Inspect the event, journal or movement ID in the authorised source view. Trace the affected batch or order. Correct through an authorised linked posting or escalate for review. Run the check again. |
| 2 | Database or query unavailable | Check MySQL, migrations and the local connection, then retry. |

Configuration and launch failures also return nonzero. Keep diagnostics local. They omit customer identities, private collection codes, member details, expense reasons and payment references.

## Independent checks

A read-only, repeatable-read InnoDB transaction reads [source documents](../backend/src/bin/sources.sql), the journal, the fund and [stock and order discrepancies](../backend/src/bin/discrepancies.sql) from one snapshot. The [Rust checker](../backend/src/reconcile.rs) matches each expected posting by journal ID exactly once and validates its source, amount, kind, accounts, reversal and actor where recorded. A journal row carries a single amount for both legs. The checker flags orphan postings even when the ledger balances internally.

Opening contributions fund cash. Paid terms create advances. Deliveries transfer allocated cost to inventory and supplier refunds return the undelivered share to cash. Checks include integer-cent remainders, batch quantities, reservations, releases, consumption, losses, payment events and handovers. Frozen order lines determine revenue. Consumed allocations determine cost. Uncollected deposits stay protected. Reversals offset expenses and preserve the original record.

The expense table stores each correction as another expense. The journal supplies the link to the original. The checker verifies the original amount, category and source. Refund records lack a separate actor field. The check cannot independently authenticate those actors or detect coordinated edits to every copy of an event.

EXPLAIN on disposable MySQL used cooperative keys and indexed batch, movement, payment, handover and expense links. The command reads the full cooperative history into memory. Large-history performance remains unmeasured.

## Acceptance sequence

Use the [walkthrough](../README.md#planned-demonstration) and compare these KSh results. The normal supply fixture commits opening funds and supplier payment together. The opening-only test uses a separate cooperative.

| Step | Cash | Advances | Inventory | Deposits | Profit |
| --- | ---: | ---: | ---: | ---: | ---: |
| A · Opening | 15,000 | 0 | 0 | 0 | 0 |
| B · Supplier payment | 5,000 | 10,000 | 0 | 0 | 0 |
| C · Receipt and listing | 5,000 | 0 | 10,000 | 0 | 0 |
| D · Prepayment | 15,500 | 0 | 10,000 | 10,500 | 0 |
| D · Handover | 15,500 | 0 | 2,500 | 0 | 3,000 |
| E · Expense | 15,000 | 0 | 2,500 | 0 | 2,500 |

Run `pnpm test:integration` to reproduce the isolated [opening and orphan checks](../tests/integration/ledger.test.js), [supplier refund](../tests/integration/receiving.test.js) and [checkout checks](../tests/integration/checkout.test.js). The latter change a movement and expense by one cent separately, verify that each ID is reported and that the checker leaves the discrepancy untouched, then restore the fixtures. Insufficient deposit and inventory balances force failures at each handover posting. Retry uses the original request key.

## Outbox recovery

The [worker test](../tests/integration/pickup.test.js) stops a debug worker after the slot handler inserts expiry work and before commit. The process exits with code 86 only for the selected job on the integration database. MySQL rolls back the insert. Another worker respects the live lease. The test advances the lease to the past, races two workers and verifies one release. It then exercises three failed attempts, repair and replay.

For an exhausted demo job, inspect the job ID and source, resolve the underlying issue and run `pnpm jobs demo replay <job-UUID>`. Only exhausted jobs can be requeued. Run `pnpm jobs demo once` if the polling worker is stopped. Verify completion, the original order and its single economic effect. Repeat reconciliation. Do not replay a pending or leased job or edit posted history.
