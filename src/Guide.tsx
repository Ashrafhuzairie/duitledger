import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./guide.css";

const topics = {
  start: {
    label: "Get started",
    title: "Import your first statement",
    steps: [
      [
        "Sign in to your ledger",
        <>
          New here? Select <b>Sign up</b>, create your account and follow the
          confirmation link in your email. Sign in with the same email address.
        </>,
      ],
      [
        "Choose your files",
        <>
          Select <b>Import statements → Choose files</b>. You can add bank, card
          and Touch ’n Go statements together. Use a PDF with selectable text,
          CSV or Excel. Each file can be up to 20 MB.
        </>,
      ],
      [
        "Check each statement",
        <>
          Unlock protected PDFs in DuitLedger. Check the account, dates, income
          and expenses. If money in and out look reversed, check the debit and
          credit columns or amount signs.
        </>,
      ],
      [
        "Check your totals",
        <>
          Open <b>Check statement totals</b> and compare the values with your
          bank’s printed summary. Enter any missing debit, credit and
          transaction totals, including zeros. Use the original currency. You
          can also do this later in <b>Imports → Import history</b>. A match
          checks aggregate values. Two row errors can cancel each other out.
        </>,
      ],
      [
        "Measure category accuracy",
        <>
          In <b>Imports → Accuracy &amp; reconciliation</b>, select a month and
          choose <b>All unchecked</b>. Confirm correct categories and edit
          mistakes. Review a complete month for a representative score. Save a
          merchant rule when the same category should apply in future.
        </>,
      ],
      [
        "Save the transactions",
        <>
          Review skipped rows and transfers. Select <b>Import</b> with the
          transaction count. Open <b>Overview</b> and choose the month you
          imported.
        </>,
      ],
    ],
    help: [
      [
        "Which statements have I imported?",
        <>
          Open <b>Imports → Statement checklist</b> and select a month. Expand
          an account for file details. Select <b>Edit checklist</b> to add,
          reorder, pause or remove accounts. Renaming changes the display only.
          Use the original account label on imports. Closing day groups later
          transactions into the next month when no billing month is provided.
          Choose the billing month when importing a card statement. Verify older
          or partial imports against your statement.
        </>,
      ],
      [
        "How do I check totals or undo an import?",
        <>
          Enter the statement’s total debits to compare against parsed outgoing
          transactions before exclusions. Tick rows to correct the year or
          category together. To reverse new imports, expand a file in{" "}
          <b>Imports → Import history</b>. Undo one file or the entire batch.
          Older imports have no file identifiers.
        </>,
      ],
      [
        "How are Singapore dollars converted?",
        <>
          Label the statements CIMB Singapore and CIMB Malaysia. Check the
          currency in each file. In <b>Accounts → Transfer matching</b>, confirm
          both sides of your own transfer. DuitLedger divides MYR by SGD. Apply
          the rate to same-day ECB entries if appropriate. Other SGD dates use
          ECB reference rates via Frankfurter unless you supply a bank rate.
          Only the currency pair and year range are requested.
        </>,
      ],
      [
        "Why are transactions missing?",
        <>
          Check the selected month and import warnings. Duplicate rows and
          unsupported foreign currencies may be skipped. For a scanned PDF, try
          a CSV export from your bank.
        </>,
      ],
      [
        "Where does my data go?",
        <>
          Direct uploads are read in your browser. Saved transactions, rules and
          import history sync to your account. PDF passwords stay in the
          browser.
        </>,
      ],
      [
        "How do I secure my account?",
        <>
          Go to <b>Security → Set up authenticator</b>. Scan the QR code in your
          authenticator app and enter its code. Add a backup authenticator on a
          separate device in case you lose your phone.
        </>,
      ],
    ],
  },
  telegram: {
    label: "Telegram",
    title: "Link your Telegram bot",
    steps: [
      [
        "Create a dedicated bot",
        <>
          Open{" "}
          <a
            href="https://t.me/BotFather"
            target="_blank"
            rel="noopener noreferrer"
          >
            @BotFather
          </a>{" "}
          in Telegram. Tap <b>Start</b> and send <code>/newbot</code>. Choose a
          name and a unique username ending in <code>bot</code>.
        </>,
      ],
      [
        "Connect it to DuitLedger",
        <>
          Copy the token from BotFather. In <b>Imports → Telegram Inbox</b>,
          paste it into <b>Bot token</b> and select <b>Connect bot</b>. Keep the
          token private.
        </>,
      ],
      [
        "Pair your Telegram account",
        <>
          Select <b>Open Telegram</b>. Tap <b>Start</b> in your new bot’s
          private chat. Wait for “Linked to DuitLedger”, then return and select{" "}
          <b>Finish pairing</b> within 30 minutes.
        </>,
      ],
      [
        "Send and review a statement",
        <>
          Send a PDF as a document to your bot, up to 20 MB. Select{" "}
          <b>Refresh inbox → Review</b> in DuitLedger. Check the transactions
          and select <b>Import</b> to save. <b>Skip for now</b> keeps a PDF in
          your inbox. To clear it, select <b>Remove</b> beside the file in
          Telegram Inbox. Your Telegram chat and saved transactions stay intact.
        </>,
      ],
    ],
    help: [
      [
        "Pairing still pending?",
        <>
          Select <b>Copy pairing command</b> and send the entire command,
          including the code, in your bot’s private chat. A plain{" "}
          <code>/start</code> won’t link it. Wait for “Linked to DuitLedger”,
          then tap <b>Finish pairing</b>. If the link expired, select{" "}
          <b>Create new pairing link</b> first.
        </>,
      ],
      [
        "Which details should I keep private?",
        <>
          Telegram receives files sent to your bot. Enter PDF passwords only in
          DuitLedger. Never share your bot token or pairing command. Use direct
          upload if you prefer to keep files off Telegram.
        </>,
      ],
      [
        "How do I change bots?",
        <>
          Import pending PDFs first. Select{" "}
          <b>Disconnect → Confirm disconnect</b>, then connect the new bot.
          Disconnecting clears the queue and keeps imported transactions.
        </>,
      ],
      [
        "No Connect bot button?",
        <>
          If the inbox is unavailable, try again later or use{" "}
          <b>Import statements</b>. If you see <b>Open Telegram</b>, your token
          is already saved. Continue with step 3.
        </>,
      ],
    ],
  },
  ledger: {
    label: "My ledger",
    title: "Understand your cash flow",
    steps: [
      [
        "Choose a date range",
        <>
          Open the date picker in <b>Overview</b> or <b>Transactions</b>. Choose
          Month, Year or Custom, then Apply dates. Custom includes both dates.
          Year shows a monthly breakdown. Net cash flow is recorded income minus
          expenses for the selected period. It excludes transfers and may differ
          from your bank balance.
        </>,
      ],
      [
        "Explore your income and expenses",
        <>
          Switch the activity chart between <b>Expenses</b> and <b>Income</b> to
          see daily totals and a breakdown by category or income source. Refunds
          and cashback count as incoming money.
        </>,
      ],
      [
        "Correct a transaction",
        <>
          Open <b>Transactions</b> and search or filter by type. Tap a category
          label. Choose <b>Income</b> and its source for a payment received, or{" "}
          <b>Transfers</b> for money moved between your accounts. Select{" "}
          <b>Save changes</b>.
        </>,
      ],
      [
        "Record a missing payment",
        <>
          Use <b>+ Add income</b> for payments missing from your statements.
          Enter the payer, amount, date, account and source, then select{" "}
          <b>Save income</b>.
        </>,
      ],
    ],
    help: [
      [
        "How do I plan spending and savings?",
        <>
          In <b>Plan</b>, add a budget and choose the day your pay cycle starts.
          Review monthly suggestions under <b>Recurring</b>. Confirm only
          ongoing bills. Under <b>Goals</b>, enter a target and update the saved
          amount when you make a deposit. Figures depend on imported data.
        </>,
      ],
      [
        "How do I avoid counting income twice?",
        <>
          If you later import a payment you added manually, tap the manual
          entry’s source label, then select <b>Remove → Confirm removal</b>.
          Keep the imported entry.
        </>,
      ],
      [
        "How can I check older purchases?",
        <>
          Select a date range in <b>Transactions</b>. When{" "}
          <b>Review categories</b> appears, open it to see suggested changes for
          the current filters. Tick the ones you agree with and select{" "}
          <b>Apply selected</b>. To choose another category, tap the category
          label in the transaction list.
        </>,
      ],
      [
        "Can DuitLedger remember a category?",
        <>
          When editing an expense, keep <b>Remember this category</b> checked to
          apply it to future purchases from the same merchant.
        </>,
      ],
    ],
  },
} as const;
type Topic = keyof typeof topics;

