# SokoCampus | BBIT project task list

**Goal** — Help a student savings group (chama) buy produce from local farmers, sell it on campus and reconcile stock, cash and profit after each pickup.

**Research question** — How do scheduled pickups and a shared sales register affect waiting time and stock discrepancies compared with a walk-in queue and a paper register?

**Scope** — One campus, one cooperative, multiple suppliers and one pickup point. Use fictional accounts and simulated M-Pesa payments. The three designs represent connected views of the same records. The proposed eight-week schedule is adjustable.

## Week 1 — Define the business process

- [ ] Interview a student buyer, a group treasurer and a seller with their consent. Record anonymised pain points and validate the proposed workflow.
- [ ] Map the current and proposed processes from supplier quote to collection. Identify who may approve purchases, receive stock and confirm pickup.
- [ ] Turn the findings into user stories with acceptance criteria. Agree on the voting threshold, pickup capacity and cancellation rules.
- [ ] Draw a use-case diagram and link the three screens in a wireframe. Use one navigation system and consistent KSh amounts across the views.

## Week 2 — Set up the application and database

- [ ] Set up a Git repository, Django, PostgreSQL and responsive HTML templates. Add migrations, sample data, a reset command and automated tests.
- [ ] Draw the entity relationship diagram. Link members, contributions, proposals, votes, supplier quotes, batches, orders, order lines, payments, pickup slots and expenses. Give every stock movement a batch ID.
- [ ] Enforce permissions on the server. Farmers edit their own quotes, members vote, treasurers record purchases, shop staff manage stock and pickups, and students see their own orders.
- [ ] Store money as fixed-precision decimal values. Record the actor and time of each financial or stock change. Use Africa/Nairobi for pickup times.

## Week 3 — My chama and farmer sourcing

- [ ] Record contributions and display available funds separately from sales revenue.
- [ ] Let farmers submit prices, quantities and delivery dates. Compare quotes using the same unit and include delivery costs.
- [ ] Create a purchase proposal showing supplier, quantity, unit cost, resale price and expected gross profit.
- [ ] Count one vote per eligible member. Block spending until the threshold is reached and sufficient funds are available.
- [ ] Deduct the approved purchase once. Add stock only when staff confirm receipt, and flag short deliveries.

## Week 4 — Campus market and checkout

- [ ] Publish received stock with its farm, photo, price, available quantity and pickup location.
- [ ] Let students select quantities and a pickup slot. Reserve stock and slot capacity together so concurrent orders cannot claim the same last unit.
- [ ] Simulate successful, failed and repeated M-Pesa confirmations. Issue one receipt per successful payment. Release reservations on failure or expiry.
- [ ] Support cancellation before pickup with a recorded simulated refund. Restore the slot and stock exactly once.

## Week 5 — Pickup queue and shop overview

- [ ] Show staff a queue ordered by slot. Track paid, packing, ready and collected states. Record arrival and handover times.
- [ ] Verify a single-use collection code. Prevent duplicate handovers and keep other customers' details private.
- [ ] Show available, reserved and collected quantities. Recognise sales and cost of goods sold at handover. Show paid orders awaiting collection separately.
- [ ] Display gross profit, operating expenses and net operating result per batch. Export a CSV that reconciles to the dashboard.

## Week 6 — Test the integrated workflow

Use a fresh test database. Treat each row as a check with a recorded result.

| Scenario | Expected result |
| --- | --- |
| Start with KSh 15,000 and six of eight required approvals | Purchase blocked. Balance stays at KSh 15,000. |
| Reach eight approvals and buy 40 boxes at KSh 250 each | KSh 10,000 spent once. KSh 5,000 remains. Receipt adds 40 boxes. |
| List each box at KSh 350 | Projected gross profit is KSh 4,000 if all 40 sell. |
| Complete payment and collection for 30 boxes | Sales KSh 10,500, cost KSh 7,500, gross profit KSh 3,000. Ten boxes remain worth KSh 2,500 at cost. |
| Record KSh 500 in shop operating expenses | Operating result is KSh 2,500. Cash is KSh 15,000 assuming no other transactions. |
| Two buyers request the last slot simultaneously | Only one booking succeeds. The other buyer can choose another slot. |
| Replay a payment or collection code | No duplicate receipt, sale or stock deduction. |
| A buyer requests another student's order or a staff report | Access denied without exposing private data. |

- [ ] Automate the checks above and add tests for duplicate votes, insufficient funds, failed payments and refunds.
- [ ] Test keyboard navigation, readable contrast, field errors and small-screen checkout. Document defects and rerun failed cases.

## Week 7 — Evaluate business outcomes

- [ ] Run comparable paper and app trials using the same order mix and staffing. Alternate the trial order and document sample size and limitations.
- [ ] Compare median minutes from arrival to handover, absolute difference between recorded and physical stock, and time to prepare a batch report.
- [ ] Record actual results separately from demo figures. Explain unexpected findings and avoid claiming improvements without evidence.

## Week 8 — Submit and defend

- [ ] Write the proposal and report covering the problem, objectives, related work, methodology, system design, implementation, results, limitations and references. Follow the department's format.
- [ ] Package source code, setup instructions, sample accounts, database migrations, test results, diagrams and a short user guide. Verify setup from a clean checkout.
- [ ] Prepare slides and a backup recording. Demonstrate a vote, stock receipt, student checkout, scheduled collection and the updated profit report.
- [ ] Explain why the value of unsold stock, cash on hand and profit differ. Trace one order from its receipt to the batch report.

## Extensions after the core demo

- [ ] Add a moderated campus board for accommodation and part-time jobs with application requirements and reporting tools.
- [ ] Add a simulated chama loan register with approval history, repayment schedules and outstanding balances.
- [ ] Compare a demand forecast with a simple previous-week baseline using held-out sales data. Report average absolute error in boxes.
- [ ] Evaluate a provider sandbox for M-Pesa integration. Keep real payments outside the student demo.

**Completion criteria** — The core workflow runs from a clean installation, all Week 6 checks pass, and the student can reproduce the financial figures and explain the evaluation results. Extensions are optional.
