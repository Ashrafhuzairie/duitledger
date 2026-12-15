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
  months,
  plural,
  formatDate,
  categoryTone,
  money,
} from "./shared";
type Props = {
  state: LedgerData;
  month: string;
  full: boolean;
  save: Save;
  open: () => void;
  toast: (message: string) => void;
};
export function Transactions({ state, month, full, save, open, toast }: Props) {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(""),
    [limit, setLimit] = useState(full ? 40 : 5);
  const [editing, edit] = useState<Entry>();
  const monthly = state.entries
    .filter((e) => e.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
  const categories = [...new Set(monthly.map((e) => e.category))].sort();
  const query = Ledger.normalize(search);
  const list = monthly.filter(
    (e) =>
      (!filter || filter === e.category) &&
      Ledger.normalize([e.merchant, e.account, e.category].join(" ")).includes(
        query,
      ),
  );
  if (!full && !state.entries.length)
    return (
      <section className="panel empty ledger-welcome">
        <img src="/wallet.svg" alt="" width="160" height="125" />
        <h2>Import your first statement</h2>
        <p>
          Choose bank, credit card or Touch ’n Go statements. Review the
          suggested categories before saving.
        </p>
        <button className="button button-primary" onClick={open}>
          <Icon name="upload" />
          Import statements
        </button>
      </section>
    );
  return (
    <section className="panel transactions-panel">
      <div className="panel-heading">
        <div>
          <h2>{full ? "All transactions" : "Recent transactions"}</h2>
        </div>
        {full ? (
          <span className="chart-key">
            {plural(monthly.length, "transaction")}
          </span>
        ) : (
          <a className="button button-text" href="#transactions">
            View all
          </a>
        )}
      </div>
      {full && (
        <div className="filters">
          <label className="search-field">
            <Icon name="search" />
            <input
              className="field-input"
              type="search"
              id="search"
              aria-label="Search transactions"
              placeholder="Search merchant or account"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(40);
              }}
            />
          </label>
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
      <div id="transaction-list">
        {list.length ? (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">
                Transactions for {months(month)}
              </caption>
              <thead>
                <tr>
                  <th>Merchant</th>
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
                            {formatDate(e.date)} · {e.account}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td className="date-cell">
                      <time dateTime={e.date}>{formatDate(e.date)}</time>
                    </td>
                    <td className="account-cell">{e.account}</td>
                    <td>
                      <button
                        className="category-chip"
                        data-edit={e.id}
                        onClick={() => edit(e)}
                        aria-label={
                          "Edit " + e.merchant + " category, " + e.category
                        }
                      >
                        {e.category}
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
            {filter || query ? (
              <>
                <h3>No matching transactions</h3>
                <p>Try another search or category.</p>
              </>
            ) : (
              <>
                <h3>No transactions this month</h3>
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
          done={() => {
            setFilter("");
            toast("Category updated.");
          }}
        />
      )}
    </section>
  );
}
function Edit({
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
  done: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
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
    if (busy) return;
    setBusy(true);
    const remember = new FormData(event.currentTarget).has("remember");
    const type =
      category === "Transfers"
        ? "transfer"
        : category === "Income"
          ? "income"
          : "expense";
    const updated: Entry = {
      ...entry,
      originalType: entry.originalType || entry.type,
      type,
      category,
    };
    const rules = { ...state.rules };
    if (
      remember &&
      type === "expense" &&
      !["Unnamed transaction", "Other"].includes(entry.merchant)
    )
      rules[Ledger.merchantKey(entry.merchant)] = category;
    try {
      await save({
        ...state,
        rules,
        entries: state.entries.map((e) => (e.id === entry.id ? updated : e)),
      });
      dialog.current?.close();
      done();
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
        <h2 id="edit-title">Edit transaction</h2>
        <p id="edit-description">
          {error || entry.merchant + " · " + money(entry.cents)}
        </p>
      </div>
      <form id="edit-form" onSubmit={submit}>
        <div id="edit-body" className="modal-body">
          <div className="form-grid">
            <label className="form-field">
              Category
              <select
                disabled={busy}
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
            <label className="check-field">
              <input
                name="remember"
                id="remember-category"
                type="checkbox"
                defaultChecked
              />
              Remember this category for future purchases from this merchant
            </label>
          </div>
        </div>
        <div className="modal-footer">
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
            disabled={busy}
            className="button button-primary"
          >
            Save changes
          </button>
        </div>
      </form>
    </dialog>
  );
}
