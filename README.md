# SokoCampus

SokoCampus is a proposed BBIT project for one student cooperative, several farmers and one campus pickup point. It follows a purchase from a member vote to the last box collected and shows where the cooperative’s money went.

**Project status** - Local sign-in, the connection check and the internal ledger are implemented. The [shared database schema](docs/workflow-schema.md) connects My chama, Campus market and Shop overview. Purchasing, checkout and collection are still planned user workflows. Docker startup still needs verification. See the [local setup and verification guide](docs/foundation.md) and [delivery checklist](task.md#t01--runnable-foundation). The [engineering standards](AGENTS.md) define permissions, accounting and interface requirements.

## What the project will demonstrate

The project asks whether a cooperative can use one set of records to make purchasing decisions, organise pickups and explain its profit. Any improvement over paper records needs evidence from a trial.

| View | Main decision | Evidence |
| --- | --- | --- |
| My chama | Can we afford the farmer’s offer, and have enough members approved it? | Contributions, delivered costs, votes and payment reference |
| Campus market | What can I buy and when can I collect it? | Available units, pickup slots and a simulated M-Pesa receipt |
| Shop overview | What arrived, what was collected and what did we earn? | Batch movements, queue, expenses and a reconciled report |

## Planned demonstration

1. **Treasurer and farmers** — Record KSh 15,000 in member capital, compare offers and propose buying 40 boxes at KSh 250 each, including delivery.
2. **Members** — Show that six approvals cannot authorise spending. Reach eight approvals, then have the treasurer pay KSh 10,000. The payment creates a supplier advance. The market stays empty until delivery.
3. **Shop staff and treasurer** — Accept 40 boxes and list them at KSh 350 each. Selling all 40 would generate KSh 4,000 in gross profit.
4. **Buyer** — Reserve 30 boxes, choose a pickup time and simulate payment. The cooperative holds KSh 10,500 for the buyer until collection. Sales are still zero.
5. **Shop staff** — Prepare the order, record arrival and verify the private collection code. Handover recognises KSh 10,500 in sales and KSh 7,500 in cost of goods sold.
6. **Treasurer** — Record a KSh 500 operating expense. Compare the report and CSV with the [expected balances](task.md#financial-acceptance-fixture).

The expected closing position is **KSh 15,000 cash and KSh 2,500 in stock**. Cash is back at its starting level because the cooperative still owns ten boxes. The KSh 2,500 operating profit is retained in the cooperative.

## Demo assumptions

- Use fictional accounts and simulated transactions only. No provider connection, live credentials or real funds are required.
- Eight approvals, a 15-minute unpaid hold and a slot with one place are configurable demo settings. One place accommodates one order. Display all pickup times in Africa/Nairobi.
- Published purchase terms are fixed. Changed terms require a new vote. Approval alone does not commit cash. Protect customer deposits when spending.
- Allocate the oldest available stock first. Keep paid orders reserved after a missed pickup until staff resolve them. Record damage, shortages and refunds against the original records.
- Manage fictional memberships and account recovery locally. Additional campuses, dividend distribution, housing, jobs, loans, forecasting and payment providers are outside the core demonstration.

## Implementation and evaluation

The workspace uses strict TypeScript, pnpm, Next.js, NestJS, a background worker and MySQL/InnoDB through Prisma. The first screen checks the connection from the browser to the database. The purchasing and pickup workflows above are planned milestones.

The [handoff checklist](task.md#t09--reproducible-handoff-and-bbit-evidence) covers the report, diagrams, test evidence and trial worksheet. Compare pickup waiting time, stock discrepancies and report preparation time with the paper process. Record sample sizes, methods and limitations. The figures above are test expectations. No trial results are claimed.
