import { Accuracy, CheckDetails, ReferenceForm } from "./AccuracyReport";
import { checkedHistory } from "./accuracy";
import { filenameMonth, statementLabel } from "./statementLabel";
import { useState } from "react";
import { gaps, undoImport } from "./finance";
import { type LedgerData, type Save, plural, money } from "./shared";

export function History({ state, save }: { state: LedgerData; save: Save }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const history = checkedHistory(state).map(({ file: b, rows, check }) => {
    const hint =
      !b.statementMonth && !b.monthCleared ? filenameMonth(b.name) : "";
    return {
      ...b,
      rows,
      hint,
      check,
      ...statementLabel(b.statementMonth || hint, rows, b.source),
    };
  });
  const missing = gaps(state.entries);
  async function undo(id: string, batch = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const selected = history.filter((b) =>
        batch ? b.batchId === id : b.importId === id,
      );
      if (!selected.length || !id) return;
      if (
        batch &&
        !window.confirm(
          "Remove all " +
            selected.reduce((sum, b) => sum + b.count, 0) +
            " transactions from these files, including later edits? Linked transfers will be unpaired.\n" +
            selected.map((b) => b.title + " · " + b.name).join("\n"),
        )
      )
        return;
      await save(
        selected.reduce((data, b) => undoImport(data, b.importId!), state),
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Accuracy files={history} state={state} save={save} />
      <section className="panel fin-card">
        <h2>Import history</h2>
        {!!missing.length && (
          <details>
            <summary>Possible statement gaps ({missing.length})</summary>
            <p>
              No imported activity between populated months. Check your
              statements before importing.
            </p>
            {missing.map((g) => (
              <small key={g.account + g.start}>
                {g.account} · {g.start}
                {g.end !== g.start ? " – " + g.end : ""}
              </small>
            ))}
          </details>
        )}
        {error && <p role="alert">{error}</p>}
        {!state.history.length && (
          <p>Your completed imports will appear here.</p>
        )}
        {!!history.length && (
          <p>
            Expand a file to preview saved transactions. Activity dates cover
            the saved rows. Original files are not stored.
          </p>
        )}
        {history.map((b, i) => (
          <details className="batch" key={b.importId || i}>
            <summary>
              <span className="audit-tag" data-check={b.check.status}>
                {b.check.status}
              </span>{" "}
              {b.title}
              {b.hint && " · From filename"}
              <small>
                {b.name} · {plural(b.count, "transaction")} · Imported {b.date}
              </small>
            </summary>
            <small>
              {b.source}
              {b.span && " · Activity " + b.span}
            </small>
            <CheckDetails check={b.check} />
            <ReferenceForm
              file={b}
              busy={busy}
              save={async (expected) => {
                if (busy) return;
                setBusy(true);
                setError("");
                try {
                  const history = state.history.map((file) => {
                    if (file.importId !== b.importId) return file;
                    const next = {
                      ...file,
                      expected,
                      difference:
                        expected.debits == null
                          ? null
                          : expected.debits - file.debits!,
                    };
                    return next;
                  });
                  await save({ ...state, history });
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            />
            {b.batchId &&
              state.history.filter((h) => h.batchId === b.batchId).length >
                1 && (
                <button
                  className="button button-outline"
                  disabled={busy}
                  onClick={() => undo(b.batchId!, true)}
                >
                  Undo entire batch (
                  {state.history.filter((h) => h.batchId === b.batchId).length}{" "}
                  files)
                </button>
              )}
            {b.importId ? (
              <Batch rows={b.rows} batch={b} busy={busy} undo={undo} />
            ) : (
              <p>
                Legacy import. Individual transactions can be edited in
                Transactions.
              </p>
            )}
          </details>
        ))}
      </section>
    </>
  );
}
function Batch({
  rows,
  batch: b,
  busy,
  undo,
}: {
  rows: LedgerData["entries"];
  batch: LedgerData["history"][number];
  busy: boolean;
  undo: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [limit, setLimit] = useState(25);

  return (
    <>
      {Object.entries(b.issues || {})
        .filter(([, n]) => n > 0)
        .map(([k, n]) => (
          <small key={k}>
            {k} · {n}
          </small>
        ))}
      {rows.slice(0, limit).map((e) => (
        <div className="fin-line" key={e.id}>
          <span>
            {e.merchant}
            <small>
              {e.date} · {e.account} · {e.category}
            </small>
          </span>
          {money(e.cents)}
        </div>
      ))}
      {rows.length > limit && (
        <button
          className="button button-text"
          onClick={() => setLimit(limit + 25)}
        >
          Show more
        </button>
      )}
      {confirm ? (
        <>
          <p>
            Remove all {rows.length} entries from this file, including later
            edits? Linked transfers will be unpaired. Saved rules will stay.
          </p>
          <button
            disabled={busy}
            className="button button-outline"
            onClick={() => setConfirm(false)}
          >
            Cancel
          </button>
          <button
            disabled={busy}
            className="button button-primary"
            onClick={() => undo(b.importId!)}
          >
            Remove import
          </button>
        </>
      ) : (
        <button
          className="button button-outline"
          onClick={() => setConfirm(true)}
        >
          Undo import
        </button>
      )}
    </>
  );
}
