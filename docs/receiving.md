# Receiving and simulated supplier refunds

Follow the [local demonstration](../README.md#receive-a-delivery) with fictional accounts. The existing workflow schema provides the required tables. No migration or new credentials are needed.

## Review and confirm

Use the generated client to POST to `/api/v1/shop/receiving` through the same-origin proxy. Both steps require the current session, matching Origin and the X-CSRF header from identity. Each request includes the paid line UUID, a new request UUID in `key` and a document reference of up to 120 characters.

| Operation | Permission | Inputs | Effect on confirmation |
| --- | --- | --- | --- |
| `receive` | Active shop staff | Whole accepted and rejected counts. Include a reason for any rejection. | Record the delivery. Accepted units increase inventory and reduce supplier advances. Rejections alone create no batch or journal entry. |
| `refund` | Active treasurer | Positive whole quantity | Record a simulated supplier refund, increase cash and reduce supplier advances. No physical stock changes. |

Omit `confirmation` to preview the server-calculated decimal amount, remaining units and outstanding advance. Submit the same fields and returned confirmation to commit. The result adds a record ID and, when stock was accepted, a batch ID. The batch summary describes quantities at receipt. Use a new document reference for replacements. A partial delivery can leave units missing without marking them rejected.

The transaction locks the account and rechecks membership, then locks the cooperative fund and scoped purchase line in that order. It checks the paid journal, purchased proposal, quantities and costs. Only accepted and refunded units reduce the outstanding quantity. Accepted plus rejected cannot exceed outstanding. Divide the full cost including delivery in integer cents, assigning remainder cents to the first units. Receipts take units from the front and refunds from the end. The batch retains its total and count of extra-cent units.

The receipt, movement, batch, line counters, ledger and retry outcome commit together. Refunds follow the same boundary. A retry with the original key and confirmation returns the recorded outcome even after settlement. Each operation enforces unique document references within the cooperative.

## Recovery and verification

- HTTP 400 indicates invalid fields or quantities. Correct the input and review again.
- HTTP 401 or 403 indicates an expired session, invalid browser verification or missing permission. Reload and sign in with the appropriate account. Missing or inaccessible paid lines return 404.
- HTTP 409 covers stale review, excessive quantities, duplicate references, invalid cost and conflicting retries. Check the latest delivery and original reference before submitting another command.
- After a lost response retry the identical confirmation. Never invent another reference for the same event.

Run `pnpm test:unit`, `pnpm test:integration`, `pnpm build` and `pnpm test:e2e --workers=1`. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome. Integration tests inject fictional principals on separate cooperative fixtures and use real MySQL transactions. Supertest and Chrome separately exercise actual account sessions. The browser test creates a dedicated financed carrot purchase in the disposable E2E database, drops the first receipt response after commit and retries before refunding two units. It preserves the tomato demonstration line.

To roll back the application, restore the previous API and web builds together. Preserve all posted history and check outstanding balances before resuming operations.

Chrome captures with fictional records show the [receipt review](receiving-1440.png), [batch confirmation](batch-360.png) and [simulated refund](refund-360.png).
