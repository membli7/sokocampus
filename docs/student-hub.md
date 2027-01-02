# Student hub release notes

Open Student hub from the market menu or visit /campus. Use fictional data. The app manifest starts here and includes shortcuts to the board, study room and market. Installation on physical devices remains unverified. The first visit and full hub require connectivity. A public practice quiz can load offline after setup.

- My planner supports one-off tasks and up to 16 weekly classes in East Africa Time, optional durations, completion, deletion and calendar exports. The timer runs while this page is open.
- Study room offers personal flashcards, practice with saved campus posts and weighted grade targets. Mastering a personal card removes it from the local queue.
- Plans and personal cards are temporary until the device storage checkbox is enabled. Signed-in copies are separated by account in the app. Guests can keep work through reloads in one tab. Disable the checkbox to erase the selected copy. Do not store sensitive details.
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

Under Campus board choose Events and enter a start time in East Africa Time. Study posts can also have a start time. Choose Upcoming events to see visible scheduled posts in start order. Save a post, open its discussion or use Add to planner to review the prefilled date and title before saving. The planner entry is a personal copy. New single entries can check for changes on request as described below. Add a duration locally to include an end time in the calendar export. Refresh the board for current visibility and times.

The publish command accepts eventAt as a canonical UTC minute on Events and Study roots. The API keeps compatibility with undated announcements. Past times, invalid dates, seconds, replies and other topics cannot schedule an activity. GET /api/v1/board?view=upcoming checks the database clock and the same membership, block, verification and moderation rules as the feed. Started events leave Upcoming but remain in normal board history until withdrawn or hidden.

Apply 202612260001_campus_events after the bookmark migration, then regenerate Prisma. Existing posts remain undated. To roll back, stop scheduled publishing and revert the client and API together, retaining the additive column. Older readers omit start times.

Local verification passed the production web build, Prisma validation, contract check, 33 Jest tests and ten phone and desktop browser cases with simulated responses. The new tests include a UTC date boundary and a browser in a different time zone. The cloud integration suite checks the real database clock, replay, blocked authors, removal and pagination with tied starts. Check the latest branch workflow for the result. See the event update below for cancellation handling.

## Changes to scheduled activities · 26 December 2026

On your own future Study or Events post, open **Manage event**. Choose a different start in East Africa Time or confirm **Cancel event**. Cancellation is permanent. Readers can still see the cancellation and discussion on the board and in saved posts while the post remains visible. Upcoming events omits cancellations. Refresh to see recent edits.

**Add to planner** keeps a link on a new one-off copy if you keep the original time. You can change the title. **Check event** looks up the discussion under your current account and shows a changed time, cancellation or unavailability. **Use board time** changes only the start after you review it, keeping your duration and warning about overlaps with incomplete plans. A cancellation never deletes your notes. Recurring copies, entries made with an adjusted time and older copies have no link. There is no background polling or notification. Recheck before travelling and update external calendars separately.

The link is a post ID stored with the planner item. The planner is tab-local by default. Anyone sharing the browser profile can read items saved on the device, including titles and links. A check sends the ID, never the private planner title or completion state. The board applies its usual membership, visibility and blocking rules.

Apply 202612260002_event_changes after 202612260001_campus_events and regenerate Prisma before updating the API and client. Existing posts start at revision zero. Both commands compare the revision under a row lock and check the database clock. A stale writer must refresh. Keep the added columns on rollback. Older clients could show a cancelled activity as current, so suspend event listings until compatible readers are restored if rolling back.

Local checks passed the production Next build, Prisma validation and generation, generated contract check, 33 Jest tests and 14 hub browser cases on desktop and mobile with simulated responses. GitHub's branch workflow runs the Rust and MySQL tests including competing organiser sessions, retries, unauthorised changes and saved post visibility. Verify its result before release. Next steps include checking installed app refresh on real phones, handling event duration and testing opt-in change alerts with access revocation.

## Private event updates · 26 December 2026

1. Open **Campus board** and choose **Save post** on a scheduled Study or Events post. Your bookmark follows the event from its current revision. Saving an event and adding a personal planner copy are separate actions.
2. Open **Event updates** from the board or Saved posts. Choose **Refresh** to check again. The list shows the latest unread change per visible saved activity, in original post order. A cancellation replaces earlier time changes. There is no background polling, email or push notification.
3. Choose **Mark as read** to clear just that revision across your sessions. A later change returns to the list. Removing the bookmark stops tracking. Acknowledgement keeps the bookmark and leaves your planner alone. Use **Check event** on a linked planner entry to review a changed time.

The buyer-only GET `/api/v1/board?view=eventUpdates` filters by the current account, active membership, verification mode, blocks and visibility before pagination. A block or moderation decision hides the update on the next read. Regaining access can reveal a still-unread change. Opening the list never acknowledges a change. The `readEvent` command locks the visible post, compares its revision and updates only the caller's bookmark. Retry keys protect against duplicate writes. The new client also passes the displayed revision on save. Legacy saves start at the database revision at save time. Duplicate saves preserve pending changes.

Apply `202612260003_saved_event_updates` after the event changes migration and regenerate Prisma before updating the API and web app. Existing bookmarks start at zero, so a previously changed event may appear once. On rollback revert web and API together and retain the column. Writes from the previous API may leave new bookmarks at zero. Review any extra unread entries when upgrading again.

Local verification passed Prisma validation and generation, generated contract comparison, the production web build, 33 JavaScript unit tests and 16 hub browser cases with simulated responses. Inspected the change and cancellation cards at 360 and 1440 pixels. The lockfile audit reported zero advisories for 474 JavaScript dependencies. The GitHub branch suite covers independent accounts, retries, stale screens, blocked and moderated posts, strict membership, pagination and removal against MySQL. Check the run for the exact commit before release. Next, exercise this workflow with two signed-in installed apps on physical devices, including access revocation between refreshes.

## Topic browsing and listing closure · 26 December 2026

