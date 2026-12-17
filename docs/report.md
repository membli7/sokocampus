# Shop report and expenses

Use the [local setup](../README.md) and fictional accounts. No new migration or credentials are required. The server records simulated transactions only.

## Walkthrough

1. As shop staff, open **Shop overview → Shop report**. Choose From, Through and an optional batch. Apply filters. Reset returns to all batches from inception through today in Nairobi.
2. Select **Cost of goods sold** to see collections. Expand a collection to compare the selling amount with allocated cost. Use **Show this batch** to isolate stock. Select **Trace closing balances** to include earlier records. **Export CSV** includes the summary and all pages of the selected detail. **Open pickup queue** returns staff to live operations.
3. As treasurer, enter category, amount, a unique expense reference and reason. Choose **Review expense**. Check cash before and after and the remaining spendable amount. Confirm once. A historical filter can exclude the new entry, so reset filters to see today's records.
4. To correct an error, open **Expense history**, expand the expense, select **Reverse expense**, enter a new reference and reason, review and confirm. The original entry stays visible. A correction affects the day it posts. Record any replacement separately.

## Chrome captures

| Fictional workflow | 360 px | 1440 px |
| --- | --- | --- |
| All batches | [Phone](summary-360.png) | [Desktop](summary-1440.png) |
| Staff batch filter | [Phone](shop-report-360.png) | [Desktop](shop-report-1440.png) |
| Treasurer review | [Phone](expense-360.png) | [Desktop](expense-1440.png) |

The browser database accumulates fictional activity across runs. Cooperative balances in these captures vary independently of the isolated cases D and E. Playwright writes fresh captures under test-results in the basket and report journeys.

## What the figures mean

The report uses one database snapshot for journal and stock events. From is inclusive at 00:00 East Africa Time. Through stops immediately before the next local midnight (21:00 UTC). Closing figures include all earlier entries. Activity can be zero with a nonzero opening balance. A failed request offers a retry.

- Gross profit equals collected sales at frozen prices less allocated cost. Operating profit also deducts losses and net operating expenses. Retained profit accumulates posted income less costs, expenses and losses through the closing date. No distributions are modelled.
- Prepaid orders count deposits still open. Spendable cash excludes their value. Reservations reduce available units but leave inventory on hand. Unreserved units under count review are paused. Collection and loss remove inventory at allocated cost.
- Batch filters restrict movement figures. Cash, advances, deposits, retained profit and unallocated expenses remain cooperative-wide. The batch report omits operating profit. The projection uses current published prices on available closing units and excludes unlisted units. Upcoming pickups show live bookings across the cooperative.
- Expanded rows provide movement or journal IDs. Collection rows and the matching journal describe the same sale. Use each once. CSV detail times are UTC. Its amount column holds allocated cost for a movement or the journal amount for a posting. Sale is the collection value.

## API and controls

`GET /api/v1/shop/report` requires active staff or treasurer access. Optional parameters are `from` and `to` (YYYY-MM-DD), `batch` (UUID), `format` (json or csv), `scope` and `cursor`. JSON returns up to 20 newest records per page. Pass the returned next ID under the same filters. Period scopes are period, sales, losses, profit and expensePeriod. Closing scopes are closing, stock, deposits, cash, advances, retained and expenses. Only treasurer JSON includes expense reference, category and reason. Neither role receives buyer identities, private codes or member details. Invalid filters and cursors return 400, denied access 403 and an unknown batch 404.

`POST /api/v1/shop/expenses` requires an active treasurer, same-origin session and CSRF token. Send a UUID key, reference, reason and action. For record, add category and positive amount as a two-decimal string. For reverse, add the original expenseId. The server derives correction amount and category. Review returns cash, after, spendable and confirmation. Resubmit the same request with confirmation. The transaction locks the cooperative fund, checks spendable cash, posts the linked journal, saves the expense and records the outcome. The server supplies actor and time.

Retry an uncertain confirmation with identical fields and key. Changed inputs, stale balances, duplicate references, repeat corrections and insufficient funds return 409. Review again if balances changed. Invalid fields return 400 and an unavailable original returns 404.

## Verification

Run `pnpm test:integration` against disposable MySQL and `pnpm build` followed by `pnpm test:e2e --workers=1`. See [checkout scenarios](../tests/integration/checkout.test.js), [staff batch journey](../tests/browser/basket.spec.js) and [report journey](../tests/browser/report.spec.js).

- Case D collects 30 units at KSh 350 against KSh 7,500 cost. Gross profit is KSh 3,000. Case E deducts KSh 500 once, leaving KSh 15,000 cash and KSh 2,500 retained profit. Reversal restores KSh 15,500 cash and KSh 3,000 profit.
- Five units at KSh 412.25 across two batches at KSh 250 cost yield KSh 324.50 and KSh 486.75 gross profit. The midnight collection belongs entirely to the second day.
- The browser batch fixture sells one unit at KSh 360.50 and loses one at KSh 250 cost. Gross profit is KSh 110.50. The remaining 38 units cost KSh 9,500.

On the disposable E2E database, EXPLAIN used the cooperative/batch/time indexes for movements and counts, a unique reversal lookup and a temporary union sort. The all-history query scanned the journal and expense tables. This campus demo processes history through the cutoff in memory before paging. Large histories and concurrent exports need load testing.
