# Pickup times and expiry

Run the [local setup](foundation.md) with the existing seven migrations. Start `pnpm dev`, sign in as fictional staff and open **Shop overview → Pickup times**. Enter tomorrow's date with 09:30 and 10:00, set capacity to 12 and select **Add pickup time**. Use **Edit** to increase capacity. All displayed times are in Nairobi. A slot counts orders and becomes unavailable at its start even if the worker is offline. See [buyer reservations](basket.md).

## Staff API

Only an active campus STAFF grant permits GET or POST on `/api/v1/shop/slots`. GET returns up to 20 future slots by start time with committed counts. Pass the returned `next` UUID as `cursor`. POST requires same-origin session and CSRF protection. Supply a fresh UUID `key`, UTC minute strings `startsAt` and `endsAt` such as `2030-12-20T06:30:00Z`, and a positive integer `capacity`. Include the slot UUID `id` to edit. Reuse the key and identical inputs after an uncertain response. The recorded result contains the slot ID.

The database clock determines whether the start is future. Start times are unique per cooperative. Overlapping windows with different starts are allowed. The locked slot cannot move with any committed orders or shrink below commitments, including completed bookings. Invalid intervals or quantities return 400. Missing access returns 401 or 403. Conflicts return 409 for a past, duplicate, unavailable or booked slot or a changed retry. No browser input controls commitments.

## Processing and recovery

Slot changes commit with the command result and one scheduled `slot-start` job. Rescheduling moves its due time. At slot start the worker queues any missing `hold-expiry` jobs for held orders only. The reservation transaction also queues one per held order, using order ID as source and the earlier of timeout or slot start as due time. Payment must check the deadline independently.

The worker acts as a campus system process. It claims due or abandoned jobs with SKIP LOCKED, a random lease token and a 30-second lease. It rechecks ownership under lock. Expiry locks the order, slot, batches by ID and allocations. Only HELD can become EXPIRED. Release movements reference the original reserving buyer and allocation with an expiry source. On-hand stock and allocated costs stay unchanged. A failed release rolls back the entire transaction. Completion commits with the effects. Other order states are harmless replays.

Run `pnpm compile` before standalone commands. The normal worker polls automatically. To process up to 100 due jobs once, use `pnpm jobs demo once`. Substitute `integration` or `e2e` for the corresponding local test data. Failures wait ten seconds between attempts. Crashes count towards the three-claim limit. Inspect worker logs for exhausted job IDs or query the selected local database.

```sql
SELECT id, operation, attempts, dueAt
FROM OutboxJob
WHERE cooperativeId = 'campus' AND state = 'EXHAUSTED'
ORDER BY dueAt, id;
```

An authorised local operator should inspect the linked records, fix the cause, then run `pnpm jobs demo replay <job-uuid>` followed by `pnpm jobs demo once`. Replay only requeues an exhausted campus job. It resets attempts and logs the ID. Never edit posted movements to force a retry. On application rollback retain the tables and pending jobs. Resume with a compatible worker.

## Verification

Run `pnpm test:integration` and, after `pnpm build`, `pnpm test:e2e --workers=1`. The pickup integration fixture moves deadlines and lease timestamps in disposable MySQL to simulate a stopped worker, a crashed claim and retries without changing the system clock. The browser fixture simulates a full slot and verifies a capacity increase. These are synthetic tests. The [checkout tests](checkout.md) cover payment races and the exact expiry boundary.

On the small integration database, EXPLAIN used the cooperative/start index for future slots and the cooperative prefix of the primary key with filesort for the combined due/expired lease query. Recheck that plan under representative queue load before scaling.

### Interrupted expiry drill

Checkout and release now compare each order line with the sum of its reserved allocations while the order is locked. Empty orders, missing reservations and quantity mismatches abort the transaction. A failed expiry leaves the slot committed and follows the existing retry and exhaustion rules. Investigate the order, batches and allocation history before replay. A disputed batch can still release a valid hold and stays blocked for new purchases.

Run `pnpm test:integration` on Linux with the disposable integration database. The pickup test removes the only active allocation. The basket test removes one part of a split reservation, checks rollback, repairs the fixture and makes the job due with the worker stopped. It then locks the final allocation and waits until the worker holds the final batch lock. The test stops only its own worker child with SIGKILL and checks rollback and lease ownership. It advances the fixture lease deadline, races two replacement workers and runs another pass. Expect one freed pickup, one release movement per allocation at the original cost, unchanged physical inventory, no payment and a preserved basket.

Other hosts exercise the bad data and competing retries without the process interruption. The drill does not time real lease expiry or simulate a database outage. No schema changes are required. If reverting, stop the worker, reconcile inconsistent holds first and roll back both API and worker together. Retain pending jobs and movement history.