Open **Campus board → Browse board** and choose Study, Events, Gigs, Exchange or Lost & found. Topic browsing checks the full visible board before paging, newest original posts first. **Load more** retains the topic. Started and cancelled activities drop out, while undated announcements remain. **Search loaded posts** still filters only entries on the device. Use **Start a post** to compose in the selected topic or **Resume draft** to return to an existing draft. **All posts and replies** restores the general feed.

For a filled gig, completed exchange or resolved lost item, the author can choose **Close listing** and confirm. Closure is permanent. It removes the listing from topic browsing and prevents new replies. The post and previous replies remain visible and reportable in the general feed, saved posts and discussion, subject to blocking, membership and moderation. **Withdraw** remains a separate action. Closure makes no payment, booking or identity claim. No automatic expiry applies, so confirm availability with the author.

The authenticated GET /api/v1/board accepts a single topic with an optional cursor. The API rejects mixed thread, review or view queries. The closeListing command requires the current buyer to own a visible original listing. A conditional update and the reply transaction lock the same root. Retrying a successful command with its original key returns the original result.

Apply 202612260004_board_topics after 202612260003_saved_event_updates and regenerate Prisma before upgrading the API and web client. The migration adds a nullable timestamp and a topic index. Existing listings start open. Keep the column and index during rollback. Older APIs permit replies to closed listings, so suspend board writes until a compatible API is restored.

The local production web build, generated contract check, Prisma validation and generation, 33 JavaScript unit tests and 18 hub browser cases with simulated responses passed. Checked responsive layouts at 360, 720 and 1440 pixels. The JavaScript lockfile audit reported no known advisories across 474 dependencies. The branch workflow runs real MySQL tests for pagination, permissions, concurrent closure and historical replies, plus a two-account browser journey. Review the run for the exact commit. Before a pilot, inspect the query plan on representative campus volumes, verify installed app behaviour on physical devices and decide whether long-running listings need renewal reminders.

## Shared revision cards · 27 December 2026

1. With a fictional student account, open **Campus board**, select Study and check **Share a revision card**. Write a question (up to 180 characters) and answer (up to 400). Use **Publish revision card**. Both sides are visible to the board audience. Personal study cards are never imported into the composer.
2. In another signed-in account, browse Study, select **Save post**, then open **Study room → Practise saved cards**. Try answering before selecting **Show shared answer**. Use **Next card** or **Start over**. Bookmarks follow your account. Practice position is temporary. **End practice** keeps the bookmarks.
3. Choose **Open discussion** to ask for a correction, report a problem, block the author or remove your bookmark. Peer answers are unverified. Avoid sharing personal details, graded work or restricted course material.

Each card is an unscheduled Study root. The post and answer share the normal publishing limits, retry key, verification rules, report process and appeals. Withdrawal clears both fields. GET /api/v1/board?view=savedCards returns one visible saved question per page, newest publication first. For the answer, send the same view with the question ID as thread and no cursor. The server rechecks the bookmark and current audience on each request. Both sides remain readable in the ordinary board and staff review. Previously displayed content cannot be recalled. Practice does not write shared material into browser storage.

Apply 202612270001_study_cards after 202612260004_board_topics and regenerate Prisma before upgrading the API and web client. Existing posts have a null answer. On rollback retain the column and use a compatible API for moderation and withdrawal. Earlier APIs cannot display or clear answers, so pause board writes and review if compatibility is unavailable.

Local checks passed Prisma validation and generation, the contract check, 33 JavaScript unit tests, the production web build and 22 hub browser cases using simulated responses. Inspected the question, answer and discussion at 360 and 1440 pixels and checked for overflow at 200% CSS zoom on a 720-pixel viewport. The JavaScript lockfile audit found no advisories across 474 dependencies. The branch workflow exercises MySQL moderation, cross-session visibility and two signed-in students on phone and desktop layouts. Check the workflow for the exact commit. Next, test installed apps on physical devices, including a revoked session between question and answer, and evaluate study organisation by course.

## Find study material by course · 27 December 2026

1. In **Campus board**, choose Study and enter an optional **Course code** on a post, study session or revision card. Use a public course label, never a student number. Codes contain 2–8 letters, 1–4 digits and an optional final letter. The board displays `csc-101`, `CSC 101` and `CSC101` as `CSC101`.
2. Under **Browse board → Study** or **Upcoming events**, enter a code and select **Apply course**. This filters the full feed before pagination. **Clear** includes untagged posts again. Starting a new Study post from a filtered feed suggests the code. Check it before publishing. **Add to planner** includes the code in the draft title.
3. Save revision cards from multiple courses. In **Study room**, enter a **Practice course** and choose **Practise saved cards**. The filter applies to questions, answers and subsequent cards. End practice and clear the field to include all saved cards.

Labels are self-reported and visible to the post audience. They neither verify enrolment nor restrict who can read a post. The service checks bookmark ownership and post visibility again on answer requests. Course filters are sent as query parameters and kept in component state. Withdrawal clears the post's code. Replies cannot supply a separate code.

Apply 202612270002_study_courses after 202612270001_study_cards and regenerate Prisma before upgrading the API and web client. The nullable column leaves previous posts untagged. Keep the column and index on rollback. Pause board writes if reverting to an API that cannot clear labels on withdrawal.

Local checks passed Prisma validation and generation, the generated contract check, 33 JavaScript unit tests, the production web build and 26 browser cases with simulated responses. Checked the board and practice form at 360 and 1440 pixels and at 200% CSS zoom on a 720-pixel viewport. The JavaScript lockfile audit reported no known advisories across 474 dependencies. Check the branch workflow for the corresponding MySQL tests and two-account browser journey. Before release, verify installed app behaviour on physical devices, review course formats with pilot campuses and inspect query plans for large courses and sparse saved-card collections.

## Check market pickups against classes · 27 December 2026

1. Use a fictional buyer to reserve a pickup and complete a simulated payment. Open **Student hub → My planner**, enter a class starting during the pickup window and choose **Check my pickups**.
2. The planner shows current and future paid pickups plus checked-in orders still awaiting collection. It flags unfinished classes that overlap a pickup, including those already underway when the window opens. Deadlines count from opening until just before closing in Nairobi. Completing or deleting a task updates the comparison locally.
3. Select **Refresh pickups** for a new check. **My orders** opens order history, including earlier windows. After staff confirm collection or the buyer cancels, the next check removes the pickup. A window ending does not release the order. Late collection and missed pickup review still follow the [handover rules](handover.md).

