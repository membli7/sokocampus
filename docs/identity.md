# Fictional accounts

Follow [setup](foundation.md), apply all migrations and run `pnpm db:seed:demo`. The seed adds missing accounts without replacing passwords or grants. Only the authorised local operator should have access to the workspace, demo database and generated password in `.local/demo-password`. Keep this password out of screenshots and logs.

Run `pnpm dev`, open http://127.0.0.1:3100 and sign in with one username below. Sign out before changing users. Use the navigation below the wordmark on a phone. To change your password, enter the current and new passwords and sign back in.

| Username | Destination |
| --- | --- |
| buyer | My orders |
| treasurer | Shop overview |
| staff | Shop overview |

These are access checks. Each business workflow is added in its own milestone.

## Buyer registration

Open Sign up below the sign-in form or visit /signup. Use a fictional username and a unique demo password. After confirmation, sign in from Campus market. Registered accounts persist across restarts and are removed by the disposable reset below.

The identity POST accepts `signup`, username and password with the same origin and CSRF checks as login. Only signed-out visitors may register. The server creates one buyer membership and an audit entry together. Reserved or duplicate names return 409, invalid fields return 400 and excessive attempts return 429. Shop access remains operator-managed.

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
