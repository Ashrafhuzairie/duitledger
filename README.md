# DuitLedger

DuitLedger tracks spending in Malaysian ringgit from bank, card, Spendee, and Touch ’n Go statements. Upload a batch, review the suggested categories, and save it to your account.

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
2. Enable the Email provider with **Confirm email** turned on. Set the Supabase **Site URL** to the final HTTPS Worker hostname.
3. In the **Confirm signup** email template, use the following confirmation link so the Worker can exchange the token for an authenticated session.

```html
<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email">Confirm your email</a>
```

### 2. Cloudflare

Deploy the `supabase-backend` branch. In Cloudflare **Workers & Pages**, import the GitHub repository, select this branch, leave the build command empty and use `npx wrangler deploy` for deployment. The checked-in configuration binds the static app and uses `worker/cloudflare.mjs` as its entry point. The Worker URL is available after the first deployment. Use that URL for the Supabase settings above.

The URL is already configured in `wrangler.jsonc`. Add the other three values to the Worker under **Settings → Variables and Secrets** as secrets. Sign-in and Telegram setup require these settings.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | This project's Supabase HTTPS URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key used for user sign-in and authorised reads |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret or legacy service-role key, used only in server-side Telegram routes |
| `TELEGRAM_ENCRYPTION_KEY` | A random 32-byte key written as 64 hexadecimal characters |

Keep the service key and encryption key in the hosting secret store. Generate the encryption key with `openssl rand -hex 32` in a private terminal. Keep it stable across deploys so the Worker can decrypt existing bot connections.

If deploying from a terminal, run these commands from the repository root on this branch with Node.js 22 or later. Enter each secret only at its interactive prompt.

```sh
npx wrangler login
npx wrangler deploy
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put TELEGRAM_ENCRYPTION_KEY
```

Visit `/signup`, create an account, and open the confirmation email. Check **Account** for the signed-in address. You can sign out there and sign back in at `/login`.

### 3. Telegram

Once the Worker is deployed, create a bot with [BotFather](https://core.telegram.org/bots/tutorial), then open **Imports → Telegram Inbox** in DuitLedger. Enter the bot token there and complete pairing with **Start** in the linked bot chat. The Worker registers the HTTPS webhook. Statements appear in the inbox after delivery, including while the dashboard is closed.

## Verification

```sh
node --test tests/backend.test.mjs
npx wrangler deploy --dry-run
```

Run [the database test](tests/ledger-isolation.sql) in a test project's SQL Editor to check that each account can save only its own ledger and that outdated revisions are rejected. It rolls back its test data. The two Telegram tables intentionally have row-level security enabled with no client policies. Only the Worker uses the service key to access them.

The Node.js test suite mocks Supabase and Telegram to exercise signup, account isolation, concurrent saves, pairing, repeat delivery, and PDF access.

The private Sites version on `main` uses browser-local ledger storage. The new Cloudflare app starts with its own Supabase ledger, so plan a migration before you rely on a new domain for existing spending history.