GET /api/v1/pickups takes no parameters. The authenticated buyer and cooperative determine the results. It returns up to 20 paid, packing or ready orders, with checked-in orders first by arrival, then other pickups by start time. The more flag indicates additional results. A disputed batch overrides the preparation label. The response contains the window, preparation status, arrival and window-end flags, and whole minutes since check-in. The client sends no planner entries and never adds this response to device storage or calendar exports. **Hide pickups**, leaving the planner, a tab visibility change or two minutes clear the display. Refresh clears previous results even if access has expired.

No migration is needed. Upgrade the API before the client. A client with the wait display can still read the previous schedule without the new fields. The local production web build, contract check, 34 JavaScript unit tests and 40 browser cases using simulated responses passed. The JavaScript lockfile audit reported no advisories. Inspected 360 and 1440 pixel layouts and repeated the three pickup cases at 200% CSS zoom on a 720-pixel viewport. See the branch workflow for real MySQL isolation tests and the buyer and staff browser journey. Next, check installed phone suspension and screen reader announcements and measure schedule queries with large order histories.

### Checked-in pickups after the window ends · 2 January 2027

With a fictional buyer and staff member in separate sessions, record arrival under **Shop overview → Pickup queue**. Open **Student hub → My planner → Check my pickups** as the buyer. The wait is a snapshot from the database clock. Choose **Refresh pickups** to update it. The planner gives no estimate of remaining time and reveals no other buyer’s position.

At the exact end of the window, a checked-in order stays visible until collection or cancellation. An elapsed window no longer flags timetable clashes. An order without an arrival leaves the planner at the scheduled end and remains available in order history. A stock pause still takes precedence over the preparation status. The API omits exact arrival times, staff and order identifiers, payment details and codes. An invalid wait clears the old display. A rollback to the previous API restores the previous window cutoff without changing any stored records.

Run the checkout integration fixture and the basket and planner-pickups browser specs on disposable data. The integration fixture checks buyer isolation, elapsed minutes, ordering at the 20-item limit and the collection boundary. The browser journey moves the fictional window end into the past while the order is ready. Repeat with physical phones, assistive technology and long order histories before release.

### Board refresh after listing closure · 27 December 2026

