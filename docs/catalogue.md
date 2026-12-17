# Products and prices

## Local setup

Run `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:test`, then rebuild and restart the app. Migration `202612170001_catalogue` adds nullable display labels and a version counter. No order, quote or original product label is rewritten. Existing products fall back to their original name, unit and grade. Farm labels are entered explicitly so the public market never needs a supplier account name.

A product appears in **Shop overview → Products & prices** once staff accept a delivery. Stock is grouped by the original product. A farm label describes the product's public source, including all its batches. Use a truthful collective label if several farms supply the same product. The unit label describes a single received unit. It cannot convert stock quantities.

1. As staff, choose **Edit product**, enter the public farm name, name, grade and unit, and select a local photo or branded fallback. Review and save. Changing the product name, grade or unit takes the listing off sale until the treasurer republishes it.
2. As treasurer, choose **Set price**, enter 350, select **List on Campus market**, review and confirm. Use **Manage price** to change the price or clear the listing checkbox to withdraw it. Price changes leave historical orders intact.
3. Open Campus market as a visitor. Refresh after price changes. Unpriced and withdrawn products stay hidden. Fully reserved stock may appear sold out. Blocked batches are excluded from sale.

## API and persistence

- GET `/api/v1/shop/products` returns received products, public labels, price, publication state, physical and reserved quantities, available units and the current version. Active campus staff and treasurers only.
- POST to the same endpoint through the same-origin proxy with the session and X-CSRF header. Both actions take productId, version and a new UUID key. Staff send action `details` with name, farm, grade, unit and photo. Treasurers send action `price` with a positive two-decimal string and a published boolean. Publishing requires available stock.
- Account and scoped product locks serialize edits. The command outcome and version increment commit with the change. Retry an uncertain submission unchanged. A changed retry, stale version or unavailable publication returns 409. Refresh and review before another edit. Invalid fields return 400, missing sessions 401, forbidden actions or invalid browser verification 403, and absent or out-of-scope received products 404.
- MySQL EXPLAIN on the disposable browser fixture showed a cooperative-scoped delivery index lookup and a unique batch lookup. The aggregate uses a temporary table and sorts by public labels. This is a small demo catalogue, not a load measurement.
- For rollback, stop catalogue writes and withdraw listings whose labels differ from the original terms before reverting the web and API builds together. Retain the additive columns and command history. Repair labels through a new reviewed edit. Do not reverse posted receipts.

## Local photo credits

Both original JPEGs are bundled unchanged in `apps/web/public/produce`. The interface uses a 4:3 CSS crop. No remote image request or arbitrary URL input is needed.

| File | Creator and source | Licence |
| --- | --- | --- |
| tomatoes.jpg | Softeis, [Tomato je.jpg](https://commons.wikimedia.org/wiki/File:Tomato_je.jpg) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| carrots.jpg | Medved', [Carrots.jpg](https://commons.wikimedia.org/wiki/File:Carrots.jpg) | Public domain as recorded on the source page |

