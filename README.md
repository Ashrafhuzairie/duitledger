# DuitLedger

DuitLedger tracks spending in Malaysian ringgit from bank, card, Spendee, and Touch ’n Go statements. Upload a batch, review the suggested categories, and save it to your account.

## Get started

[Sign in](https://duitledger.ashrafhuzairie.workers.dev/login) or [create an account](https://duitledger.ashrafhuzairie.workers.dev/signup). Confirm the new account by email. A new ledger has no entries, saved rules or import history. Your first statement populates the charts.

## Import a month of statements

1. Open **Imports → Import statements** and choose your bank, credit card and e-wallet files together. You can mix text-based PDFs, CSV and Excel files, including Spendee exports.
2. Unlock protected PDFs in your browser. Check the account names and review suggestions for Maybank, CIMB, Hong Leong and Touch ’n Go. Use CSV for scanned PDFs or unsupported layouts.
3. Check the totals, transfers, skipped rows and repeated purchases before saving. Correct categories in **Transactions** and optionally remember a merchant for next time.

The browser reads the files and sends the ledger, merchant rules and import history to Supabase. PDF passwords stay in the browser. Telegram receives any files you send through its bot. Use the direct upload option if you prefer to keep PDFs off Telegram.

## Backend architecture

- **Cloudflare Workers** serves the dashboard, signup and login pages, authenticated API, and Telegram webhook.
- **Supabase Auth** verifies email and manages email-and-password accounts. The Worker keeps session credentials in secure, HTTP-only cookies.
- **Supabase Postgres** stores each user's ledger and Telegram inbox. Row-level security restricts ledger reads to the owner. Saved revisions protect against overwriting newer data from another tab or device.
- **Telegram** pairs a bot with an account using a link that expires after 30 minutes. The Worker encrypts each bot token with a hosting secret, checks Telegram's webhook secret, and queues documents from the paired sender. It retrieves PDFs on demand. The browser still reads and categorises the statements.

## Setup

### 1. Supabase

The project URL in `wrangler.jsonc` is `https://anyfuhucbxlvvxexidgv.supabase.co`.

1. Both migrations have already been applied to the project above. For a new project, run the files under `supabase/migrations/` in timestamp order using Supabase CLI or SQL Editor. Keep `duitledger_private` outside the exposed Data API schemas.
2. Enable the Email provider with **Confirm email** turned on. Set the Supabase **Site URL** to `https://duitledger.ashrafhuzairie.workers.dev` for this deployment.
3. In the **Confirm signup** email template, use the following confirmation link so the Worker can exchange the token for an authenticated session.

```html
<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email">Confirm your email</a>
```

### 2. Cloudflare

[Deploy DuitLedger](https://github.com/Ashrafhuzairie/duitledger/actions/workflows/deploy.yml) runs on each push to `main`. It installs the locked dependencies, runs the tests, checks the Wrangler bundle and publishes the Worker together with the `dist` assets. A final check verifies the login redirect, both account pages, signed-out ledger protection and the published JavaScript. The production Worker is named `duitledger`.

**One-time GitHub setup**

1. In Cloudflare, copy the account ID for the account that owns the Worker. Create an [API token for Workers deployment](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) scoped to that account. The deployment uses a workers.dev hostname and needs no custom DNS changes.
2. Open the repository’s **Settings → Secrets and variables → Actions**. Use **New repository secret** to add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Keep the API token out of Git, build output and chat.
3. In **Actions → Deploy DuitLedger**, choose **Run workflow** on `main`. A new push to `main` also starts a deployment. If the initial run failed before the secrets were set, re-run it after setup.

Use one production publisher. If Cloudflare Workers Builds already deploys the same branch, avoid duplicate automatic deployments. For a native Cloudflare build, the project root is the repository root, the production branch is `main`, the build command is `npm test && npm run build` and the deploy command is `npm run deploy`. The Worker entry point is `worker/cloudflare.mjs`. Deploying only the `dist` folder omits the API.

**Runtime configuration**

The production origin, Supabase URL and [publishable client key](https://supabase.com/docs/guides/getting-started/api-keys) are public configuration in `wrangler.jsonc`. The Worker uses that key only on the configured production origin. For another deployment, replace all three values. For local development, copy `.dev.vars.example` to `.dev.vars`, set a test project URL and publishable key and run `npx wrangler dev`.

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

Visit `/signup`, create an account, and open the confirmation email. Check **Account** for the signed-in address. You can sign out there and sign back in at `/login`.

### 3. Telegram

Once the Worker is deployed, create a bot with [BotFather](https://core.telegram.org/bots/tutorial), then open **Imports → Telegram Inbox** in DuitLedger. Enter the bot token there and complete pairing with **Start** in the linked bot chat. The Worker registers the HTTPS webhook. Statements appear in the inbox after delivery, including while the dashboard is closed.

## Verification

```sh
npm ci
npm test
npm run build
npm run verify:live
```

Run [the database test](tests/ledger-isolation.sql) in a test project's SQL Editor to check that each account can save only its own ledger and that outdated revisions are rejected. It rolls back its test data. The two Telegram tables intentionally have row-level security enabled with no client policies. Only the Worker uses the service key to access them.

The Node.js test suite mocks Supabase and Telegram to exercise signup, account isolation, concurrent saves, pairing, repeat delivery, and PDF access.

Earlier versions stored transactions in the browser. Signing up creates a separate Supabase ledger. Existing browser records are left untouched. Import the original statements into your account to include that spending history.
