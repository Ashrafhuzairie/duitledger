# DuitLedger

DuitLedger tracks income and expenses in Malaysian ringgit from bank, card, Spendee, and Touch ’n Go statements. Upload a batch, review the suggested categories, and save it to your account.

See [security and financial data handling](SECURITY.md) for session limits, storage details and deployment safeguards.

## Get started

Select **Help & guides** on the sign-in screen or dashboard for step-by-step instructions on importing statements, pairing Telegram and managing your ledger. In **Imports → Telegram Inbox**, select **How to link your bot** to open the Telegram instructions directly. Expand **Pairing still pending?** if the bot does not confirm the link.

[Sign in](https://duitledger.ashrafhuzairie.workers.dev/login) or [create an account](https://duitledger.ashrafhuzairie.workers.dev/signup). Confirm the new account by email. A new ledger has no entries, saved rules or import history. Your first statement populates the charts.

## Registration privacy notice

The signup page offers the v1.0 privacy notice and consent statement in English and Bahasa Malaysia. Consent starts unchecked and resets if the language changes. For this friends-and-family rollout, the contact route is a written request to the administrator through the invitation channel. Provide a monitored public contact and review the notice before wider use.

The registration migration enforces consent on every new Supabase Auth user insert, including users created outside the website. Existing accounts are unaffected. Deploy the matching form before enabling the trigger. New authentication methods must supply the same declaration. The trigger stores the user ID, consent, server time, version and language in `duitledger_private.registration_consent`. Account deletion removes that record. Later profile edits cannot change it. Do not use client metadata for authorization. Preserve published notice versions in Git and update the database validator together with any new version.

## Import a month of statements

1. Open **Imports → Import statements** and choose your bank, credit card and e-wallet files together. You can mix text-based PDFs, CSV and Excel files, including Spendee exports.
2. Unlock protected PDFs in your browser. Check the account names and review suggestions for Maybank, CIMB, Hong Leong and Touch ’n Go. Use CSV for scanned PDFs or unsupported layouts.
3. Check the totals, transfers, skipped rows and repeated purchases before saving. Correct categories in **Transactions** and optionally remember a merchant for next time.

The browser reads the files and sends the ledger, merchant rules and import history to Supabase. PDF passwords stay in the browser. Telegram receives any files you send through its bot. Use the direct upload option if you prefer to keep PDFs off Telegram.

## Import review, accounts and planning

- Review all pages and choose rows to change their year or category. Use **Check statement totals** during import or in **Import history** for files with saved original-currency totals. Check values against independently printed summaries. Recognised standalone PDF summary lines can populate these fields automatically.
- **Verified** requires matching debits, credits and transaction count in one currency without outstanding flags. Optional opening and closing balances are checked together. For credit cards, enter balances owed as positive. **Mismatch** means a comparison failed. **Needs review** flags issues such as skipped rows, unusual dates or currency conflicts. **Unverified** means the evidence is incomplete. Comparisons use parsed totals before exclusions and duplicate removal. Offsetting mistakes can still pass, so spot-check individual rows.
- In **Imports → Accuracy & reconciliation**, select a month and choose **All unchecked**. Confirm predictions or correct them in **Edit**. The score compares the original prediction to the current reviewed category, excluding linked transfers and rows without a recorded prediction. The Corrections filter shows changes. Review whole statements to avoid selection bias. Confidence is a rule-based hint.
- Run `npm test` to check synthetic statement layouts. For a personal benchmark, independently check three months per account, including refunds, card payments, month boundaries and SGD conversions. Compare dates and original amounts row by row. Keep real statements and account identifiers out of the repository.
- Expand a new file in **Imports → Import history** to undo the file or its multi-file batch. This also removes later edits to those entries. Unaffected accounts, rules, goals and budgets remain. Legacy history has no reliable row IDs. Gaps between populated months are suggestions only.
- Use distinct account labels such as CIMB Singapore and CIMB Malaysia. Check each currency before saving. In **Accounts** enter optional balances, limits and due dates. Estimates depend on complete imported activity. Confirm your own transfers before excluding both entries from spending and income.
- SGD amounts retain original cents. Priority is the statement's MYR equivalent, a manual file rate, a unique confirmed CIMB rate on the SGD transaction date, then the last available ECB rate within seven days. The authenticated Worker requests annual SGD/MYR rates from [Frankfurter](https://frankfurter.dev/) without sending transaction records. You can reprice existing same-day ECB records explicitly. An effective rate can reflect fees or spread. Keep separate fee rows as expenses. Unlinking does not reverse previously applied conversions.
- **Plan** provides monthly spending limits, optional rollover, recurring payment estimates and savings targets. These are in-app indicators based on imported transactions and manually updated goal balances. They do not initiate transfers or send notifications. Overview’s amount mask is for on-screen discretion only.

## Review monthly cash flow

**Overview** shows recorded income minus expenses for the selected month. Transfers are excluded. This figure covers the transactions in your ledger and may differ from your bank balance. Credits such as refunds and cashback count as incoming money under **Refunds**. Select **Income** above the chart to see daily receipts and sources.

Use **Transactions → All types → Income** to check incoming payments. To fix a misclassified transaction, tap its category, select **Income**, choose the source, then save. Choose **Transfers** for money moved between your own accounts. Existing transactions keep their saved type until you edit them.

Use **+ Add income** for payments missing from statements. Tap the source label to edit or remove a manual entry. If you later import the same payment under a different description or account, remove the manual duplicate.

## React app and backend

React 19 and TypeScript render the account screens, dashboard, charts and transaction editor. Vite bundles the app from `src/main.tsx`. The statement reader, import dialog and Telegram inbox use JavaScript modules. Static assets live under `public/`. Vite generates `dist/` at build time.


- **Cloudflare Workers** serves the dashboard, signup and login pages, authenticated API, and Telegram webhook.
- **Supabase Auth** verifies email and manages email-and-password accounts. The React app uses the Supabase SDK directly for authentication and ledger access. Sessions use sessionStorage in the browser tab and expire locally after 15 minutes of inactivity. Users on the previous cookie-based version should sign in again. The Worker verifies the access token on Telegram requests.
- **Supabase Postgres** stores each user's ledger and Telegram inbox. Row-level security restricts ledger reads to the owner. Saved revisions protect against overwriting newer data from another tab or device.
- **Telegram** pairs a bot with an account using a link that expires after 30 minutes. The Worker encrypts each bot token with a hosting secret, checks Telegram's webhook secret, and queues documents from the paired sender. It retrieves PDFs on demand. The browser still reads and categorises the statements.

## Setup

### 1. Supabase

Before opening registration to the public, configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for confirmation and password reset emails. Supabase’s default mailer only sends to project team members. Verify delivery and both redirect links with a non-team test address you control. A new account should show **Start your ledger** with no balances or transaction history.

The project URL in `wrangler.jsonc` is `https://anyfuhucbxlvvxexidgv.supabase.co`.

1. For a new project, run the files under `supabase/migrations/` in timestamp order using Supabase CLI or SQL Editor. Keep `duitledger_private` outside the exposed Data API schemas.
2. Enable the Email provider with **Confirm email** turned on. Set the Supabase **Site URL** to `https://duitledger.ashrafhuzairie.workers.dev` for this deployment.
3. In the **Confirm signup** email template, use the following confirmation link so the React app can exchange the token for an authenticated session.

```html
<a href="{{ .SiteURL }}/auth/confirm#token_hash={{ .TokenHash }}&amp;type=email">Confirm your email</a>
```

4. See [Security & Privacy setup](SECURITY.md#authentication-setup) for MFA, password policy and Turnstile. Allow the exact HTTPS redirect URLs ending in `/login` and `/reset-password` on your production origin. For the **Reset password** email template use the following link.

```html
<a href="{{ .SiteURL }}/reset-password#token_hash={{ .TokenHash }}&amp;type=recovery">Reset your password</a>
```

### 2. Cloudflare

[GitHub Actions](https://github.com/Ashrafhuzairie/duitledger/actions/workflows/checks.yml) runs tests and checks the Wrangler bundle on pushes to `main`. It needs no Cloudflare credentials. Cloudflare Workers Builds handles deployment independently.

**One-time Cloudflare setup**

In **Workers & Pages → duitledger → Settings → Build**, connect `Ashrafhuzairie/duitledger` and enable automatic builds on pushes to the production branch. Use the following [Workers Builds settings](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | Repository root (`/`) |
| Build command | `npm test && npm run build` |
| Deploy command | `npx wrangler deploy` |

The build runs its own tests before publishing. Wrangler uses `wrangler.jsonc` to package `worker/cloudflare.mjs` and the assets in `dist`. Deploy the Worker together with its assets for account routes and Telegram. Check the deployment status in Cloudflare, then run `npm run verify:live` to verify the live site.

**Runtime configuration**

The production origin, Supabase URL and [publishable client key](https://supabase.com/docs/guides/getting-started/api-keys) are public configuration in `wrangler.jsonc`. The Worker uses that key only on the configured production origin. For another deployment, replace all three values. Vite uses the public URL and key from this file by default, including in local builds. To override them, set both `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Cloudflare **Build variables** or a local `.env.local` based on `.env.example`. Rebuild after changing these values. Never put secrets in Vite variables.

### Local development

Use Node 22.12+ or 24. Before working with test data, point both the frontend and Worker to the same test project. Copy `.env.example` to `.env.local` for Vite and `.dev.vars.example` to `.dev.vars` for the Worker. Set the URL and publishable key in each. Configure the test project's confirmation URL for your local origin.

Run `npm ci` and `npm run dev` for the frontend. To include Telegram API routes, run `npm run build` and `npm run dev:worker` in a second terminal. Vite proxies `/api` to port 8787. Telegram delivery requires a public HTTPS webhook.

### Worker secrets

For Telegram only, add `SUPABASE_SERVICE_ROLE_KEY` and `TELEGRAM_ENCRYPTION_KEY` to the Worker under **Settings → Variables and Secrets** as secrets. Sign-in and direct imports work independently of Telegram.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | This project's Supabase HTTPS URL |
| `DUITLEDGER_ORIGIN` | Exact public HTTPS origin with no trailing slash |
| `SUPABASE_PUBLIC_CLIENT_KEY` | Supabase publishable key for the production origin |
| `SUPABASE_PUBLISHABLE_KEY` | Explicit override for local or preview environments |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret or legacy service-role key, used only in server-side Telegram routes |
| `TELEGRAM_ENCRYPTION_KEY` | A random 32-byte key written as 64 hexadecimal characters |

Keep the service key and encryption key in the hosting secret store. Generate the encryption key with `openssl rand -hex 32` in a private terminal. Keep it stable across deploys so the Worker can decrypt existing bot connections.

If deploying from a terminal, run these commands from the repository root on this branch with Node.js 22 or later. Enter each secret only at its interactive prompt.

```sh
npm ci
npx wrangler login
npm run deploy
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put TELEGRAM_ENCRYPTION_KEY
```

Visit `/signup`, create an account, and open the confirmation email. Check **Security** for the signed-in address. You can sign out there and sign back in at `/login`.

### 3. Telegram

Once the Worker is deployed, create a bot with [BotFather](https://core.telegram.org/bots/tutorial), then open **Imports → Telegram Inbox** in DuitLedger. Enter the bot token there and complete pairing with **Start** in the linked bot chat. The Worker registers the HTTPS webhook. Statements appear in the inbox after delivery, including while the dashboard is closed.

## Verification

```sh
npm ci
npm test
npm run build
npm run verify:live
```

The automated suite runs the database ownership checks in an ephemeral PGlite database. For additional verification, run [the database test](tests/ledger-isolation.sql) in a test project's SQL Editor to check that each account can save only its own ledger and that outdated revisions are rejected. It rolls back its test data. The two Telegram tables intentionally have row-level security enabled with no client policies. Only the Worker uses the service key to access them.

The Node.js test suite mocks Supabase and Telegram to exercise signup, account isolation, concurrent saves, pairing, repeat delivery, and PDF access.

Earlier versions stored transactions in the browser. Signing up creates a separate Supabase ledger. Existing browser records are left untouched. Import the original statements into your account to include that spending history.