export function Guide({
  initial = "start",
  signedOut = false,
}: {
  initial?: Topic;
  signedOut?: boolean;
}) {
  const [topic, setTopic] = useState<Topic | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const current = topic && topics[topic];
  useEffect(() => {
    if (topic && dialog.current) {
      if (!dialog.current.open) dialog.current.showModal();
      dialog.current.scrollTop = 0;
    }
  }, [topic]);
  const destination = topic === "ledger" ? "transactions" : "imports";
  const canGo = !signedOut && location.hash !== "#" + destination;
  return (
    <>
      <button
        type="button"
        className="guide-trigger"
        aria-haspopup="dialog"
        onClick={() => setTopic(initial)}
      >
        <span aria-hidden="true">?</span>
        {initial === "telegram" ? "How to link your bot" : "Help & guides"}
      </button>
      {current &&
        createPortal(
          <dialog
            ref={dialog}
            aria-labelledby={title}
            className="modal guide"
            onClose={() => setTopic(null)}
          >
            <div className="guide-head">
              <span>Help &amp; guides</span>
              <button
                type="button"
                className="icon-button"
                aria-label="Close guide"
                onClick={() => dialog.current?.close()}
              >
                ×
              </button>
            </div>
            <div
              role="group"
              aria-label="Guide topics"
              className="guide-topics"
            >
              {(Object.keys(topics) as Topic[]).map((id) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={topic === id}
                  onClick={() => setTopic(id)}
                >
                  {topics[id].label}
                </button>
              ))}
            </div>
            <div className="modal-body" key={topic}>
              <h2 id={title} aria-live="polite">
                {current.title}
              </h2>
              <ol>
                {current.steps.map(([name, text]) => (
                  <li key={name}>
                    <h3>{name}</h3>
                    <p>{text}</p>
                  </li>
                ))}
              </ol>
              {current.help.map(([name, text]) => (
                <details key={name}>
                  <summary>{name}</summary>
                  <p>{text}</p>
                </details>
              ))}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className={
                  "button " + (canGo ? "button-outline" : "button-primary")
                }
                onClick={() => dialog.current?.close()}
              >
                Done
              </button>
              {canGo && (
                <a
                  className="button button-primary"
                  href={"#" + destination}
                  onClick={() => dialog.current?.close()}
                >
                  {destination === "imports"
                    ? "Go to Imports"
                    : "Go to Transactions"}
                </a>
              )}
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
