import Ledger from "./ledger";
import { useState } from "react";
import {
  labels,
  categoryScore,
  comparisonText,
  dateWarning,
  reconcile,
} from "./accuracy";
import { Edit } from "./Transactions";
import {
  type LedgerData,
  type Entry,
  type Save,
  months,
  money,
} from "./shared";

type FileRecord = LedgerData["history"][number] & {
  rows: Entry[];
  title: string;
  check: ReturnType<typeof reconcile>;
};
export function Accuracy({
  files,
  state,
  save,
}: {
  files: FileRecord[];
  state: LedgerData;
  save: Save;
}) {
  const [period, setPeriod] = useState("");
  const [filter, setFilter] = useState("Needs review");
  const [limit, setLimit] = useState(15);
  const [edit, setEdit] = useState<Entry>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const groups = new Map<string, FileRecord[]>();
  for (const file of files) {
    const dates = new Set(file.rows.map((e) => e.date.slice(0, 7)));
    const key =
      file.statementMonth ||
      (dates.size === 1 ? file.rows[0].date.slice(0, 7) : "Other");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(file);
  }
  const keys = [...groups.keys()].sort().reverse();
  const selected = groups.get(period) || files;
  const all = selected.flatMap((file) => file.rows);
  const score = categoryScore(all);
  const today = Ledger.localToday();
  const queue = selected
    .flatMap((file) =>
      file.rows.map((entry) => ({
        entry,
        warning: dateWarning(entry.date, file.statementMonth, today),
        file,
      })),
    )
    .filter(({ entry, warning }) => {
      if (filter === "Corrections")
        return (
          entry.predictedCategory &&
          entry.categoryReviewed &&
          entry.predictedCategory !== entry.category
        );
      if (filter === "All unchecked") return !entry.categoryReviewed;
      if (filter === "Date flags") return !!warning;
      return (
        warning ||
        (!entry.categoryReviewed &&
          (entry.confidence === "Low" || entry.category === "Other"))
      );
    });
  async function confirm(entry: Entry) {
    setBusy(true);
    setError("");
    try {
      await save({
        ...state,
        entries: state.entries.map((e) =>
          e.id === entry.id ? { ...e, categoryReviewed: true } : e,
        ),
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!files.length) return null;
  return (
    <section className="panel fin-card accuracy">
      <div className="check-head">
        <h2>Accuracy &amp; reconciliation</h2>
        <select
          className="select-field"
          aria-label="Accuracy period"
          value={groups.has(period) ? period : ""}
          onChange={(e) => {
            setPeriod(e.target.value);
            setLimit(15);
          }}
        >
          <option value="">All statements</option>
          {keys.map((k) => (
            <option value={k} key={k}>
              {k === "Other" ? "Mixed or unknown dates" : months(k)}
            </option>
          ))}
        </select>
      </div>
      <div className="audit-grid">
        {["Verified", "Mismatch", "Needs review", "Unverified"].map(
          (status) => (
            <div key={status} data-check={status}>
              <strong>
                {selected.filter((f) => f.check.status === status).length}
              </strong>
              {status}
            </div>
          ),
        )}
      </div>
      <small>
        Verified means parsed debit, credit and transaction totals match the
        statement, with no outstanding financial flags. Check each file in
        Import history for differences.
      </small>
      <small>
        {selected.reduce((n, f) => n + f.check.dates, 0)} date flags ·{" "}
        {selected.reduce((n, f) => n + (f.issues?.duplicates || 0), 0)}{" "}
        duplicates skipped ·{" "}
        {selected.reduce((n, f) => n + (f.issues?.invalid || 0), 0)} unreadable
        rows
      </small>
      <div className="statement-check">
        <strong>Category accuracy · {score.score}</strong>
        <span>
          {score.correct} correct out of {score.reviewed} checked ·{" "}
          {score.corrections} corrected
        </span>
        <progress
          aria-label="Category review coverage"
          value={score.reviewed}
          max={score.total || 1}
        />
        <small>
          {score.reviewed} of {score.total} predictions checked. Only reviewed
          predictions count. Older imports without saved predictions and linked
          transfers are excluded. Checking only flagged rows can skew the
          result.
        </small>
      </div>
      <details>
        <summary>Monthly trends</summary>
        <small>
          Grouped by statement month, or by activity month when all rows share
          one.
        </small>
        {keys.map((key) => {
          const group = groups.get(key)!;
          const stats = categoryScore(group.flatMap((f) => f.rows));
          return (
            <div className="fin-line" key={key}>
              <b>{key === "Other" ? "Other" : months(key)}</b>
              <span>
                {group.filter((f) => f.check.status === "Verified").length}/
                {group.length} verified
                <small>
                  {stats.score} categories · {stats.reviewed} checked ·{" "}
                  {stats.corrections} corrected
                </small>
              </span>
            </div>
          );
        })}
      </details>
      <div className="check-head">
        <h3>Review queue ({queue.length})</h3>
        <select
          className="select-field"
          aria-label="Review filter"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setLimit(15);
          }}
        >
          {["Needs review", "All unchecked", "Date flags", "Corrections"].map(
            (f) => (
              <option key={f}>{f}</option>
            ),
          )}
        </select>
      </div>
      <small>
        Low indicates an unknown merchant or category. High indicates your saved
        rule. Other predictions are medium. Dates outside the statement month
        and preceding month are flagged for review.
      </small>
      {error && <small role="alert">{error}</small>}
      {!queue.length && <small>No matching transactions.</small>}
      {queue.slice(0, limit).map(({ entry: e, warning, file }) => (
        <div className="audit-row" key={e.id}>
          <div>
            <b>
              {e.merchant} · {money(e.cents)}
            </b>
            <small>
              {e.date} · {e.account} · {file.name}
            </small>
            <span>
              {e.predictedCategory && e.predictedCategory !== e.category
                ? e.predictedCategory + " → "
                : ""}
              {e.category}
            </span>
            <small>
              {[
                warning,
                e.categoryReviewed
                  ? "Category reviewed"
                  : e.confidence
                    ? e.confidence + " confidence"
                    : "No recorded prediction",
                e.link ? "Linked transfer" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
          {!e.link && (
            <div className="check-head">
              {!e.categoryReviewed && (
                <button
                  className="button button-outline"
                  disabled={busy}
                  onClick={() => confirm(e)}
                >
                  Confirm category
                </button>
              )}
              <button
                className="button button-text"
                disabled={busy}
                onClick={() => setEdit(e)}
              >
                Edit
              </button>
            </div>
          )}
        </div>
      ))}
      {queue.length > limit && (
        <button
          className="button button-outline"
          onClick={() => setLimit(limit + 15)}
        >
          Show more
        </button>
      )}
      {edit && (
        <Edit
          entry={edit}
          state={state}
          save={save}
          close={() => setEdit(undefined)}
          done={() => setEdit(undefined)}
        />
      )}
    </section>
  );
}

export function CheckDetails({
  check,
}: {
  check: ReturnType<typeof reconcile>;
}) {
  return (
    <div className="statement-check">
      <strong>Statement / parsed {check.currency}</strong>
      {check.comparisons
        .filter(
          (c) => c.key !== "closing" || c.value != null || c.reference != null,
        )
        .map((c) => (
          <small key={c.key}>{comparisonText(c, check.currency)}</small>
        ))}
      <small>{check.warnings.join(" · ")}</small>
      <small>
        Parsed totals include duplicates and exclusions. A dash means the value
        was unavailable.
      </small>
    </div>
  );
}

export function ReferenceForm({
  file,
  save,
  busy,
}: {
  file: FileRecord;
  save: (expected: NonNullable<FileRecord["expected"]>) => Promise<void>;
  busy: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (
    !file.importId ||
    !file.check.currency ||
    file.debits == null ||
    file.credits == null
  )
    return null;
  if (!editing)
    return (
      <button
        className="button button-outline"
        disabled={busy}
        onClick={() => setEditing(true)}
      >
        Check statement totals
      </button>
    );
  return (
    <form
      className="statement-check"
      onSubmit={async (event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const expected: Record<string, number> = {};
        for (const [key, value] of fields.entries())
          if (value !== "")
            expected[key] = Math.round(
              Number(value) * (key === "count" ? 1 : 100),
            );
        await save({ ...expected, currency: file.check.currency });
        setEditing(false);
      }}
    >
      <p>
        Use the printed totals in {file.check.currency}. Leave unknown values
        blank. For cards, enter amounts owed as positive balances.
      </p>
      <div className="check-inputs">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => {
          const value =
            file.expected?.[key] ??
            (key === "debits" && file.difference != null
              ? file.debits! + file.difference
              : null);
          return (
            <label key={key} className="form-field">
              {labels[key]}
              <input
                name={key}
                className="field-input"
                type="number"
                step={key === "count" ? 1 : 0.01}
                min={key === "opening" || key === "closing" ? -1e12 : 0}
                max={1e12}
                defaultValue={
                  value == null
                    ? ""
                    : key === "count"
                      ? value
                      : (value / 100).toFixed(2)
                }
              />
            </label>
          );
        })}
      </div>
      <div className="check-head">
        <button
          type="button"
          className="button button-outline"
          disabled={busy}
          onClick={() => setEditing(false)}
        >
          Cancel
        </button>
        <button className="button button-primary" disabled={busy}>
          Save totals
        </button>
      </div>
    </form>
  );
}
