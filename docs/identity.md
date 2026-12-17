# Fictional accounts

Follow [setup](foundation.md), apply all migrations and run `pnpm db:seed:demo`. The seed adds missing accounts without replacing passwords or grants. Only the authorised local operator should have access to the workspace, demo database and generated password in `.local/demo-password`. Keep this password out of screenshots and logs.

Run `pnpm dev`, open http://127.0.0.1:3100 and sign in with one username below. Sign out before changing users. On a phone, open **Menu** for destinations and **Account** for personal actions. Press Escape to close either menu and return focus to its button. To change your password, enter the current and new passwords and sign back in.

| Username | Destination |
| --- | --- |
| buyer | Campus market. Open Account → My orders for the order history placeholder. |
| treasurer | Shop overview |
| staff | Shop overview |

Accounts with a staff or treasurer role open Shop overview by default, including those that also have buyer access. An authorised link to My orders or Shop overview takes precedence at sign-in.

The optional [incoming delivery demo](../README.md#review-incoming-deliveries) adds two inactive source identities without grants for the opening balance and supplier. Neither is a login. The fixture keeps historical procurement links internal. The staff and treasurer accounts may read incoming deliveries. Buyer registration does not grant this access.

## Authentication limits in the local demo

Two browser profiles can use the same local proxy independently. Tabs sharing cookies share one allowance. In a rolling minute the API accepts up to 30 validated identity commands per browser, including separate limits of six registrations and six Google attempts. Logout is exempt. Password sign-in is also limited to six attempts per username across browsers, and password changes to six per signed-in account. Successful attempts count. On HTTP 429, wait a minute before retrying.

The demo API stores up to 10,000 active rate-limit keys. One browser can use several keys for different actions and accounts. At capacity, an attempt requiring a new key receives HTTP 429 (`TRY_LATER`). Existing keys retain their limits. Each key expires one minute after its last accepted attempt, even if no new requests arrive. A refusal by that counter does not extend its lifetime. Shutdown clears all keys and stops the cleanup timer.

The API signs the existing HttpOnly nonce cookie and ignores forwarded address headers. The signing key and counters are local to one API process. Refresh the page after a restart to obtain a new nonce and CSRF value. Clearing cookies starts a new browser allowance while the account limits remain in force. A public deployment would also need traffic controls at a trusted network boundary.

## Buyer registration

Open Sign up in the sign-in panel or visit /signup. Use a fictional username and a unique demo password. After confirmation, sign in from Campus market. Registered accounts persist across restarts and are removed by the disposable reset below.

The identity POST accepts `signup`, username and password with the same origin and CSRF checks as login. Only signed-out visitors may register. The server creates one buyer membership and an audit entry together. Reserved or duplicate names return 409, invalid fields return 400 and excessive attempts return 429. Shop access remains operator-managed.

## Optional Google sign-up and sign-in

Leave `GOOGLE_CLIENT_ID` empty to keep the demo offline. The Google button stays disabled and the page makes no requests to Google. Password registration works independently.

1. In [Google Identity Services setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid), configure a web client with the exact authorised JavaScript origin `http://127.0.0.1:3100` for the default local port. Use test accounts only.
2. Put the public web client ID ending in `.apps.googleusercontent.com` in the root `.env` as `GOOGLE_CLIENT_ID`. No client secret is used. Restart the web and API processes with `pnpm dev`. The browser needs access to Google Identity Services and the API needs access to Google's signing keys.
3. Open /signup and choose Continue with Google. The first successful sign-in creates a buyer. Sign out and return through Campus market to access the same account.

The identity GET supplies the public ID and a browser-bound nonce when configured. POST `action=google` with the Google credential, CSRF header and same-origin cookies. The API checks the signature, issuer, audience, time and nonce before issuing a session. Invalid tokens return 401, disabled configuration returns 503 and throttled attempts return 429. See [Google verification guidance](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

Google accounts use a reserved `google-` username derived from the verified subject. A provider marker and full subject digest occupy the existing password hash field. Local password login, password recovery and self-registration cannot claim these identities. Email addresses are neither stored nor used to link accounts. Operators can suspend access. Demo reset also removes these accounts.

## Local operator

Use a private terminal. Set SOKO_DEMO_PASSWORD through a secure prompt for creation and recovery only. Use 12–128 characters. For example in PowerShell 7 run the relevant command within this block.

```powershell
$env:SOKO_DEMO_PASSWORD = Read-Host -MaskInput "Temporary fictional password"
try {
  pnpm demo soko_demo create helper STAFF
  # For recovery instead of creation use pnpm demo soko_demo recover helper
} finally {
  Remove-Item Env:SOKO_DEMO_PASSWORD
}
```

Replace grants with `pnpm demo soko_demo roles helper STAFF,BUYER`. Suspend with `pnpm demo soko_demo suspend helper` and restore with `pnpm demo soko_demo resume helper`. Changes revoke sessions. The database records the local operator and action in IdentityAudit.

Only on a disposable demo with no records to preserve, run `pnpm demo soko_demo reset --erase-disposable-identities`. This removes sessions, grants, memberships, accounts, empty funds and cooperatives in one transaction. It retains the operator audit trail and refuses to erase journal entries or nonzero balances. After commit it removes the generated seed password and reports the remaining identity counts. Check that all five counts are zero. Leave the database empty unless you explicitly want to recreate fictional users.

## Authorisation boundaries

Resolve identity from a single 64-character lowercase hexadecimal session cookie. Duplicate or malformed session cookies provide no identity. Reads require an active campus membership and current grants. The staff and treasurer grants permit incoming delivery reads independently. Receiving is reserved for staff and pricing for treasurers. New commands must call the role and session checks in `backend/src/server/identity.rs` and `backend/src/server/shop.rs` and scope their queries.

Password changes check the owner before looking up credentials and check the session again under the account lock. Successful changes revoke all sessions for that account. Run the access and architecture unit tests plus the identity and shop integration suites to verify these boundaries.
