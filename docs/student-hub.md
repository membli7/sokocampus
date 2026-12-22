# Student hub release notes

Open Student hub from the market menu or visit /campus. Use fictional data. The app manifest starts here and includes shortcuts to the board, study room and market. Installation on physical devices remains unverified. Loading the app requires connectivity.

- My planner supports one-off tasks and up to 16 weekly classes in East Africa Time, completion, deletion and one-hour calendar exports. The timer runs while this page is open.
- Study room offers flashcard practice and weighted grade targets. Mastered cards are removed.
- Plans and cards are temporary until the device storage checkbox is enabled. This is browser-wide storage shared across sign-ins. Disable it to erase the saved copy. Do not store sensitive details.
- Campus board uses the current campus BUYER grant for posting, reporting and withdrawing. Registration does not establish university affiliation. Usernames are displayed. STAFF can read the board and resolve flagged posts. A report immediately hides an item pending review. The board supports manual refresh and local search over loaded results. Public replies prefill an editable mention and link to the original post. Choose View discussion to see the original and its replies. Replying to another reply stays in the same discussion. Mention search covers loaded posts only. No real payments or private messaging.

## Verification and rollback

Use the existing setup guide. Run pnpm db:test on isolated databases, then pnpm contract:check, pnpm test:unit, pnpm test:integration, pnpm build and pnpm test:e2e. Both the CampusPost and 202612220002_discussions migrations are required before enabling /api/v1/board. Roll back code first and retain the table. Do not run on a live database.

Initial cloud checks passed the Next webpack production build, 31 Jest tests, Prisma validation, generated client check and Chromium interaction checks at 360 and 1280 pixels with simulated identity and board responses. The isolated web build used a temporary dependency install. The first GitHub Actions run passed Rust unit and MySQL integration stages. Check the latest run for browser and release status.

## Next release gates

1. Recheck the latest branch run before release. Exercise concurrent replies and moderation on a disposable database.
2. Add verified campus membership before a public pilot. Review username privacy, staff grants, report-abuse throttling, retention, blocking and appeals.
3. Add opt-in study circles with explicit access control. Add structured event times and listings, expiry and saved searches.
4. Verify installation on Android and iOS. Plan private offline storage separately. Never cache session, board or purchase responses in a shared cache.
5. Complete accessibility, concurrency, dependency, recovery and operational checks before launch.

## Public discussions · 22 December 2026

GET /api/v1/board?thread=ROOT_UUID returns the original once and pages of newest replies. POST /api/v1/board accepts action reply, key, parentId and message. The server locks the original, verifies campus and active author, inherits its topic and applies the posting limit and retry checks. Old mentions remain standalone posts.

Hiding a root hides its discussion from subsequent ordinary reads. Staff can still resolve flagged replies. Withdrawal clears the withdrawn message and leaves other authors' records intact. Review retention policy before a pilot. Clients need to refresh to see moderation changes. Do not roll back to an older reader with populated parentId fields, as it could show replies to hidden roots. Disable the board during rollback until a compatible reader is available.

Local checks passed the Next production build, schema validation, generated client check, 31 Jest tests and six mobile/desktop browser cases with simulated board responses. The identity integration suite exercises root eligibility, topic ownership, idempotency, moderation and tied timestamps across pages. See the branch workflow for MySQL results.
