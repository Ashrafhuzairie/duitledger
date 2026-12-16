# DuitLedger security and privacy

## Financial data

Direct imports are the most private option. The browser reads the statement and uses the PDF password locally. After review, saving sends transaction details, account labels, merchant rules and import history including filenames to Supabase. Filenames can identify the customer. Rename sensitive files before importing. The ledger is readable by privileged database operators. DuitLedger does not provide end-to-end encryption.

Telegram is optional. Telegram receives the original documents and the Worker retrieves selected PDFs. Supabase stores the encrypted bot token, pairing information, sender ID and file metadata. Disconnecting removes the connection and its document records through a database cascade. It does not delete messages held by Telegram or previously saved transactions. Delete sensitive messages in Telegram separately.

## Controls in this release

- Supabase Auth manages sessions. The browser keeps credentials in session storage. Scripts running on the app origin can access them. Keep the origin dedicated to DuitLedger and avoid third-party scripts. The Worker accepts Supabase bearer tokens for private API calls and verifies the user with Supabase. Legacy login routes are retired.
- After 15 idle minutes the tab signs out and discards unsaved reviews. Background tab timers can pause. Activity and reload also check the deadline. Browser sign-out clears the local session even if remote revocation fails. Issued access tokens can remain valid until expiry.
- PostgreSQL row-level security scopes ledger reads to the owner. Writes use the authenticated database identity and a revision check. Client roles have no direct Telegram table privileges. Keep the privileged implementation schema out of the exposed Data API schemas.
- Each file is limited to 20 MB, with up to 20 files and 60 MB of declared sizes per batch. The Worker checks downloaded Telegram PDF bytes and size. File signatures are format checks only. Import original documents from trusted sources. Spreadsheet parsing runs in a separate worker with a 15-second time limit and restricted network access in production.
- The Worker restricts framing, browser permissions and referrers. Private responses use no-store. Telegram API requests have a per-account limit of 60 per minute per Cloudflare location. Direct Supabase Auth requests use Supabase's own limits.

## Authentication setup

Open **Account → Security & Privacy → Set up authenticator**. Scan the QR code with a TOTP app or enter the setup key manually. Verify the six-digit code. Add a backup authenticator on a separate device before relying on MFA. To replace a phone, add the new authenticator before removing the old one. If both devices are lost, email alone cannot recover MFA access. Do not share a QR code, setup key or verification code with support.

Apply the migrations in order before deploying the frontend and Worker. The last migration checks the session ID against Supabase Auth sessions and requires an AAL2 token whenever a verified factor exists. It protects ledger reads, the database writer and the Worker’s private API. Revoked sessions lose access on subsequent requests. Open tabs recheck their session when visible again and every minute while active. Already displayed or copied data cannot be remotely erased.

### Provider settings

1. In [Supabase Auth](https://supabase.com/dashboard/project/anyfuhucbxlvvxexidgv/auth/providers), enable authenticator enrollment and verification, allow at least two factors, require the current password for account password changes, set a minimum length of 12, and enable leaked-password checks if your plan supports them. Check the email templates and redirect allowlist in the README. The app submits the current password, but Supabase controls enforcement.
2. Alternatively use `npm run auth:policy` in a private terminal with a Supabase Management API access token in `SUPABASE_ACCESS_TOKEN`. The command reads selected policy flags for the project in wrangler.jsonc. `npm run auth:policy -- --apply` applies the password length, current password and TOTP settings. Add `--hibp` to also request leaked-password protection if supported. Never commit the token or put it in Vite or Worker variables. Remove it from your environment afterwards.
3. Use the existing [DuitLedger Turnstile widget](https://dash.cloudflare.com/?to=/:account/turnstile). Restrict its hostnames to the production frontend (currently `duitledger.ashrafhuzairie.workers.dev`). Production builds for the bundled Supabase project default to the widget’s public site key. `VITE_TURNSTILE_SITE_KEY` overrides it at build time. Use separate widgets and Supabase projects for development.
   In [Supabase Bot and Abuse Protection](https://supabase.com/dashboard/project/anyfuhucbxlvvxexidgv/auth/protection), enable CAPTCHA, select Cloudflare Turnstile and save the matching **secret key**. Keep it out of Vite, Git and browser code. Supabase Auth calls Siteverify for the SDK's `captchaToken`. A second verification in a Worker would consume the same token twice. The actions `login`, `signup` and `password_reset` label requests for analytics. The app does not independently enforce the returned hostname or action.
   After saving, sign in with a fresh challenge and check the Supabase Auth logs and Cloudflare token validation analytics. If Auth logs show `invalid-input-secret`, recheck the selected provider and secret for the deployed site key.
4. Require MFA separately on GitHub, Cloudflare, Supabase and administrator email accounts. Test recovery on a dedicated account. Avoid real statements until the provider settings and end-to-end sign-in are verified.

## Operator checklist before wider use

1. In Supabase Auth, require verified email, restrict redirect URLs to trusted origins and set a server-side password minimum of at least 12 characters. Enable leaked-password protection where available. The signup form's minimum alone cannot enforce this. Use the confirmation template in the README to keep the token hash out of HTTP request logs. Older query-string links still work.
2. Review [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits) and [session lifetime](https://supabase.com/docs/guides/auth/sessions). Require MFA on administrator accounts. Test sign-in with a backup authenticator and password recovery using a dedicated test account.
3. Restrict access to Cloudflare, Supabase and GitHub. Only publishable keys belong in Vite. Keep service credentials in Worker secrets. Use a separate project for testing. Never log authorization headers, cookies, token-bearing URLs, statement contents or passwords. Check hosting and monitoring retention.
4. Define deletion and retention periods for ledgers, Telegram metadata, logs and backups. Test restores in an isolated environment. Review Malaysia's applicable privacy obligations before onboarding customers.
5. Run `npm test` and `npm run build` before release, then `npm run verify:live`. The isolation test uses a disposable PostgreSQL environment with simulated Supabase roles. Recheck production policies after any schema or access change.

## Incident handling

Report problems privately to the operator. Include the affected feature, approximate time and deployment ID. Omit statements, personal identifiers, credentials and confirmation links. If credentials were exposed, rotate them, revoke affected sessions and review access records. Preserve the Telegram encryption key securely until existing connections have been re-encrypted or disconnected.
