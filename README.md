# DuitLedger

DuitLedger is a personal spending tracker for Malaysia. At month-end, import your bank, credit-card, and e-wallet statements together and review your spending in Malaysian ringgit.

## What it does

- Imports batches of text-based PDFs, CSV files, Excel files, and Spendee CSV exports.
- Suggests categories such as Lunch, Snacks, Groceries, and Transport. Category corrections can become rules for future purchases from the same merchant.
- Detects repeat imports and identifies common transfers, card repayments, and matched Touch ’n Go reloads.
- Shows monthly totals, daily spending, category breakdowns, and searchable transactions.
- Offers four themes: Teal & Citrus, Indigo & Mint, Plum & Terracotta, and Blue & White.

## Monthly workflow

1. Download the statements for the accounts you want to reconcile. Maybank, CIMB, Hong Leong, and Touch ’n Go are recognised by name where the statement identifies its source.
2. Open **Imports** and choose **Import statements**. Select the files together and unlock any password-protected PDFs in the browser.
3. Check the extracted rows, account labels, and totals before saving. Review any skipped rows and purchases categorised as **Other**.

PDF parsing works on digital statements with selectable text. A CSV export is the fallback for scanned PDFs and unfamiliar layouts. Check your first import against each statement.

## Run locally

There is no install step for the dashboard. From the repository root, run:

```sh
python3 -m http.server 3000 --directory dist
```

Open `http://localhost:3000`. The local preview supports the sample dashboard and file imports. The Telegram Inbox uses the hosted Worker and its private Sites sign-in.

## Telegram Inbox

On the hosted site, open **Imports → Telegram Inbox**.

1. Create a dedicated bot with BotFather's `/newbot` command. [Telegram bot guide](https://core.telegram.org/bots/tutorial)
2. Paste its token into the Telegram Inbox, open the bot, tap **Start**, and select **Finish pairing**.
3. Send the statements as PDF documents. Open the inbox the same day and refresh it to collect the files. Telegram keeps pending bot updates for up to 24 hours. [Telegram Bot API](https://core.telegram.org/bots/api#getting-updates)

The hosted Cloudflare Worker checks the Sites account and pulls files from the paired Telegram account. The browser reads the statements and stores the ledger. The Worker uses the `DUIT_TELEGRAM_KEY` hosting secret to encrypt the bot connection cookie. Keep bot tokens, hosting secrets, and real statement files out of Git.

## Project layout

| Path | Purpose |
| --- | --- |
| `dist/` | Dashboard, themes, statement parsers, and sample data |
| `worker/` | Cloudflare Worker and Telegram endpoints |
| `scripts/build-worker.mjs` | Packages the dashboard and Worker for Sites hosting |
| `.openai/hosting.json` | Private Sites deployment configuration |

To package the Worker, run `node scripts/build-worker.mjs /absolute/path/to/build`. The build writes `.openai/hosting.json` and `dist/server/index.js` under the chosen directory.
