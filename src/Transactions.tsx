import type { Drill } from "./Insights";
import { type Period, periodLabel } from "./PeriodPicker";
import { YearCorrection } from "./YearCorrection";
import { CategoryReview } from "./CategoryReview";
import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type CSSProperties,
} from "react";
import { Art, Icon } from "./Overview";
import Ledger from "./ledger";
import {
  type LedgerData,
  type Entry,
  type Save,
  today,
  plural,
  formatDate,
  categoryTone,
  money,
} from "./shared";
type Props = {
  state: LedgerData;
  period: Period;
  full: boolean;
  initial: Drill;
  save: Save;
  open: () => void;
  add: () => void;
  selectMonth: (month: string) => void;
  toast: (message: string) => void;
};
export function Transactions({
  state,
  period,
  full,
  initial,
  save,
  open,
  add,
  selectMonth,
  toast,
}: Props) {
  const [account, setAccount] = useState(initial.account || "");
  const [search, setSearch] = useState(initial.merchant || ""),
    [kind, setKind] = useState(initial.type || ""),
    [filter, setFilter] = useState(initial.category || ""),
    [limit, setLimit] = useState(full ? 40 : 5);
  const [editing, edit] = useState<Entry>();
  const displayDate = (date: string) =>
    formatDate(date) +
    (period.start.slice(0, 4) !== period.end.slice(0, 4)
      ? " " + date.slice(0, 4)
      : "");
  const monthly = state.entries
    .filter((e) => Ledger.inPeriod(e.date, period))
    .sort((a, b) => b.date.localeCompare(a.date));
  const label = (e: Entry) =>
    e.type === "income" ? Ledger.incomeSource(e) : e.category;
  const selected = monthly.filter((e) => !kind || e.type === kind);
  const categories = [...new Set(selected.map(label))].sort();
  const query = Ledger.normalize(search);
  const list = selected.filter(
    (e) =>
      (!account || e.account === account) &&
      (!filter || filter === label(e)) &&
      (search === initial.merchant
        ? e.merchant === search
        : Ledger.normalize(
            [e.merchant, e.account, e.category, label(e)].join(" "),
          ).includes(query)),
  );
  if (!full && !state.entries.length)
    return (
      <section className="panel empty ledger-welcome">
        <img src="/wallet.svg" alt="" width="160" height="125" />
        <h2>Start your ledger</h2>
        <p>
          Import a bank, card or Touch ’n Go statement. Review the suggested
          income and expenses before saving.
        </p>
        <div className="welcome-actions">
          <button className="button button-primary" onClick={open}>
            <Icon name="upload" /> Import statements
          </button>
          <button className="button button-outline add-income" onClick={add}>
            + Add income
          </button>
        </div>
        <small>PDF, CSV and Excel supported</small>
        <details className="data-notice">
          <summary>How your statements are handled</summary>
          <p>
            Your browser reads direct uploads and unlocks PDFs locally. Saved
            transactions, categories, rules and import history sync to your
            account. If you use Telegram, Telegram also receives the files.
          </p>
        </details>
      </section>
    );
  return (
    <section className="panel transactions-panel">
      <div className="panel-heading">
        <div>
          <h2>{full ? "All transactions" : "Recent transactions"}</h2>
          {full && <p>{plural(list.length, "transaction")}</p>}
        </div>
        {full ? (
          <button className="button button-text" onClick={add}>
            + Add income
          </button>
        ) : (
          <a className="button button-text" href="#transactions">
            View all
          </a>
        )}
      </div>
      {full && (
        <YearCorrection
          state={state}
          save={save}
          done={(period, message) => {
            setSearch("");
            setKind("");
            setFilter("");
            selectMonth(period);
            toast(message);
          }}
        />
      )}
      {full && (
        <div className="filters">
          <select
            className="select-field"
            aria-label="Filter by account"
            value={account}
            onChange={(e) => {
              setAccount(e.target.value);
              setLimit(40);
            }}
          >
            <option value="">All accounts</option>
            {[...new Set(state.entries.map((e) => e.account))]
              .sort()
              .map((a) => (
                <option key={a}>{a}</option>
              ))}
          </select>
          <label className="search-field">
            <Icon name="search" />
            <input
              className="field-input"
              type="search"
              id="search"
              aria-label="Search transactions"
              placeholder="Search transactions"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(40);
              }}
            />
          </label>
          <select
            className="select-field"
            id="type-filter"
            aria-label="Filter by transaction type"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setFilter("");
              setLimit(40);
            }}
          >
            <option value="">All types</option>
            <option value="income">Income</option>
            <option value="expense">Expenses</option>
            <option value="transfer">Transfers</option>
          </select>
          <select
            className="select-field"
            id="category-filter"
            aria-label="Filter by category"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(40);
            }}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      )}
      {full && (
        <CategoryReview
          entries={list}
          state={state}
          save={save}
          done={(message) => {
            setFilter("");
            toast(message);
          }}
        />
      )}
      <div id="transaction-list">
        {list.length ? (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">
                Transactions for {periodLabel(period)}
              </caption>
              <thead>
                <tr>
                  <th>Description</th>
                  <th className="date-head">Date</th>
                  <th className="account-head">Account</th>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, limit).map((e) => (
                  <tr
                    key={e.id}
                    style={
                      {
                        "--category-tone": categoryTone(e.category),
                      } as CSSProperties
                    }
                  >
                    <td>
                      <span className="transaction-merchant">
                        <span className="transaction-icon">
                          <Art category={e.category} />
                        </span>
                        <span className="transaction-description">
                          <span>{e.merchant}</span>
                          <small className="transaction-meta">
                            {displayDate(e.date)} · {e.account}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td className="date-cell">
                      <time dateTime={e.date}>{displayDate(e.date)}</time>
                    </td>
                    <td className="account-cell">{e.account}</td>
                    <td>
                      <button
                        className="category-chip"
                        data-edit={e.id}
                        onClick={() => edit(e)}
                        aria-label={
                          "Edit " + e.merchant + " category, " + label(e)
                        }
                      >
                        {label(e)}
                      </button>
                    </td>
                    <td
                      className={
                        "amount-cell" +
                        (e.type === "income" ? " amount-income" : "")
                      }
                    >
                      {e.type === "income"
                        ? "+"
                        : e.type === "expense"
                          ? "−"
                          : ""}
                      {money(e.cents)}
                      {e.sgd && (
                        <small className="fx-label">
                          SGD {(e.sgd / 100).toFixed(2)}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <span className="metric-icon">
              <Icon name="search" />
            </span>
            {filter || query || kind ? (
              <>
                <h3>No matching transactions</h3>
                <p>Try another search or filter.</p>
              </>
            ) : (
              <>
                <h3>No transactions in this period</h3>
                <button className="button button-primary" onClick={open}>
                  Import statements
                </button>
              </>
            )}
          </div>
        )}
        {full && list.length > limit && (
          <div className="table-actions">
            <button
              className="button button-text"
              onClick={() => setLimit(limit + 40)}
            >
              Show more transactions
            </button>
          </div>
        )}
      </div>
      {editing && (
        <Edit
          entry={editing}
          state={state}
          save={save}
          close={() => edit(undefined)}
          done={(date, message) => {
            if (!Ledger.inPeriod(date, period)) selectMonth(date.slice(0, 7));
            setKind("");
            setFilter("");
            toast(message);
          }}
        />
      )}
    </section>
  );
}
export function Edit({
  entry,
  state,
  save,
  close,
  done,
}: {
  entry: Entry;
  state: LedgerData;
  save: Save;
  close: () => void;
  done: (date: string, message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const creating = !entry.id;
  const [deleting, setDeleting] = useState(false);
  const [category, setCategory] = useState(entry.category),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const categories = [
    ...new Set([...Ledger.categories, ...state.entries.map((e) => e.category)]),
  ];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || entry.link) return;
    setBusy(true);
    const fields = new FormData(event.currentTarget);
    const remember = fields.has("remember");
    const type =
      category === "Transfers"
        ? "transfer"
        : category === "Income"
          ? "income"
          : "expense";
    const updated: Entry = {
      ...entry,
      originalType: entry.originalType || entry.type,
      ...(category !== entry.category && { categoryReviewed: true }),
      type,
      category,
    };
    if (type === "income")
      updated.incomeSource = String(fields.get("incomeSource"));
    else delete updated.incomeSource;
    if (entry.manual && !deleting) {
      const amount = /SGD|S\$/i.test(String(fields.get("amount")))
        ? null
        : Ledger.readMoney(fields.get("amount"));
      updated.merchant = String(fields.get("payer")).trim();
      updated.account = String(fields.get("account")).trim();
      updated.date = String(fields.get("date"));
      if (
        !updated.merchant ||
        !updated.account ||
        !amount?.cents ||
        amount.negative ||
        amount.stated ||
        !Ledger.readDate(updated.date) ||
        updated.date > today
      ) {
        setError("Enter a payer, account, valid date and positive RM amount.");
        setBusy(false);
        return;
      }
      updated.cents = amount.cents;
      if (creating) updated.id = crypto.randomUUID();
    }
    if (!entry.manual) {
      updated.date = String(fields.get("date"));
      if (!Ledger.readDate(updated.date)) {
        setError("Enter a valid transaction date.");
        setBusy(false);
        return;
      }
    }
    const dateOnly = updated.date !== entry.date && category === entry.category;
    const rules = { ...state.rules };
    if (
      !dateOnly &&
      remember &&
      type === "expense" &&
      Ledger.canRemember(entry.merchant)
    )
      rules[Ledger.merchantKey(entry.merchant)] = category;
    try {
      await save({
        ...state,
        rules,
        started: true,
        entries: deleting
          ? state.entries.filter((e) => e.id !== entry.id)
          : creating
            ? [...state.entries, updated]
            : state.entries.map((e) => (e.id === entry.id ? updated : e)),
      });
      dialog.current?.close();
      done(updated.date, deleting ? "Income removed." : "Transaction updated.");
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      id="edit-dialog"
      className="modal edit-modal"
      aria-labelledby="edit-title"
    >
      <div className="modal-heading">
        <span
          className="modal-symbol"
          id="edit-category-art"
          aria-hidden="true"
        >
          <Art category={category} />
        </span>
        <button
          className="icon-button modal-close"
          type="button"
          disabled={busy}
          onClick={() => dialog.current?.close()}
          aria-label="Close transaction"
        >
          <i className="icon" aria-hidden="true">
            &#xe4f6;
          </i>
        </button>
        <h2 id="edit-title">
          {creating
            ? "Add income"
            : entry.manual
              ? "Edit income"
              : "Edit transaction"}
        </h2>
        <p id="edit-description">
          {error ||
            (creating
              ? "Record a payment missing from your statements."
              : entry.merchant + " · " + money(entry.cents))}
        </p>
      </div>
      <form id="edit-form" onSubmit={submit}>
        <div id="edit-body" className="modal-body">
          <div className="form-grid">
            {entry.sgd && (
              <p className="form-hint">
                SGD {(entry.sgd / 100).toFixed(2)} × {entry.rate?.toFixed(5)} ·{" "}
                {entry.rateSource} {entry.rateDate}. To change the conversion
                date, undo and re-import the statement.
              </p>
            )}
            {entry.link && (
              <p>Unlink this transfer in Accounts before editing it.</p>
            )}
            {entry.manual && (
              <>
                <label className="form-field">
                  Payer or description
                  <input
                    className="field-input"
                    name="payer"
                    required
                    maxLength={180}
                    defaultValue={entry.merchant}
                    placeholder="Who paid you?"
                  />
                </label>
                <div className="form-pair">
                  <label className="form-field">
                    Amount (RM)
                    <input
                      className="field-input"
                      inputMode="decimal"
                      name="amount"
                      required
                      maxLength={16}
                      defaultValue={
                        entry.cents ? (entry.cents / 100).toFixed(2) : ""
                      }
                      placeholder="Enter amount"
                    />
                  </label>
                  <label className="form-field">
                    Date received
                    <input
                      className="field-input"
                      type="date"
                      name="date"
                      required
                      max={today}
                      defaultValue={entry.date}
                    />
                  </label>
                </div>
                <label className="form-field">
                  Account
                  <input
                    className="field-input"
                    list="income-accounts"
                    placeholder="Choose or enter an account"
                    name="account"
                    required
                    maxLength={50}
                    defaultValue={entry.account}
                  />
                </label>
                <datalist id="income-accounts">
                  {[
                    ...new Set([
                      "Cash",
                      ...state.entries.map((e) => e.account),
                    ]),
                  ].map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </>
            )}
            {!entry.manual && (
              <label className="form-field">
                Transaction date
                <input
                  className="field-input"
                  type="date"
                  name="date"
                  required
                  disabled={busy}
                  readOnly={!!entry.sgd || !!entry.link}
                  defaultValue={entry.date}
                />
              </label>
            )}
            {!entry.manual && (
              <label className="form-field">
                Category
                <select
                  disabled={busy || !!entry.link}
                  className="select-field"
                  id="edit-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            {category === "Income" && (
              <label className="form-field">
                Income source
                <select
                  name="incomeSource"
                  className="select-field"
                  defaultValue={Ledger.incomeSource(entry)}
                >
                  {Ledger.incomeSources.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            {!["Income", "Transfers"].includes(category) &&
              Ledger.canRemember(entry.merchant) && (
                <label className="check-field">
                  <input
                    name="remember"
                    id="remember-category"
                    type="checkbox"
                    defaultChecked
                  />
                  Remember this category for future purchases from this merchant
                </label>
              )}
            {deleting && (
              <p role="alert">Remove this income from your ledger?</p>
            )}
          </div>
        </div>
        <div className="modal-footer">
          {entry.manual && !creating && !deleting && (
            <button
              className="button button-text"
              type="button"
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              Remove
            </button>
          )}
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            formNoValidate={deleting}
            disabled={busy || !!entry.link}
            className="button button-primary"
          >
            {creating
              ? "Save income"
              : deleting
                ? "Confirm removal"
                : "Save changes"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
