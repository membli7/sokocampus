# Student hub release notes

Open Student hub from the market menu or visit /campus. Use fictional data. The app manifest starts here and includes shortcuts to the board, study room and market. Installation on physical devices remains unverified. Loading the app requires connectivity.

- My planner supports one-off tasks and up to 16 weekly classes in East Africa Time, completion, deletion and one-hour calendar exports. The timer runs while this page is open.
- Study room offers flashcard practice and weighted grade targets. Mastered cards are removed.
- Plans and cards are temporary until the device storage checkbox is enabled. This is browser-wide storage shared across sign-ins. Disable it to erase the saved copy. Do not store sensitive details.
- Campus board shows public usernames and supports manual refresh and search over loaded results. Replies prefill an editable mention. View discussion opens the original and its replies. Replying to a reply stays in the same discussion. There is no private messaging.

## Campus board moderation

### Access

Choose `SOKO_BOARD_ACCESS=open` (demo default) or `SOKO_BOARD_ACCESS=verified` in the local .env and restart the API through `pnpm dev`. Both require a session, current active campus membership and the relevant role. No anonymous board reads. Registration and Google sign-in grant no verification. A misspelled mode stops startup.

In verified mode a BUYER must have an operator-verified campus membership to use the board. Ordinary feeds and threads exclude unverified authors and their root discussions. STAFF retain read and review access. A staff member also needs independent BUYER eligibility for student actions. Switching modes preserves existing records.

For the disposable demo, an authorised operator can run `pnpm demo soko_demo verify-board buyer` after checking fictional enrolment. Reverse with `pnpm demo soko_demo unverify-board buyer`. These commands audit the operator and subject in IdentityAudit and revoke existing sessions. Sign in again. No student can set this flag through a request. This is manual verification. A real pilot needs a trusted registrar process and a way to check for duplicate enrolments.

### Report, block and appeal

1. In **Student hub → Campus board**, select **Report** on another person's post or reply. Choose a category and send. One account can report an item once, even after dismissal. Three accepted reports per rolling ten minutes per account across sessions, separate from five posts or replies per minute. There is no automatic removal at any report count. The staff queue groups open reports by post, showing counts and categories without reporter identities.
2. **Block** hides the two accounts’ posts and replies from each other on subsequent ordinary requests. A hidden root also hides its discussion. The server checks direct thread access, replies, blocks and reports. **Blocked accounts → Unblock** removes only your own block. Staff review remains available. Blocking cannot redact mentions in other people's text or erase previously loaded copies. Refresh to see changes.
3. In **Review reports**, STAFF can dismiss or remove a reported post with a reason. Previously flagged items stay hidden until reviewed. Removal hides the content and preserves the original for appeal. An author or reporter cannot moderate the item.
4. The author can open **My decisions** to see the reason and appeal a removal once. A different moderator chooses **Reinstate** or **Uphold removal**, with a reason. Reinstatement preserves the original text and remains subject to root visibility. Provide at least two eligible reviewers. **Withdraw** permanently clears the author's message and ends pending review. Old erased posts cannot be recovered.
5. **Audit trail** is staff-only. Each moderation decision, appeal and withdrawal appends the actor, post ID, previous and resulting states, UTC timestamp and reason in the same transaction. No API edits or deletes these entries. Never enter private information in reasons. Hidden text, report records and history persist until a retention policy is implemented. Restrict database access and set retention rules before a real pilot.

### API and rollout

`GET /api/v1/board` accepts a UUID cursor and at most one of `thread=ROOT_UUID`, `review=1`, `view=decisions`, `view=blocked` or `view=audit`. Each page returns up to 20 items and a next cursor. The first thread page includes the root once. Scope is enforced before pagination. Staff can review a reported reply even when its root is hidden.

`POST /api/v1/board` requires the existing same-origin session, X-CSRF and UUID retry key. Use the same key and payload for retries. See the [OpenAPI contract](../packages/client/openapi.json) for exact fields.

| Actions | Input and effect |
| --- | --- |
| publish, reply | Topic and message, or parentId and message. The server inherits the root topic. |
| report | Visible post ID and category. A duplicate returns 409. Exceeding the report limit returns 429. |
| block, unblock | Block by visible post ID. Unblock using the private block ID from the caller's list. |
| remove, restore | Staff hide a pending item or dismiss reports using the post ID and reason. |
| appeal, uphold, reinstate | Post ID and reason. Only the owner appeals. Independent staff resolve. |
| withdraw | The author's own post ID. Irreversible. |

Missing verification or insufficient authority returns 403, inaccessible targets return 404, stale decisions and conflicting retries return 409. The write transaction takes the account lock then the target post lock before recording reports or deciding a case.

Apply migrations through `202612220003_board_moderation` and regenerate Prisma before enabling the new API and UI together. Existing memberships start unverified. Back up before migration. For rollback disable board reads and writes, retain tables and deploy a compatible reader before reopening. Older readers ignore blocks and verification and cannot handle the new states. Never reopen on an older build with populated data.

