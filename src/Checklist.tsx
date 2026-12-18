import { ChecklistEditor } from "./ChecklistEditor";
import { useState } from "react";
import { statementChecklist, shiftMonth } from "./finance";
import { type FinanceProps, useWrite } from "./FinanceForm";
import { months, plural, thisMonth } from "./shared";

export function Checklist({
  state,
  save,
  initial,
  open,
}: FinanceProps & { initial: string; open: () => void }) {
  const [editing, edit] = useState(false);
  const [month, setMonth] = useState(initial);
  const { write, busy, warning } = useWrite(save);
  const rows = statementChecklist(state, month);
  const due = rows.filter((r) => r.status !== "Not due").length;
  const done = rows.filter((r) =>
    ["Imported", "Verified"].includes(r.status),
  ).length;
  const pending = rows.filter((r) => r.status === "Pending").length;
  const review = due - done - pending;
  function move(n: number) {
    setMonth(shiftMonth(month + "-01", n).slice(0, 7));
  }
  return (
    <section
      className="panel fin-card checklist"
      aria-labelledby="checklist-title"
    >
      <div className="check-head">
        <h2 id="checklist-title">Statement checklist</h2>
        <button
          className="button button-outline"
          disabled={busy}
          onClick={() => edit(true)}
        >
          Edit checklist
        </button>
        {editing && (
          <ChecklistEditor
            state={state}
            save={save}
            close={() => edit(false)}
          />
        )}
        <div className="check-period">
          <button
            aria-label="Previous month"
            disabled={month === "1900-01"}
            onClick={() => move(-1)}
          >
            ‹
          </button>
          <input
            aria-label="Checklist month"
            type="month"
            value={month}
            min="1900-01"
            max="2200-12"
            onChange={(e) => {
              if (
                e.target.validity.valid &&
                /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)
              )
                setMonth(e.target.value);
            }}
          />
          <button
            aria-label="Next month"
            disabled={month === "2200-12"}
            onClick={() => move(1)}
          >
            ›
          </button>
        </div>
      </div>
      {rows.length > 0 ? (
        <>
          <div className="check-head" aria-live="polite">
            <b>
              {due ? done + " of " + due + " checked" : "No statements due"}
            </b>
            <small>
              {pending} pending · {review} to review
            </small>
          </div>
          <progress
            aria-label="Statements checked"
            max={due || 1}
            value={done}
          />
          <div>
            {rows.map((r) => (
              <details className="check-row" key={r.key}>
                <summary>
                  <span className="check-dot" data-status={r.status}>
                    {r.status === "Review"
                      ? "!"
                      : r.status === "Pending"
                        ? ""
                        : r.status === "Not due"
                          ? "–"
                          : "✓"}
                  </span>
                  <span>
                    {r.name}
                    {r.closingDate && <small>Closes {r.closingDate}</small>}
                    <small>
                      {r.count
                        ? plural(r.count, "transaction") +
                          (r.sources.length
                            ? " · " + plural(r.sources.length, "file")
                            : " · Older import")
                        : "No imported rows"}
                    </small>
                  </span>
                  <span
                    className={
                      "fin-tag " + (r.status === "Review" ? "alert-tag" : "")
                    }
                  >
                    {r.status === "Verified" ? "Manually checked" : r.status}
                  </span>
                  <span aria-hidden="true">⌄</span>
                </summary>
                <div className="check-info">
                  {r.name !== r.account && <p>Import account · {r.account}</p>}
                  {r.sources.map((f) => (
                    <p key={f.importId}>
                      {f.name} · Uploaded {f.date}
                      <small>
                        {f.statementMonth
                          ? "Statement month"
                          : "Based on transaction dates"}
                        {f.partial ? " · Some rows skipped" : ""}· Totals{" "}
                        {f.checkStatus}
                      </small>
                    </p>
                  ))}
                  {!!r.legacy && (
                    <p>
                      Older entries have no file link. Check your statement
                      against Transactions before marking this account verified.
                    </p>
                  )}
                  {!r.count && !r.marked && (
                    <button className="button button-outline" onClick={open}>
                      Import statements
                    </button>
                  )}
                  {r.status !== "Imported" && (
                    <button
                      className="button button-text"
                      disabled={busy}
                      onClick={() => {
                        const checks = { ...state.statementChecks };
                        if (r.marked) delete checks[r.key];
                        else checks[r.key] = r.signature;
                        void write({ ...state, statementChecks: checks });
                      }}
                    >
                      {r.marked
                        ? "Undo mark"
                        : r.count
                          ? "Mark checked"
                          : "Not due this month"}
                    </button>
                  )}
                </div>
              </details>
            ))}
          </div>
          <small>
            Imported means a file added transactions for {months(month)}. Check
            the file for full coverage. When the statement month is unknown,
            transaction dates and your closing day are used.
          </small>
        </>
      ) : (
        <p>
          No accounts tracked this month. Select Edit checklist to add or enable
          a bank, card or e-wallet.
        </p>
      )}
      {warning}
      <div className="check-head">
        <a className="button button-outline" href="#wallets">
          Manage accounts
        </a>
        {month !== thisMonth && (
          <button
            className="button button-text"
            onClick={() => setMonth(thisMonth)}
          >
            This month
          </button>
        )}
      </div>
    </section>
  );
}
