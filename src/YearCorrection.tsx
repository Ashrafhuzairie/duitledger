import { useEffect, useRef, useState } from "react";
import Ledger from "./ledger";
import {
  money,
  months,
  plural,
  today,
  type LedgerData,
  type Save,
} from "./shared";

type Props = {
  state: LedgerData;
  save: Save;
  done: (month: string, message: string) => void;
};

export function YearCorrection(props: Props) {
  const [open, setOpen] = useState(false);
  const years = [
    ...new Set(
      props.state.entries
        .filter((e) => !e.manual)
        .map((e) => e.date.slice(0, 4)),
    ),
  ].sort();
  if (!years.length) return null;
  return (
    <>
      <div className="review-prompt">
        <span>Imported transactions · All months</span>
        <button className="button button-outline" onClick={() => setOpen(true)}>
          Bulk change year
        </button>
      </div>
      {open && (
        <YearDialog {...props} years={years} close={() => setOpen(false)} />
      )}
    </>
  );
}

function YearDialog({
  state,
  save,
  done,
  years,
  close,
}: Props & { years: string[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [from, setFrom] = useState(years[0]);
  const [to, setTo] = useState(today.slice(0, 4));
  const [account, setAccount] = useState("");
  const [month, setMonth] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [limit, setLimit] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const imported = state.entries.filter(
    (e) => !e.manual && e.date.startsWith(from + "-"),
  );
  const accounts = [...new Set(imported.map((e) => e.account))].sort();
  const scoped = imported.filter((e) => !account || e.account === account);
  const periods = [...new Set(scoped.map((e) => e.date.slice(0, 7)))].sort();
  const valid =
    /^\d{4}$/.test(to) &&
    Number(to) >= 1900 &&
    to <= today.slice(0, 4) &&
    to !== from;
  const rows = valid
    ? Ledger.yearChanges(state.entries, from, to, account, month)
    : [];
  const available = rows.filter((r) => !r.reason);
  const changes = new Map(
    available
      .filter((r) => selected.has(r.entry.id))
      .map((r) => [r.entry.id, r.date] as const),
  );
  function reset() {
    setSelected(new Set());
    setLimit(30);
    setError("");
    setConfirm(false);
  }
  async function apply() {
    if (busy || !confirm || !changes.size) return;
    setBusy(true);
    try {
      await save({
        ...state,
        entries: state.entries.map((entry) =>
          changes.has(entry.id)
            ? { ...entry, date: changes.get(entry.id)! }
            : entry,
        ),
      });
      close();
      done(
        [...changes.values()].sort().at(-1)!.slice(0, 7),
        plural(changes.size, "transaction") + " moved to " + to + ".",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
      setBusy(false);
      setConfirm(false);
    }
  }
  return (
    <dialog
      className="modal year-dialog"
      ref={dialog}
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      aria-labelledby="year-title"
    >
      <div className="modal-heading">
        <h2 id="year-title">Bulk change year</h2>
        <p>
          Only the year changes. Check the day and month against your statement.
          Manual, linked and converted entries are excluded.
        </p>
      </div>
      <div className="modal-body form-grid">
        {!confirm && (
          <>
            <div className="form-pair">
              <label className="form-field">
                From year
                <select
                  className="select-field"
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setAccount("");
                    setMonth("");
                    reset();
                  }}
                >
                  {years.map((y) => (
                    <option key={y}>{y}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                To year
                <input
                  className="field-input"
                  inputMode="numeric"
                  maxLength={4}
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    reset();
                  }}
                />
              </label>
            </div>
            <div className="form-pair">
              <label className="form-field">
                Account
                <select
                  className="select-field"
                  value={account}
                  onChange={(e) => {
                    setAccount(e.target.value);
                    setMonth("");
                    reset();
                  }}
                >
                  <option value="">All accounts</option>
                  {accounts.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Month
                <select
                  className="select-field"
                  value={month}
                  onChange={(e) => {
                    setMonth(e.target.value);
                    reset();
                  }}
                >
                  <option value="">All months</option>
                  {periods.map((m) => (
                    <option key={m} value={m}>
                      {months(m)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!valid && (
              <p>
                Enter a different year between 1900 and {today.slice(0, 4)}.
              </p>
            )}
            {rows.length > available.length && (
              <p>
                {rows.length - available.length} excluded due to possible
                duplicates or invalid dates.
              </p>
            )}
            {!!available.length && (
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={changes.size === available.length}
                  onChange={(e) =>
                    setSelected(
                      new Set(
                        e.target.checked
                          ? available.map((r) => r.entry.id)
                          : [],
                      ),
                    )
                  }
                />
                Select all {available.length} eligible transactions
              </label>
            )}
            <div>
              {rows.slice(0, limit).map(({ entry, date, reason }) => (
                <label key={entry.id} className="review-choice">
                  <input
                    type="checkbox"
                    disabled={!!reason}
                    checked={changes.has(entry.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(entry.id);
                      else next.delete(entry.id);
                      setSelected(next);
                    }}
                  />
                  <span>
                    <strong>{entry.merchant}</strong>
                    <small>
                      {entry.account} · {entry.type} · {money(entry.cents)}
                    </small>
                    <small>
                      {entry.date} → {reason || date}
                    </small>
                  </span>
                </label>
              ))}
              {rows.length > limit && (
                <button
                  className="button button-text"
                  onClick={() => setLimit(limit + 30)}
                >
                  Show more transactions
                </button>
              )}
            </div>
          </>
        )}
        {confirm && (
          <>
            <strong>
              Change {plural(changes.size, "transaction")} from {from} to {to}?
            </strong>
            <p>
              {account || "All accounts"} ·{" "}
              {month ? months(month) : "All months"}
            </p>
            <p>
              This updates your saved ledger. Amounts, categories and
              transaction types stay the same.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
      </div>
      <div className="modal-footer">
        <button
          className="button button-outline"
          disabled={busy}
          onClick={() => (confirm ? setConfirm(false) : close())}
        >
          {confirm ? "Back" : "Cancel"}
        </button>
        <button
          className="button button-primary"
          disabled={!changes.size || busy}
          onClick={() => (confirm ? apply() : setConfirm(true))}
        >
          {busy
            ? "Saving…"
            : confirm
              ? "Save changes"
              : "Review (" + changes.size + ")"}
        </button>
      </div>
    </dialog>
  );
}
