# SokoCampus visual and accessibility review

Run `pnpm build` and then `pnpm test:review` with the [local acceptance setup](../acceptance.md). Set `PLAYWRIGHT_CHANNEL=chrome` for installed Chrome. The [journey](../../tests/acceptance/review.spec.js) uses separate staff, treasurer and buyer sessions on a freshly migrated MySQL database. The [review helpers](../../tests/acceptance/review-tools.js) save full-page captures for the phone and desktop and viewport captures for zoom under the run-specific `.local/acceptance-*` directory. Heights in the table are the initial viewport heights.

| State | 390 × 844 | 1440 × 1024 |
| --- | --- | --- |
| Market · in-stock tomatoes | [Phone](market-390.png) | [Desktop](market-1440.png) |
| Market · missing photo | [Phone](fallback-390.png) | [Desktop](fallback-1440.png) |
| Market · no matches and Clear filters | [Phone](empty-market-390.png) | [Desktop](empty-market-1440.png) |
| Checkout · full slot beside an available slot | [Phone](full-390.png) | [Desktop](full-1440.png) |
| Checkout · expired hold | [Phone](expired-390.png) | [Desktop](expired-1440.png) |
| Checkout · failed simulated payment | [Phone](failed-390.png) | [Desktop](failed-1440.png) |
| Checkout · simulated receipt with code hidden | [Phone](receipt-390.png) | [Desktop](receipt-1440.png) |
| Receiving · review 38 boxes | [Phone](partial-390.png) | [Desktop](partial-1440.png) |
| Receiving · two boxes still due | [Phone](outstanding-390.png) | [Desktop](outstanding-1440.png) |
| Receiving · accepted stock before pricing | [Phone](unpriced-390.png) | [Desktop](unpriced-1440.png) |
| Receiving · published listing | [Phone](published-390.png) | [Desktop](published-1440.png) |
| Queue · ready buyer at pickup | [Phone](ready-390.png) | [Desktop](ready-1440.png) |
| Queue · incorrect code cleared | [Phone](invalid-390.png) | [Desktop](invalid-1440.png) |
| Queue · handover confirmed | [Phone](collected-390.png) | [Desktop](collected-1440.png) |
| Shop report · case E | [Phone](overview-390.png) | [Desktop](overview-1440.png) |
| Shop report · collection and cost detail | [Phone](filtered-390.png) | [Desktop](filtered-1440.png) |
| Shop report · empty period | [Phone](empty-period-390.png) | [Desktop](empty-period-1440.png) |

Native 200% viewport samples show [market](market-zoom.png), [checkout](failed-zoom.png), [receiving](partial-zoom.png), [queue](invalid-zoom.png) and [report](filtered-zoom.png). These show the visible portion at capture time. Use the full-page pairs for details below the fold.

## Method

- Check 360 × 800 and 768 × 1024 alongside the two capture sizes. Repeat the workflow with a temporary browser profile for each role at 200% native zoom. The zoom test sets the Chromium zoom preference, leaves viewport emulation off and verifies a pixel ratio of two at a baseline scale of one.
- Use Tab, Enter, Space, text input and Select All to sign in, search, clear filters, add produce, edit quantity, choose pickup, reserve, recover, pay, reveal and hide the private code and open the buyer's orders. The test reloads after advancing the hold deadline. Only staff and treasurer actions use pointer input.
- Start with 38 accepted boxes and receive the remaining two separately. Set a price of KSh 350. Interrupt the image request for the fallback check. Simulate one fully booked window, expire the first hold, fail the second payment and complete the third. Advance the chosen slot to test arrival. No real money changes hands.
- Check keyboard focus outlines and whether the focused control's centre is unobstructed. Check DOM reading order, accessible names, status and alert roles, decoded images, control boundaries, price widths and horizontal overflow. For radios and checkboxes the wrapping label is the target. The contrast check compares rendered text colours with the nearest solid background using relative luminance and a 4.5 to 1 minimum.
- These checks use Chrome, fictional records and synthetic timing. They do not measure screen reader speech, physical device behaviour or user performance. The colour check does not assess text on photographs or every possible hover state.

## Findings

The first measurement found report buttons for Sales and Cash only 35 and 33 CSS pixels wide. Both were 44 pixels high. The shared report button rule now sets the same minimum width. The first fixture also used fractional minutes for pickup slots, which the API correctly rejected. The test now uses whole-minute boundaries. Measurements exclude hidden descendants of closed disclosure menus.

## Repeat checks on 18 December 2026

The 17 states above passed at each of four standard widths and with native 200% zoom. Chrome reported 712 × 464 CSS pixels at zoom in a 1440 × 1024 window. Initial full-page captures at native zoom cropped the right side in the screenshot tool. The zoom project now captures the visible viewport at device resolution. The two standard evidence sizes retain the full page.

- Market and checkout kept the same basket mark, green primary actions and labelled navigation. The mobile header collapsed into Menu and Account. The fallback replaced the missing image in both feature and product card. Search reset returned focus to the search field.
- The basket preceded produce in reading order. The selected windows distinguished a full slot from an available one. Expiry and failed payment left 30 boxes in the basket. The successful receipt hid the private code. Expiry and collection exposed status messages. Failed payment and invalid code exposed alerts.
- Staff screens used the same section labels and status colours. The partial delivery left two boxes outstanding. Unpriced and published states were distinct. Invalid entry cleared the code field. Collection returned focus to the order heading.
- The report switched from aligned columns to stacked groups on narrow screens. Sales and Cash met the revised target size at every width. A filtered collection showed allocated cost and the empty date range gave an explicit no-activity message. The ledger reconciled KSh 10,500 sales, KSh 7,500 cost, KSh 15,000 cash, KSh 2,500 inventory and KSh 2,500 retained profit.
- The measured states had no document-width overflow, clipped monetary fields, undecoded images, undersized visible targets or failing solid-background text contrast checks. The desktop and phone captures use fictional IDs and contain no private pickup codes.
