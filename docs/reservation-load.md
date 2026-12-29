# Concurrent pickup reservations

The [reservation test](../tests/integration/reservation-load.test.js) runs in the serial integration suite. It exercises the listening Rust API and MySQL through ten independent buyer sessions, including cookies, origin checks and CSRF tokens. All users and stock are fictional.

## Reproduce

Use a fresh disposable checkout with the [pinned tools](foundation.md). Only the loopback `soko_integration` database is permitted. Run one test process against it, with no external worker. From the project root run

```sh
pnpm install --frozen-lockfile
pnpm env:init
docker compose up --wait -d mysql
pnpm db:generate
pnpm db:test
pnpm compile
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/integration/reservation-load.test.js
```

Use `pnpm test:integration` for the complete suite including the separate final-unit and final-slot races in `basket.test.js`. The load test deletes its order and stock fixtures by ID. Synthetic accounts, command history and the opening supply fixture can remain. Use a fresh disposable database for a clean repeat. Reverting this check requires no application rollback or schema change.

## Interpret the run

Ten buyers each reserve two boxes at KSh 350 per box in ten synchronized rounds. All select the same 20-place slot. Batches of 15 and 25 boxes cost KSh 250 per box. Each round must reserve 15 from the older batch and five from the newer one. One order must span both. All ten buyers then cancel before the next round.

The integration log records `reservation-baseline` with runtime versions, runner resources and timings. Each request runs from sending the reservation until its HTTP response is read. The 95th fastest of 100 must finish in under 2,000 ms. Total duration includes cancellations and between-wave checks. Sign-in, basket setup and the final history audit are excluded. Unexpected HTTP or transport errors fail the wave before a success summary can be emitted. There are no automatic retries.

The checks require original physical quantities, restored capacity, zero remaining reservations, unchanged fund balances and journal count, correct ownership, one expiry job per order, and one matching reserve and release per allocation. A cancellation must create no payment. The results describe a short loopback workload on a debug API build. Network latency, sustained peak traffic, payment throughput and device performance require separate measurements.
