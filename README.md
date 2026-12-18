# SokoCampus

See the [architecture and ten-phase roadmap](docs/architecture.md) for the modular monolith, process boundaries and verification plan. The [delivery checklist](task.md) tracks actual progress.

SokoCampus connects one campus shop and its buyers through two views. Both use the same accounts, stock records and pickup point.

| View | Who uses it | Planned workflow |
| --- | --- | --- |
| Campus Market | Visitors and buyers | Browse produce, reserve a pickup time, simulate M-Pesa payment and track an order. |
| Shop Overview | Staff and treasurers | Receive deliveries, set prices, manage collections and reconcile stock and profit. |

The web app uses Next.js with JavaScript and JSX. The [Rust backend](backend/src) runs an Axum API and a separate worker using SQLx against MySQL. See [setup and migration notes](docs/foundation.md).

## Run the current demo

Follow the [local setup guide](docs/foundation.md) and [account guide](docs/identity.md). Sign in as `buyer` to browse Campus market and open **Account → My orders**. Sign in as `staff` or `treasurer` for Shop overview. On phones, open **Menu** to switch views. The two shop roles retain separate permissions. Use fictional identities and simulated payments only.

Buyers can [sign up](http://127.0.0.1:3100/signup) with a username and password. [Google setup](docs/identity.md#optional-google-sign-up-and-sign-in) is optional. Use the header to switch between Campus market and Shop overview. Only staff and treasurers can access shop operations.

### Review incoming deliveries

After setup and identity seeding, run `pnpm demo soko_demo supply` only on the disposable local demo. This creates fictional opening funds and a prepaid supply order. It requires the active treasurer and an unused ledger on first run. Repeating it returns the same line without posting again. The identity-only reset refuses to erase financial history after this step. Use a fresh disposable database for an empty-ledger trial.

1. Sign in as `staff` or `treasurer` and select **Shop overview**.
2. Under **Incoming deliveries**, expand **Tomatoes** by clicking or pressing Enter. Mwangaza Farm has 40 Grade A boxes outstanding on supply-001.
3. Switch to **Campus market**. Prepayment creates no saleable stock. Sign out and try Shop overview as a buyer to check restricted access.

### Receive a delivery

1. Sign in as `staff`, expand **Tomatoes** and choose **Receive goods**. Enter a unique delivery note such as `DN-001`, accept 38 boxes, reject 2 and enter a reason. Choose **Review receipt**.
2. Check KSh 9,500 in inventory and KSh 500 still due. **Confirm receipt** records a batch. If the connection drops, use **Retry confirmation** to retrieve the same result.
3. For replacements, receive the last two boxes with a new note and zero rejections. Alternatively, sign in as `treasurer`, expand the same delivery and choose **Record supplier refund**. Enter a unique reference and two units. Review KSh 500 and confirm the simulated refund. No external payment occurs.
4. A settled line leaves the queue. Repeating the seed preserves its history. Use separate disposable fixtures to try both endings. Unpriced batches stay off Campus market.

See the [receiving contract](docs/receiving.md) for the transaction and tests. For pricing, see [Products and prices](docs/catalogue.md). See [Shop report and expenses](docs/report.md) for filters, CSV export and expense corrections. Docker startup still needs verification.

### Price received stock

In **Shop overview → Products & prices**, staff can edit public product details and choose a photo. A treasurer can set KSh 350 per box, select **List on Campus market** and confirm. Open Campus market to check the listing. See the [catalogue setup and photo credits](docs/catalogue.md).

### Browse Campus market

Open **Campus market** after a treasurer publishes a received product. The weekly feature prioritises available boxes and crates, then other available produce. Within that group it prefers listings with photos. Selection rotates on Mondays in Nairobi and can change when availability changes. The pickup point is the campus cooperative shop. Visitors can browse. Sign in as a buyer to reserve produce.

Search by product, public farm label, grade or unit. **In stock only** hides sold-out items. **See available produce** clears the search and shows available alternatives. **Refresh market** retrieves updated prices and stock while retaining filters. **Clear filters** restores the full catalogue.

### Reserve a basket

After staff [schedule a pickup](#schedule-pickups), sign in as `buyer` and open **Campus market**. Choose **Add to basket**, enter a quantity and select **Update**. Use **Remove** to drop a line. Check the KSh total and Nairobi pickup time, then choose **Reserve for** the displayed amount. If a price changes, review the new total and select a time again.

A buyer can have one unpaid hold at a time. It ends after 15 minutes or at pickup start, whichever comes first. Reload to check the remaining time. After expiry, choose another time with the saved basket. No payment is taken. See [reservation rules and tests](docs/basket.md).

### Simulate checkout and refunds

For an existing installation without a receipt key, run `pnpm receipt:key` once before starting the API. New installations get a key from `pnpm env:init`. Keep the original key with your private backups.

In the reserved basket, check the total and pickup time. Choose **Simulate failed payment** to release the hold and try another reservation. Choose **Simulate payment** to get a receipt. No real money moves. Keep the collection code private.

Select **View my order** or return through **Account → My orders**. Choose **Cancel order**, review the amount and confirm the refund. Reopen the receipt to verify the refund and invalidated code. See the [checkout guide](docs/checkout.md).

### Collect an order

1. Leave a simulated payment active. As `staff`, open **Shop overview → Pickup queue**. Enter the first few characters of the order reference and choose **Apply filters**.
2. Choose **Start packing** and **Mark ready**. Keep **My orders** open in the buyer session to follow progress. Active orders update every five seconds while visible.
3. Choose **Record arrival** when the buyer arrives. Once the slot starts, ask the buyer to open the receipt and show the code privately. Enter it in **Collection code** and choose **Confirm collection**.
4. Check the confirmation and waiting time. The buyer’s receipt should show **Collected** and stop offering a code. Staff can filter by **Collected** to check arrival time, handover time and the wait. See [handover and exceptions](docs/handover.md) for missed pickups and damaged stock.

### Reconcile a batch

Use a separate disposable run for this example so the planned demonstration keeps its original quantities. Receive and publish 40 boxes in one batch. Follow the [stock-count setup and safeguards](docs/counts.md).

1. As **staff**, open **Shop overview → Stock counts** and expand the delivery note. Enter 41 as the physical total, explain the extra box and record the count. Refresh Campus market. The disputed batch contributes no stock.
2. Count again. If the extra box was an empty carton, record 40 with zero spoiled and explain the correction. The 40 boxes return to sale.
3. To record damage, enter 40 physical boxes including one spoiled box. Describe the damage and record the count.
4. As **treasurer**, expand the paused batch, choose **Review loss** and check the cost and remaining quantity. Choose **Approve loss of KSh 250.00**. Refresh Campus market to see 39 available boxes.

### Schedule pickups

Sign in as `staff` and open **Shop overview → Pickup times**. Set a future start and end in Nairobi time, enter the number of orders and choose **Add pickup time**. Use **Edit** to change capacity. Booked times are fixed. See [worker processing and recovery](docs/pickup.md) for the local commands and expiry tests.

## Visual and accessibility checks

Run `pnpm build` followed by `pnpm test:review` using the same local MySQL setup as integrated acceptance. See the [review evidence](docs/ui-review/README.md) for phone and desktop captures, keyboard coverage and native zoom checks.

## Integrated acceptance

After `pnpm build`, run `pnpm test:acceptance` to follow one delivery through both modules on phone and desktop. The [acceptance guide](docs/acceptance.md) describes the disposable MySQL databases, required local permissions and regression checks.

## Demonstration

1. Start with KSh 15,000 in opening funds and a prepaid delivery of 40 boxes costing KSh 10,000. The shop has KSh 5,000 left in cash.
2. Receive the boxes as staff. Set the selling price to KSh 350 each as treasurer.
3. Reserve and prepay 30 boxes as a buyer. The KSh 10,500 remains a customer deposit until collection.
4. Confirm collection as staff. Recognise KSh 10,500 in sales and KSh 7,500 in cost of goods sold.
5. As treasurer, open Shop overview → Shop report. Enter a KSh 500 expense, review the cash balance and confirm. Compare the dashboard and CSV with the [expected balances](task.md#financial-acceptance-fixture).

Run `pnpm finance:reconcile` after each step to compare the journal with the original records. See [reconciliation and worker recovery](docs/reconciliation.md) for exit codes, mismatch handling and replay.

The expected closing position is **KSh 15,000 cash and KSh 2,500 in stock**. Cash is back at its starting level because the cooperative still owns ten boxes. The KSh 2,500 operating profit is retained in the cooperative.

## Demo assumptions

- Use fictional accounts and simulated transactions only. No provider connection, live credentials or real funds are required.
- The unpaid hold lasts at most 15 minutes. Staff set capacity per slot. One place accommodates one order. Display all pickup times in Africa/Nairobi.
- Only accepted deliveries create stock. Protect customer deposits when spending.
- Allocate the oldest available stock first. Keep paid orders reserved after a missed pickup until staff resolve them. Record damage, shortages and refunds against the original records.
- Manage fictional memberships and account recovery locally. Additional campuses, dividend distribution, housing, jobs, loans, forecasting and payment providers are outside the core demonstration.

## Implementation and evaluation

The workspace uses JavaScript, pnpm, Next.js, a Rust API and worker, MySQL/InnoDB and Prisma migrations. The connection check verifies the connection from the browser to the database. Receiving is available in Shop overview. Staff can schedule pickups. Buyers can hold stock and a pickup time together.

The [handoff checklist](task.md#t09--reproducible-handoff-and-bbit-evidence) covers the report, diagrams, test evidence and trial worksheet. Compare pickup waiting time, stock discrepancies and report preparation time with the paper process. Record sample sizes, methods and limitations. The figures above are test expectations. No trial results are claimed.
