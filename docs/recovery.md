# Populated upgrade and restore drill

Run `pnpm test:recovery` from the repository root on a Linux test machine with a local Docker daemon, the pinned Node.js and pnpm versions and the same MySQL image as Compose. Prepare it with `pnpm install --frozen-lockfile`, `pnpm db:generate` and `docker pull mysql:8.4.11` if the image is absent. The drill refuses to pull an image itself. No application server or existing database is needed.

The script creates an isolated container with temporary storage, random credentials and a random loopback port. A private working directory holds copies of the migration runner, schema and financial workflow tests. It supplies its own test environment and never reads an existing database URL or takes a restore target. The dump stays in memory. Normal completion and handled failures remove the container and temporary directory. A hard interruption may require checking for a leftover container on the test machine.

## What the checks mean

1. Apply the migrations through `202612270002_study_courses` and confirm the review column is absent. Run the existing simulated market workflow and slot tests. Insert two fictional learners, their shared revision card, an event with a reply, a report and three bookmarks. One learner has seen event revision 2 of 3.
2. Apply the remaining migrations and check Prisma history and drift. Compare the ordered data dump of unaffected tables before and after. Verify all bookmarks still belong to the right learners, all review marks start off, the event change remains unread and the new reply marks table is empty.
3. Mark the card for one learner and the incoming reply for the other. Dump the upgraded database with a consistent snapshot. Restore into a separate empty database on the same disposable server. Compare table names, exact row counts and a digest of ordered row data, including migration history. Check both private marks, event state and stock again.
4. Replay the seven journal postings in the financial fixture's business order. Check the accounts and running balances at capital, purchase, receipt, prepayment, sale, cost and expense. Require ten boxes on hand, none reserved, KSh 15,000 cash, KSh 2,500 inventory, no advances or deposits and KSh 2,500 operating profit. The existing workflow uses KSh 240 per box plus KSh 400 delivery for the same KSh 10,000 landed cost. This checks the A–E balances, not every original case input.

A successful run prints the populated upgrade result and restored table count. The workflow tests repeated here seed the older database and should not be counted twice as unique tests. Stop release verification on a mismatch. Check the failed phase, correct the migration or fixture and repeat on fresh disposable infrastructure. Never edit an already applied migration. For a review-feature rollback, revert the web client before the API and keep the additive column.

## Limits

This is a small, quiescent fixture. The drill does not measure backup performance, recovery time under load, point-in-time recovery or off-host durability. It never backs up real records or keys. The next exercise should restore onto a separate disposable server and verify authenticated reads with synthetic sessions, then test interrupted worker recovery.