[CI run 52148454959](https://github.com/membli7/sokocampus/actions/runs/52148454959) passed the pickup checks but timed out opening a closed listing in Saved posts on desktop. The board now tracks a pending write separately from the read that refreshes the feed. A completed write cannot briefly unlock navigation while a new read is pending. The topic browsing test delays that read, verifies the disabled control and update announcement, then checks the saved discussion is read-only. All 40 local browser cases passed after the change. The delayed case also passed five consecutive runs each at 360 and 1440 pixels. Recheck the full workflow on the latest branch commit.

### Class lengths and timetable clashes · 28 December 2026

1. As a fictional buyer with a simulated paid pickup from 10:00 to 11:00 EAT, go to **Student hub → My planner**. Add a 09:00 studio class on the pickup date, enter 90 minutes and repeat for two weeks. Choose **Check my pickups**. The first class overlaps the pickup by 30 minutes.
2. Choose **Edit duration** on the first class and save 60 minutes. The warning clears without another request. The second class still ends at 10:30. An entry ending exactly when another starts is allowed.
3. Try adding a deadline at 10:15 during the second class. The planner names the first conflicting entry. Cancelling keeps the draft and saves none of the proposed weeks. The same check applies when changing a duration, reopening a completed item or accepting a new board start time. Completed entries are excluded.
4. **Calendar (.ics)** exports each class individually, including its end across midnight. Use 1–1440 whole minutes. Blank or older entries count only at their start and now export without an explicit end. Set 60 minutes to reproduce the old one-hour export. Re-export after changes and check how the target calendar displays deadlines.

Durations are personal estimates. They never change the board post or a reservation. Saving to a personal device is optional. No API, setup or database changes are required. The existing device record accepts an optional minutes field. Rolling back the web client ignores lengths and restores start-only comparisons.

Local checks passed for the Next.js production build, contract drift, formatting and lint on changed code, 37 JavaScript unit tests and 44 browser cases using local or simulated responses. Inspected 360 and 1440 pixel layouts. All five pickup cases also passed at 200% CSS zoom on a 720-pixel viewport. The JavaScript lockfile audit found no advisories. The branch workflow exercises an earlier class with a real test buyer and a disposable MySQL slot. Before release, verify keyboard and screen reader operation on installed phones and import both a deadline and an overnight class into mobile calendars.

## Home screen and offline practice · 28 December 2026

1. Open **Student hub → Get the app** online in the production build on loopback or HTTPS. Follow **Add to home screen**. **Install SokoCampus** appears only when the browser offers a prompt. Dismissing it returns focus to the instructions.
2. Wait for **Offline practice quiz ready** and the question count. Disconnect and open the hub again. Choose a topic and use Enter or touch to reveal answers. Reconnect and choose **Try online** at the top or **Retry Student hub** at the bottom. The quiz saves no progress.
3. On a shared device, disable **Save on this device** before signing out while connected. The browser copy is unencrypted.

The production client registers /study-worker.js for /campus. Only failed network GET navigations to the exact hub path without a query receive the embedded quiz. Board and study shortcuts also open this quiz offline. HTTP errors pass through. The worker never stores responses, reads device plans, queues actions or handles API calls. Accounts, orders, market shortcuts and live discussions require connectivity. No database migration or new dependency is needed.

For rollback, restore the previous client and worker together at the same URLs. To retire offline support, keep the worker URL available with a replacement that unregisters its own registration on activation, remove registration from the client and reopen online. Deleting the file alone can leave the previous worker active. Avoid clearing unrelated storage.

Local production build, contract check, changed-file formatting and lint, 37 unit tests and 54 browser cases passed. The lockfile audit reported no advisories. Checked 360 and 1440 pixel Chromium layouts, plus the installation and quiz screens at 390, 768 and 200% CSS zoom on a 720-pixel viewport. Browser tests use simulated install events and actual network disconnection in Playwright, including removal and restoration of a worker. The account test in CI checks sign-out with the test API before offline launch and reconnection. Still verify real iOS and Android installation, screen reader announcements and replacement of a previous app version on physical phones.

## Updating offline practice · 1 January 2027

Students can practise 12 public questions across everyday maths, research skills, computing and campus business. Topic links move keyboard focus to the relevant heading. **Back to topics** returns focus to the menu.

The hub checks the worker scope and script URL, waits for activation and asks the active worker for the question count over a private message port. Only the count comes back. A failed check or ten-second timeout offers **Retry offline setup** without reloading the planner. If service workers are unavailable, the connected hub still works. Readiness applies to this browser profile at the time of the check. Recheck online after switching profiles or clearing site storage.

An updated quiz activates immediately because it contains only a standalone public document and shares no cached application state. Revisit this decision before adding any cached assets or changing the request boundary. To verify an upgrade, leave a fictional unsaved planner draft in one controlled window. Open the new build online in another window, check the count, disconnect and launch the hub again. Check the new questions, the original draft in its original window and the absence of any draft in the offline document.

Chromium regression tests replace the worker using two script URLs with the same payload. They also simulate a stale count at an unchanged URL and verify keyboard retry after an invalid reply. A separate axe scan with all answers expanded reported no violations for the selected WCAG A and AA rules at 390 and 768 pixels and at 200% CSS zoom on a 720-pixel viewport. Only the scan allowed script injection.

In a local upgrade trial, a loopback proxy switched between production builds at one origin, keeping the same worker URL. With the previous three-question worker from `79f51b6`, the first attempt timed out because registration returned the old worker before the browser started its update. The hub now explicitly awaits the existing registration's update check before asking for the count. At 360 and 1440 pixels, each trial showed three questions offline before the switch, confirmed 12 online after the switch and opened 12 offline. Each original tab saw one controller change and kept its draft. Repeat this upgrade and check screen reader announcements on installed phones before release.

## Session changes on a shared device · 28 December 2026

1. Sign in as a fictional buyer. Open **Student hub → Campus board** in one tab and prepare a reply without posting it. Open **Campus market → Account → Sign out** in a second tab in the same browser profile.
2. The first tab replaces the previous view with **Your session changed**. The reply is discarded. **Reload this tab** opens the current session. This also applies to market, order and shop views. A successful sign-in or password change likewise closes old views in other listening tabs, including unsaved drafts.
3. With a signed-in draft open, switch away, disconnect and return. The app hides the view until it can confirm access. Reconnect and select **Retry session check**. A matching session restores the draft and focus. A different account, session or role set requires a fresh page. Reloading discards unsaved work.

Tabs send only a change notice over BroadcastChannel or a temporary storage marker. There is no account data in the notice. Signed-in tabs check the existing identity endpoint on return to the foreground and on restoration from browser history. No continuous polling or automatic replay of writes occurs. Restricted browsers may miss notices until resume. Remote revocation may leave a continuously visible tab showing its last view until revalidation. Permissions remain enforced by the server. Disable **Save on this device** before handing over a shared browser.

No schema or API changes. Roll back the web client to remove these notices and resume checks. Local production build, contract comparison, changed-file formatting and lint, 37 JavaScript unit tests and 66 browser cases passed. The JavaScript lockfile audit reported no advisories. Playwright covers both notification methods, interrupted checks, focus recovery, session replacement and delayed responses. Checked 360, 390, 768 and 1440 pixel layouts and 200% CSS zoom on a 720-pixel viewport. CI also runs the password and sign-out journey against the test API with a second tab. Next, verify suspended tabs on installed phones, browser storage restrictions and assistive technology. Live Google sign-in remains unverified.

## Separate personal plans and cards by account · 28 December 2026

1. As a fictional buyer, go to **Student hub → My planner**, add a class and enable **Save on this device**. Add a personal card in **Study room**. Reload to check both. Sign out and use a second buyer on the same browser. The second buyer starts with independent plans, cards and storage preference. Switch back to see the first copy.
2. To remove a copy, disable the checkbox and confirm. The tab keeps work in memory until closed or reloaded. If a different tab already changed or removed the copy, a stale save is refused. Copy any unsaved drafts before reloading. The comparison cannot guarantee atomic writes when two tabs save simultaneously.
3. Visitors may choose **Keep on reload in this tab**. This uses session storage. Browsers can duplicate or restore tabs, so clear it before sharing. If the identity service is unavailable, the hub leaves all saved copies closed and allows temporary work. Copy new drafts before retrying via reload.

The authenticated identity response includes an optional deviceScope derived from the campus and immutable account ID. The value selects a local storage key and grants no permissions. No plan or personal card content is uploaded. The copies are unencrypted and accessible to anyone with browser storage access. Avoid shared profiles for sensitive material. The older soko.personal.v1 record has no owner. It remains untouched with a notice and is never opened or automatically assigned to a new account.

No database migration is required. Update the API before the client. Missing scopes on signed-in profiles disable persistence. If the API is rolled back, retain this client to avoid reopening the old shared record. Next, evaluate owner-verified recovery of legacy copies and encrypted storage on shared devices.

Local verification passed the Next.js production build, generated client check, changed JavaScript formatting and lint, 40 JavaScript unit tests and 72 browser cases. The lockfile audit reported no advisories. Checked account switching at 360, 390, 768 and 1440 pixels and 200% CSS zoom at 720 pixels. The CI suite adds separate authenticated MySQL buyer sessions, password changes and revocation checks. Physical phone storage and recovery still need verification.

## Follow replies to your discussions · 28 December 2026

1. Sign in as a fictional buyer and publish a Study question under **Student hub → Campus board**. In another test account, open the discussion and reply publicly. No mention is required.
2. As the author, choose **Replies to my posts**. Each response appears with up to 120 characters of your original post. Search the loaded replies and previews, use **Load more** for older responses or **Refresh** to start again. **View discussion** opens the public thread. **Back to replies** fetches the newest page again.
3. Block the respondent and refresh in a second author session. Check that the reply is absent. Unblock them to restore eligible replies. Withdrawing the original or moderating a reply out of view also removes it on the next fetch. Closed listings retain read-only discussion history.

GET /api/v1/board?view=replies derives ownership from the signed-in buyer. Each request applies the board audience rules to replies and originals, excluding self-replies. Results use descending creation time and ID, 20 per page. The list is personal but the underlying posts remain public to eligible board readers. The view has no push notifications or read tracking. Previously loaded content can remain on screen until refreshed. No database migration or new configuration is needed. Update the API before the web client and reverse that order for rollback.

Local checks passed the Next.js production build, client contract comparison, changed JavaScript formatting and lint, 40 unit tests and 76 browser cases. The JavaScript dependency audit reported no advisories. Inspected Chromium at widths 360, 390, 768 and 1440 and at 200% CSS zoom on a 720-pixel viewport. CI adds Rust, disposable MySQL integration tests and a two-account browser journey from revision card practice to a public reply. Next, review query performance with a large fictional board and verify keyboard and screen reader navigation on installed phones.

## Find and manage your board activity · 29 December 2026

1. Sign in as a fictional student with the buyer role. Publish an Exchange listing and reply to a classmate's post. Open **Student hub → Campus board → My posts**. Choose a topic to search your full visible history by category. Text search covers only the loaded pages.
2. Choose **View discussion** on a reply. **Back to my posts** reloads the first page for the selected topic. The public board keeps its own topic filter. **Close listing** stops new replies and keeps the discussion readable. Closed listings and cancelled events remain in your history while visible.
3. Try **Withdraw** and cancel the confirmation. Withdrawing a reply clears that reply. Withdrawing an original post removes the discussion from board readers' view. Either action ends any appeal for that item. To review moderation outcomes, use **My decisions**.
4. In a second fictional account, verify that the first account's posts are absent from **My posts** even if bookmarked. The posts themselves remain public to eligible board readers. The personal view is not a data export. It omits unavailable discussions and does not automatically refresh when another session changes a post.

GET /api/v1/board?view=mine derives the author from the authenticated session. Optional topic filtering happens before pagination, which uses descending creation time and ID with 20 results per page. The same audience and verified membership rules apply as for other personal board views. No schema or configuration change is needed. Upgrade the API before the client and roll back the client first.

Local verification covered the production web build, generated contract, changed JavaScript formatting and lint, 40 JavaScript unit tests and 80 browser cases. The lockfile audit found no advisories. Checked keyboard navigation, withdrawal confirmation and responsive layouts at 360, 390, 768 and 1440 pixels plus 200% CSS zoom at 720 pixels. CI covers separate authenticated accounts, real MySQL pagination and moderation, and a saved listing across student sessions. Next, check query plans with high-volume author histories and run screen reader and installed-phone checks.

## Private revision list · 29 December 2026

1. As a fictional buyer, save a classmate's shared Study card from **Campus board**. In **Study room → Saved revision cards**, optionally enter its course code. Choose **Practise saved cards**, **Show shared answer**, then **Mark for review**.
2. In another session of the same account, tick **Only cards marked for review** and start practice. Answers stay hidden until requested. Revealing an answer rechecks the bookmark, review mark, course and current board access. **Remove from review** keeps the bookmark and advances to the next marked question when available. **Next card** skips without clearing the mark.
3. Try a different buyer who saved the same question. Their mark is independent. The author and moderators cannot see other learners' marks through board views. Unsaving or clearing bookmarks also removes the corresponding marks. Blocking or moderation hides inaccessible cards from the next request. An open session does not receive live changes. If a write is interrupted, restart practice to confirm the result.

The only new stored value is a Boolean on the learner's existing CampusBookmark. No study answers, grades or personal device cards are copied into the review list. The authenticated board accepts markCard and unmarkCard on saved visible Study cards. The reviewCards view applies the marker and optional course before pagination. Both practice views return needsReview only for the current buyer.

For a disposable test environment, apply 202612290001_card_review with pnpm db:test before starting the updated API and web client. Existing bookmarks default to unmarked. Roll back the web client first, then the API. Leave the additive column in place so learners keep their choices.

Local checks passed Prisma validation and generation, contract comparison, changed JavaScript formatting and lint, 40 unit tests, 84 browser cases and the Next.js production build. The JavaScript lockfile audit returned no advisories. Inspected fictional cards at 360, 390, 768 and 1440 pixels and 200% CSS zoom at 720 pixels. GitHub Actions runs the migration and drift checks in disposable MySQL, plus replay, cross-account, moderation, course paging and two-student browser tests. Next, rehearse the upgrade against a populated copy of the previous schema and verify installed-phone and screen reader behaviour.

## Private unread replies · 30 December 2026

In **Student hub → Campus board → Replies to my posts**, tick **Unread only** to see incoming replies you have yet to mark. New and existing replies start unread. **View discussion** leaves their status alone. **Mark as read** removes a reply from the filtered list. Untick the filter to find it again and choose **Mark as unread** for later. Refresh on another signed-in device to pick up changes. There are no push alerts or public read receipts.

The private `replies` and `unreadReplies` views return `replyRead` only to the student who started the discussion. The API filters before pagination, newest first. It rechecks the original, reply, membership, blocks and visibility for `readReply` and `unreadReply`. Both commands require a buyer session, CSRF protection, an idempotency key and the reply ID. A stale retry returns the original outcome. Each fresh command sets an explicit state. Closed listings retain their reply history. A hidden reply can retain its private mark until it becomes visible again or the record is deleted.

Apply `202612300001_reply_reads` with `pnpm db:test` on disposable databases before starting the updated API and web client. The new table stores only membership and reply references. Roll back the client first and the API second. Keep the table to preserve student choices. The [restore drill](recovery.md) checks an existing reply through upgrade and a private mark through restore.

Local checks passed schema validation, client generation, API contract comparison, changed JS formatting and lint, 43 JavaScript unit tests, the production web build and six focused browser cases. Inspected fictional phone and desktop layouts at 360 and 1440 pixels. The lockfile audit reported no advisories. CI exercises the real API, separate accounts, replays, moderation, pagination and a two-student revision discussion. Next, verify installed-phone screen reader behaviour and query performance on long discussions.

## Private gig tracker · 30 December 2026

In **Campus board**, browse **Gigs** and save another student's listing. Open **Gig tracker** from the board or **Saved posts**. Use **Open · not applied** to find work to follow up on. **Add to planner** still makes a separate device-local plan. After applying elsewhere, choose **Mark as applied**. This records a private reminder only. It sends no application, message or payment. Use **Undo applied mark** to correct mistakes. Refresh on a second signed-in device to pick up changes.

**All saved gigs** and **Applied** retain closed listings so a student can record an earlier application. A block, membership change or moderation decision can hide a listing. Unsaving or clearing bookmarks deletes the corresponding marks, including hidden marks when clearing all. Saving again starts unmarked. A separate planner copy must be removed on that device.

The API restricts `savedGigs`, `openGigs` and `appliedGigs` to buyer accounts, checks the current audience and filters before pagination. Only those views expose the caller's `gigApplied` flag. The API accepts `markApplied` and `unmarkApplied` with a post ID and idempotency key. It checks bookmark ownership, topic and visibility under lock. There is no list of applicants for posters or staff.

For disposable testing apply `202612300002_gig_tracker` with `pnpm db:test` before starting the new API and client. The [recovery drill](recovery.md) checks existing bookmarks default to false and that a mark survives restore for its owner. To roll back, revert the client first and API second. Leave the additive column in place to preserve marks.

Local checks passed Prisma validation and generation, contract comparison, changed JS formatting and lint, 44 JS unit tests, the production web build and both targeted Playwright cases with synthetic API responses. Inspected the rendered tracker at 360 and 1440 pixels. The lockfile audit reported no advisories. Verify real account isolation, MySQL migration and restore, Rust tests and the full browser suite in the branch workflow. Before release, check installed app keyboard and screen reader feedback, especially after the last item leaves a filtered list.

## Saved event schedule · 30 December 2026

1. Sign in as a fictional buyer. In **Campus board → Upcoming events**, save a future event and a scheduled Study post. Tick **Saved events only** or use **Saved posts → Saved upcoming events**. The next start appears first in East Africa Time. Try a course code and **View discussion → Back to upcoming events** to return to the same filter.
2. Open the list from another session of the same account. A different student who has saved nothing should see an empty list. After the organiser moves an event, refresh to see the new order. Cancelled, started, hidden and blocked posts drop out. Opening this view does not acknowledge changes in **Event updates**.
3. In **My planner**, add a 60-minute class at 10:00 EAT on the day of a 10:30 session. Both upcoming views flag the conflict. A class ending exactly at the start, a completed task and the session’s own linked copy do not trigger it. A deadline at the exact start does. Board posts provide no duration, so the check only covers the start instant.
4. Use **Add to planner** once, keeping the start time. Return to the schedule. **Open my planner** replaces the add button while that linked entry is unfinished. If times differ, use **Check event** in the planner before accepting a change. Removing a bookmark leaves the planner copy intact.

The server filters `GET /api/v1/board?view=savedUpcoming` by the authenticated buyer’s bookmarks, visibility, optional course and current time before paging by start and ID. Only course and cursor can accompany this view. The response is uncached. Planner comparisons run locally. No task titles or times are sent for this check. The header shows the next private task only on the planner tab. Refresh after schedule changes because pages are live queries, not a fixed snapshot.

No migration is required. Use the updated API before the web client and revert the client first on rollback. Local checks passed Prisma validation, the API contract, changed web and test file formatting and lint, 46 JS unit cases, the production web build and the two synthetic schedule journeys in Chromium. The lockfile audit reported no advisories. Inspected screenshots at 360 and 1440 pixels using a browser set to Los Angeles time. Check the branch workflow for real session and MySQL tests. Physical phone installation, 200% zoom and screen reader review still need release evidence.

## Public mentions and private read marks · 30 December 2026

1. With fictional buyer accounts, publish a Study post or reply containing a standalone handle like **@learner-a**. Sign in as that student and open **Campus board → My mentions**. Posts are public to their normal audience. The inbox and read flags are private. Refresh to check for new mentions. No email, push or direct message is sent.
2. Tick **Unread only**, open a discussion and choose **Back to mentions**. Opening it leaves the mark alone. **Mark as read** removes it from the unread list across sessions. Untick the filter to undo the mark. Replies to your own posts have independent read marks even if they also tag you.
3. Block the author or the original poster, then refresh. Hidden discussions disappear. Unblocking restores eligible earlier entries. Posts made during a block do not create a mention for the blocked pair. Reporting, saving and planner actions use the existing board controls.

The publishing transaction resolves whole handles in the message once, ignoring ASCII case and duplicates. Use whitespace between handles. Email addresses, longer usernames, self-tags, revision answers and unknown accounts do not generate a match for the intended student. Only active campus buyers who meet the verification policy qualify. The author receives the post ID without recipient information. The new table stores recipient membership, post reference and read state. Withdrawal removes that post's mention records. A moderator can hide a post and the existing appeal path can restore visibility.

The uncached buyer views `mentions` and `unreadMentions` accept only an optional cursor. The server checks current membership, blocks, author and root visibility before paging. Only these views project `mentionRead`. The commands `readMention` and `unreadMention` take a post ID and idempotency key and use the signed-in recipient. No historical backfill is attempted because a username may have changed owners. Use **Search loaded posts** on the board for earlier text.

On disposable databases, run `pnpm db:test` for migration `202612300003_board_mentions` before starting the updated API and client. Roll back the web client first, then the API, retaining the table. Posts published by an older API will not populate it. The [recovery drill](recovery.md) verifies an empty migration and separate learner marks after restore.

Local verification passed Prisma validation and generation, API contract comparison, changed JS formatting and lint, 46 JS unit tests, the production web build and 92 browser checks including eight focused on replies and mentions. Inspected the synthetic inbox at 360 and 1440 pixels. The lockfile audit reported zero advisories. Check the matching branch CI for Rust, MySQL, recovery and authenticated browser evidence. Before release, validate with installed phones and assistive technology and measure high-volume mention traffic on disposable data.

## Unread activity · 31 December 2026

On **Campus board → Unread activity**, a student can review public mentions, replies to their own posts and changes to saved events. Each visible post appears once, newest publication first. An older event that changed today can be further down. Use **Event updates** to see just schedule changes. Use **Load more** before searching older posts.

1. Sign in as a student on two test devices. Ask a second synthetic account to reply with the first account’s handle. Open the discussion and return with **Back to activity**. Both alerts should remain.
2. Mark only the mention as read. Refresh on the second device and check that the reply remains. After marking the reply, undo in **Replies to my posts**. Mentions have their own undo in **My mentions**.
3. Save a scheduled event and change or cancel it as its author. Mark the update as read and verify the bookmark remains. A stale revision must require a refresh. Report and block controls remain available.

The uncached buyer view `activity` accepts an optional topic and cursor. It groups the caller’s unread reasons by post before the 20-post page limit and applies the board’s current audience checks. Only this response includes `pendingMention`, `pendingReply` and `pendingEvent`. The existing read commands keep their own authorization and idempotency checks. No combined read mark, new data store or background notification service is involved.

Use the existing mentions migration on isolated databases. Update the API before the client and roll the client back first if necessary. No new migration is needed. Verify the [recovery drill](recovery.md) against the matching server version. Before sign-off, measure query latency with large synthetic histories and check focus, read confirmation and account switching on installed phones with screen readers.

### Filter unread activity by topic

Open **Campus board → Unread activity** and choose **Study**, **Events**, **Gigs**, **Exchange** or **Lost & found**. The server filters your entire unread list before taking a page. Study sessions stay under Study even when their times change. Cancelled events and closed discussions stay visible while you have access and an unread alert. **Search loaded posts** narrows just the pages already on screen.

**Back to activity** rechecks the first page of the selected topic. Switching topics clears the search and starts a new page without marking anything read. Opening the inbox from the board starts at **All topics** and leaves the public board filter intact. A topic with no results says which topic is empty.

The optional `topic` on `GET /api/v1/board?view=activity` uses the existing board vocabulary. Keep the same topic with each returned cursor. Use the API update before the web client and revert the client first if needed. No schema changes or new storage.

### Reproduce the inbox load check

In a disposable checkout, follow the [integration setup](reservation-load.md#reproduce) through `pnpm compile`. Run the following from the repository root with no other process writing to the test database.

```sh
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/integration/board.test.js -t 'concurrent activity pages'
```

The test creates eight independent student sessions and one author on loopback MySQL. All 1,000 fictional posts share one timestamp, forcing the ID tie-breaker on every page. The test seeds 8,000 mentions and 1,600 event bookmarks with differing read states. Each student pages through the whole inbox, then through each of the five topics. Every page must match the expected ordered IDs, topic, saved status, individual unread flags, cursor and no-store policy.

The two `activity-baseline` records give request counts, elapsed milliseconds and nearest-rank p95 round-trip time. Timing excludes fixture setup and includes local HTTP and response parsing. The phases differ in page counts and run in fixed order. Use them to track repeated runs of the same workload. This short read test cannot establish sustained capacity or mobile network performance. The test deletes its posts and dependent marks. Fictional accounts and sessions remain in the disposable database.

## Review event changes in the planner · 31 December 2026

1. As a fictional student, save a scheduled Study or Events post, then add a one-off planner entry at the advertised time. Rename the entry and add a duration. Have the fictional organiser reschedule the event from another session.
2. Open **Campus board → Unread activity** or **Event updates**. A changed time is flagged on the post. **Open my planner** takes keyboard focus to **Check event** on the unfinished local entry. The board compares times on this device. It shows neither the personal label nor the title of a conflicting task. Completed entries are ignored.
3. Choose **Check event**. Before accepting the proposal, move the event again as the organiser. **Use board time** fetches the current discussion under the student's session. If either revision or time changed, the planner keeps the previous time and asks the student to review the latest proposal. A cancellation, hidden event, failed check or changed entry must leave the local time alone. A cancelled event still links to the copy without warning about a clash.
4. Accept the latest proposal. Check that the local label and duration survive and any overlap requires confirmation. The separate bookmark alert stays unread until explicitly acknowledged. Export again to update an external calendar.

Opening the planner uses a local task reference in memory and the ordinary `#planner` route. A check sends the board discussion ID only. No private planner data is synced. The version check covers the latest server response. An organiser can still change a time after that response. Refresh the board before travelling.

This web change needs the existing event revision field and no schema or storage migration. Roll back the client independently if needed. Test the two-session flow on a disposable database with `pnpm test:e2e`. The schedule spec uses independent organiser and student sessions, and the hub spec simulates delayed reads, a move back to the same time, lost access and cancellation.

## Saved courses · 31 December 2026

1. Sign in as a fictional student and save a revision card tagged CSC101 on the campus board. Open **Study room → Saved revision cards → Show my courses**. Choose **Practise all** next to CSC101 and reveal the answer. Mark the card for review.
2. Open the list again from another signed-in session for the same student. Choose **Review marked** next to CSC101 to practise just those cards. A second student saving the same card should see their own counts and marks.
3. Hide and reopen the list to refresh it. Block the author or remove the card as a moderator and confirm it no longer contributes to the counts. Starting practice checks access again, even if the suggestion is still on screen.

The buyer-only board view `cardCourses` returns up to 12 course codes with saved and marked counts. It ranks by most marked, then most saved, then course code alphabetically. It counts only the caller's currently visible saved revision cards with course codes. It applies the same verification and block rules as practice and returns no authors, post IDs, questions or answers. Counts are fetched on request and discarded when practice starts. For another course enter its code manually. Leave the field blank to include unlabelled cards too.

No migration is needed. Roll out the API before the client and revert the client first if needed. Manual practice remains usable when the summary request fails. Use the board integration tests on disposable MySQL to check isolation, exclusions and ranking. Run the study-cards and card-review browser specs for the two-student journey, keyboard controls, failures and narrow layouts. Verify the restored counts in the [recovery drill](recovery.md). Check the installed app with a screen reader and measure the query with large bookmark sets before release.

## Returning to a shared window · 1 January 2027

Two browser windows can stay visible side by side. A signed-in window now checks the session on window focus, including when the browser sends no visibility change. Moving between controls in the same window does not trigger a check. A new check supersedes an earlier pending identity read. The previous view stays hidden while access is uncertain.

1. With a fictional buyer in **Campus board**, start a reply. Switch windows and return without changing accounts. Check that the draft and keyboard focus return after verification. Repeat offline, then reconnect and use **Retry session check**.
2. In **Study room**, open **Show my courses**. Replace the session in a disposable browser profile and return. Confirm **Your session changed** receives focus and the previous course list disappears. Use **Reload this tab** to open the new account.
3. In **My orders**, reveal a simulated collection code. Switch windows. In **My planner**, check pickups and repeat. Losing window focus now clears the code and the planner pickup list and cancels their pending reads. Returning requires an explicit request to see them again. The receipt itself remains open.

This is not a screen lock. Other content can remain visible in an inactive window. Sign out before handing over a device. A continuously focused page still depends on session notices or another access check to detect remote revocation. Returning can trigger both visibility and focus events, so the API may receive two identity reads. No write is replayed.

Run the session-boundary, receipt-privacy, planner-pickups and study-cards Playwright specs on disposable data. The last uses two real test sessions. Window events are simulated. Verify actual split-screen switching, mobile suspension, keyboard and screen reader behaviour on devices before release. This change uses the existing identity endpoint and needs no migration. Reverting the web change restores the previous tab-only behaviour and reopens the window-switch gap.

## Mixed study and inbox load · 1 January 2027

Practice queries for saved and marked cards now omit the answer column from the database result until a student requests a specific card. MySQL still checks whether the post has an answer. A reveal requires the student's current bookmark, board access and visibility. The board and discussion views continue to show shared answers to their permitted audience. This reduces the data fetched during practice. It does not make a published answer confidential.

### Repeat the check

Follow the [disposable integration setup](reservation-load.md#reproduce) through `pnpm compile`. Use a single process, the listening Rust API and loopback MySQL database `soko_integration`. Run the following at the repository root.

```sh
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/integration/board.test.js -t 'sustained study and inbox'
```

Eight fictional students each have two authenticated sessions. The test seeds 1,000 shared cards across ten courses and 8,000 bookmarks with distinct review totals. A fictional author mentions all eight students through the board API. Each student completes 60 cycles paced at one per second, updating a review mark and a mention on the same two shared posts. Their other session checks the practice question, filtered activity and all course counts. Every tenth cycle it also retries the previous card command after a newer decision.

Expect 960 new writes, 48 replays and 1,440 reads. An unexpected status, cached read, answer in practice, incorrect mark, unexpected alert, lost bookmark or extra command record fails the test. A successful `study-mixed` log entry gives runtime information, elapsed time, counts and nearest-rank p95 per operation. Timing starts after setup and includes pacing. Individual request measurements include local HTTP and parsing, excluding assertions and pacing. No student content or credentials are needed for the report.

The test removes only its own posts and dependent bookmarks and mentions. Fictional accounts, sessions and command history can remain in the disposable database. Revert the API query independently of the client if needed. No schema migration or data repair is required. Compare repeated runs on equivalent hardware. This one-minute workload does not establish peak campus capacity, mobile latency or long-term reliability. Follow up with longer trials mixing new posts, moderation and event changes alongside study traffic.

## Unread posts in My planner · 1 January 2027

1. Sign in as a fictional student with buyer access. Save a scheduled Study post. In a second session, have the fictional organiser move it.
2. Choose **My planner → Campus board updates → Check unread posts**. With no other alerts, **Study · 1 unread** opens **Unread activity** with the Study filter selected and focus on the heading. The list checks current access again. A post can disappear if it was removed, blocked or read elsewhere.
3. Review the changed time, then mark the event update as read. Return to the planner and request fresh counts. Opening a topic alone leaves all read marks unchanged. A reply that mentions you counts once until both alerts are cleared.

The authenticated board view `activityTopics` takes no extra parameters. It uses the same visibility, membership, verification, block and unread rules as the inbox. The database groups the complete unread set before pagination. Only topic names and positive counts are returned, highest first with ties by topic name. No post text, author or post ID is needed. Counts are a snapshot, requested on demand. Hide them to check again. Switching windows, hiding the tab or leaving the planner clears the display and cancels pending checks. The selected topic stays in memory and the browser address uses only `#board`.

No migration is required. Roll out the API before the web client and roll back the client first. Existing **Campus board → Unread activity** remains available independently. Test on disposable databases with `pnpm test:integration`, `pnpm test:recovery` and `pnpm test:e2e`. The board test compares all five topic totals for eight accounts against 1,000 posts. The schedule browser test follows a real session from planner counts to a rescheduled event. The recovery drill checks the same topic with different alert causes for two learners. Check the keyboard and screen reader flow on installed phones and repeat with larger inboxes before release.

## My opportunities in the planner

1. As a student with buyer access, save a peer’s open gig on the campus board. In **My planner → My opportunities**, choose **Check saved gigs**. Open **Open · not applied** and mark the gig as applied. This records a private reminder. It sends no application or message.
2. In another session for the same student, request fresh counts. **Applied** opens the filtered tracker with keyboard focus on its heading. A closed gig stays in the saved total and retains any application mark. A closed gig without a mark only contributes to the saved total.
3. Check with another account. It should see only its own saved gigs. Blocking in either direction or removing a post excludes it on the next check.

The buyer-only board view `gigSummary` accepts no filters or cursor. One query counts the full visible set across pages using the current session, membership, verification and block rules. It returns three numbers without listing text, authors or identifiers. The planner requests a snapshot on demand and clears it on hide, window blur, visibility changes or leaving the planner. It stores no counts on the device. Opening a filter fetches current listings again. A count can change between requests.

No migration is needed. For a future release, update the API before the client. To roll back, revert the client first. The existing **Campus board → Gig tracker** still works independently. Before release, check the keyboard flow with a screen reader and test switching apps on installed Android and iOS builds using synthetic accounts.
