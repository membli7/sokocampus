SokoCampus contributor guide
These instructions apply throughout the repository. Read task.md for the BBIT project milestones and acceptance criteria. Read any more specific guidance in the directories you edit.
Start each task
1. Identify the requested outcome and the relevant checklist item. For an open-ended implementation request, start with the earliest unblocked core item.
2. Inspect the current files, existing tests and local changes. Preserve unrelated work. If only planning documents exist, treat the application as unbuilt.
3. Choose a small change that can be demonstrated and tested. Follow the same transaction through every affected view. Update tests and documentation alongside the code.
4. Mark a task complete only when its acceptance criteria have been verified. Leave interviews, user trials and academic sign-off open until evidence exists.
Product scope
Build one web application for one campus, one student cooperative, multiple farmers and one pickup point. The three views share the same records.
View	Primary workflow
My chama	Record contributions, compare farmer quotes, vote on a purchase and track spending.
Campus market	Browse received stock, reserve a pickup slot, simulate payment and view a receipt.
Shop overview	Receive goods, manage the queue, confirm collection and reconcile stock and profit.


Prioritise this workflow. Housing, jobs, loans, demand forecasting and provider integration are optional extensions unless the user requests them. Use fictional identities and simulated M-Pesa transactions in the demo. Never initiate real payments or request live credentials.
Implementation conventions
- Use Django, PostgreSQL and responsive server-rendered HTML. Prefer Django forms, authentication, permissions and migrations. Keep the setup simple enough for a student to explain and reproduce.
- Put business rules in shared Python functions or model methods. Reuse them across views, admin actions, reports and management commands. Keep financial calculations out of templates and browser code.
- Use decimal amounts and display Kenyan shillings as KSh. Store timezone-aware timestamps and display pickup times in Africa/Nairobi. Use stable IDs to trace purchases, batches, orders, payments and stock movements.
- Include migrations with schema changes. Preserve existing records. Keep secrets in environment variables and use placeholders in examples. Restrict demo reset commands to explicitly selected disposable data.
- Use one navigation system across all views. Provide labelled controls, visible keyboard focus, text status indicators and useful empty, error and success states. Check phone and desktop layouts.
Enforce access on the server
Scope queries to the signed-in user's role and ownership before reading or changing a record. Check direct URL requests, form submissions and CSV exports. Never trust a client-supplied role, price, amount or payment status.
- Farmers manage their own quotes. Members can vote once per proposal within their chama.
- Treasurers record contributions and authorised purchases. Shop staff receive stock and confirm handovers.
- Buyers see only their own orders and receipts. Keep collection codes and personal details out of public queues and logs.
- Record the actor, timestamp, source record and amount or quantity for financial and stock changes. Correct posted entries with traceable adjustments.
Protect the business rules
1. Purchasing. Compare quotes using the same units and include delivery costs. Check the configured approval threshold and available funds again when spending. Charge each approved purchase once. Record actual quantities on receipt and flag shortages.
2. Reservations. Reserve stock and slot capacity together in a database transaction. Lock or conditionally update the affected rows and enforce uniqueness in the database. If either resource is unavailable, roll back both changes.
3. Payment. Use a unique transaction reference. Repeated confirmations must return the existing outcome. Release unpaid reservations once on failure or expiry. A late confirmation must never revive an expired booking.
4. Cancellation. Before collection, refund a paid cancellation once and release its stock and slot. Reject repeat refunds and cancellation after handover.
5. Collection. Verify a paid, ready order and its single-use code in one transaction. Record arrival and handover separately. Convert reserved units to collected units once. Never deduct the same units twice.
6. Reporting. Recognise sales and cost of goods sold at handover. Show prepaid orders awaiting pickup separately. Keep contributions out of revenue and unsold inventory out of cost of goods sold. Reconcile the dashboard and CSV using the same filters and calculations.
Verify changes
Follow the repository's documented environment setup. Once manage.py exists, run the relevant tests first, then use these checks from its directory with the project environment active and a local PostgreSQL test database configured.
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test
For schema changes, also apply migrations to a fresh disposable database. Use PostgreSQL transaction tests with independent connections for competing requests. Verify that only one buyer can claim the last slot or unit. Cover duplicate votes, insufficient funds, failed and replayed payments, cancellations, reused pickup codes and cross-account access.
Financial regression case
Use the Week 6 example in task.md as test data. Keep all values configurable in the application.
Event	Expected result
Start with KSh 15,000 and six of eight required approvals	Spending is blocked.
Obtain all eight approvals, buy and receive 40 boxes at KSh 250	Cash is KSh 5,000. Stock is 40 boxes.
Sell and hand over 30 boxes at KSh 350	Revenue is KSh 10,500. Cost of goods sold is KSh 7,500. Gross profit is KSh 3,000.
Pay KSh 500 in operating expenses	Operating profit is KSh 2,500. Cash is KSh 15,000. The ten remaining boxes are worth KSh 2,500 at cost.


The final reconciliation assumes no other transactions. Cash plus inventory equals opening contributions plus operating profit, or KSh 17,500 on each side.
Hand off the work
- Report what changed, which checks ran, their results and any remaining blockers. If a command cannot run, give the reason and distinguish unverified behaviour from a passing test.
- Document new setup steps, migrations and how to reproduce the affected workflow with fictional data. For UI changes, describe the path through the screens.
- Separate simulated outcomes from observed trial results. Never invent interviews, citations, measurements or improvements. For evaluation work, record sample size, method and limitations.