Run `pnpm db:generate`, `pnpm db:test`, `pnpm contract:check`, `pnpm test:unit`, `pnpm test:integration`, `pnpm build` and `pnpm test:e2e` on isolated databases. The [API regressions](../tests/integration/board.test.js) use fictional accounts, concurrent sessions and both access modes. The [browser journey](../tests/browser/moderation.spec.js) uses four synthetic identities and real API calls at phone and desktop widths.

## Next release gates

1. Check the latest branch workflow and rehearse verification, moderation staffing, retention and recovery before launch. Review username privacy and staff grants.
2. Verify installation on Android and iOS. Plan private offline storage separately. Never cache session, board or purchase responses in a shared cache.
3. Complete accessibility and operational checks. Consider opt-in study circles, structured event times, listing expiry and saved searches separately.

## Saved posts · 22 December 2026

Sign in as a buyer and open Campus board. Choose **Save post** on a listing, event, discussion or reply. **Saved posts** follows the account across sessions. Open the discussion or start a planner draft from that list. The planner still uses the existing device storage choice. Use **Remove from saved** for one item or **Clear saved posts** to remove all bookmarks, including hidden references.

The API accepts save and unsave with a post ID and clearSaved without a target. Every write uses the existing session, CSRF protection and command key. The database stores only account, cooperative and post references. GET /api/v1/board?view=saved uses normal feed visibility and cursor pagination by publication time. Blocks, suspended memberships, verified-only restrictions and hidden roots filter subsequent reads. Restoring access can make an uncleared bookmark visible again. Staff review and audit responses omit bookmark data. Clearing bookmarks leaves the existing command retry history intact.

Apply 202612220004_bookmarks after the moderation migration and regenerate Prisma before starting the API. For rollback, revert the client and API together and retain the additive table. No existing posts or saved device data are migrated.

The local production web build, Prisma validation, generated client check, 32 JavaScript tests and eight browser cases passed with simulated board responses. The branch workflow runs real multi-account tests in tests/integration/board.test.js and tests/browser/moderation.spec.js. Check that workflow before release. Next, verify query performance on a large disposable feed, review retry record retention and check device installation.

## Upcoming events · 26 December 2026

Under Campus board choose Events and enter a start time in East Africa Time. Study posts can also have a start time. Choose Upcoming events to see visible scheduled posts in start order. Save a post, open its discussion or use Add to planner to review the prefilled date and title before saving. The planner entry is a personal copy. New single entries can check for changes on request as described below. Its calendar export uses the existing one-hour duration. Refresh the board for current visibility and times.

The publish command accepts eventAt as a canonical UTC minute on Events and Study roots. The API keeps compatibility with undated announcements. Past times, invalid dates, seconds, replies and other topics cannot schedule an activity. GET /api/v1/board?view=upcoming checks the database clock and the same membership, block, verification and moderation rules as the feed. Started events leave Upcoming but remain in normal board history until withdrawn or hidden.

Apply 202612260001_campus_events after the bookmark migration, then regenerate Prisma. Existing posts remain undated. To roll back, stop scheduled publishing and revert the client and API together, retaining the additive column. Older readers omit start times.

Local verification passed the production web build, Prisma validation, contract check, 33 Jest tests and ten phone and desktop browser cases with simulated responses. The new tests include a UTC date boundary and a browser in a different time zone. The cloud integration suite checks the real database clock, replay, blocked authors, removal and pagination with tied starts. Check the latest branch workflow for the result. See the event update below for cancellation handling.

## Changes to scheduled activities · 26 December 2026

On your own future Study or Events post, open **Manage event**. Choose a different start in East Africa Time or confirm **Cancel event**. Cancellation is permanent. Readers can still see the cancellation and discussion on the board and in saved posts while the post remains visible. Upcoming events omits cancellations. Refresh to see recent edits.

**Add to planner** keeps a link on a new one-off copy if you keep the original time. You can change the title. **Check event** looks up the discussion under your current account and shows a changed time, cancellation or unavailability. **Use board time** changes only the start after you review it, with a warning if another incomplete task starts then. A cancellation never deletes your notes. Recurring copies, entries made with an adjusted time and older copies have no link. There is no background polling or notification. Recheck before travelling and update external calendars separately.

The link is a post ID stored with the planner item. The planner is tab-local by default. Anyone sharing the browser profile can read items saved on the device, including titles and links. A check sends the ID, never the private planner title or completion state. The board applies its usual membership, visibility and blocking rules.

Apply 202612260002_event_changes after 202612260001_campus_events and regenerate Prisma before updating the API and client. Existing posts start at revision zero. Both commands compare the revision under a row lock and check the database clock. A stale writer must refresh. Keep the added columns on rollback. Older clients could show a cancelled activity as current, so suspend event listings until compatible readers are restored if rolling back.

Local checks passed the production Next build, Prisma validation and generation, generated contract check, 33 Jest tests and 14 hub browser cases on desktop and mobile with simulated responses. GitHub's branch workflow runs the Rust and MySQL tests including competing organiser sessions, retries, unauthorised changes and saved post visibility. Verify its result before release. Next steps include checking installed app refresh on real phones, handling event duration and testing opt-in change alerts with access revocation.
