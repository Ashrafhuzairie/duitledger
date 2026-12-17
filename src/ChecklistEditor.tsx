import { useRef, useState, useEffect } from "react";
import { checklistItems } from "./finance";
import { type ChecklistItem } from "./shared";
import { type FinanceProps, useWrite } from "./FinanceForm";

export function ChecklistEditor({
  state,
  save,
  close,
}: FinanceProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState(() => checklistItems(state));
  const [removed, setRemoved] = useState(state.checklist?.removed || []);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const { write, busy, warning } = useWrite(save);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function add(account: string) {
    account = account.trim();
    if (!account) return setError("Enter an account label.");
    if (items.some((i) => i.account.toLowerCase() === account.toLowerCase()))
      return setError("That account is already listed.");
    setItems([...items, { account, label: account, enabled: true }]);
    setRemoved(removed.filter((n) => n !== account));
    setName("");
    setError("");
  }
  function update(index: number, patch: Partial<ChecklistItem>) {
    setItems(
      items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
    setError("");
  }
  function move(index: number, delta: number) {
    const next = items.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    setItems(next);
  }
  function submit() {
    if (name.trim())
      return setError(
        "Select Add to include the new account or clear its name.",
      );
    const clean = items.map((i) => ({ ...i, label: i.label.trim() }));
    if (
      clean.some((i) => !i.label) ||
      new Set(clean.map((i) => i.label.toLowerCase())).size !== clean.length
    )
      return setError("Give each item a unique display name.");
    const invalid = clean.find((i) => i.start && i.end && i.start > i.end);
    if (invalid)
      return setError("Check the tracking dates for " + invalid.label + ".");
    void write({ ...state, checklist: { items: clean, removed } }, close);
  }
  return (
    <dialog
      aria-labelledby="edit-check-title"
      ref={dialog}
      className="modal checklist-editor"
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <div className="modal-heading">
        <h2 id="edit-check-title">Edit checklist</h2>
        <p>
          Tick accounts to track each month. Changes only affect your checklist.
          Transactions and import history stay intact.
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="modal-body form-grid">
          <div className="check-add">
            <input
              className="field-input"
              aria-label="New account label"
              placeholder="Bank, card or e-wallet"
              maxLength={50}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add(name);
                }
              }}
            />
            <button
              type="button"
              className="button button-outline"
              onClick={() => add(name)}
            >
              + Add
            </button>
          </div>
          {items.map((item, index) => (
            <article className="check-item" key={item.account}>
              <div className="check-add">
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) =>
                      update(index, { enabled: e.target.checked })
                    }
                  />
                  {item.label || item.account}
                </label>
                {[-1, 1].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    className="button button-outline"
                    disabled={
                      index + delta < 0 || index + delta >= items.length
                    }
                    onClick={() => move(index, delta)}
                    aria-label={
                      "Move " + item.account + (delta === 1 ? " down" : " up")
                    }
                  >
                    {delta === 1 ? "↓" : "↑"}
                  </button>
                ))}
              </div>
              <details>
                <summary>Rename &amp; schedule</summary>
                <div className="form-grid">
                  <label className="form-field">
                    Display name
                    <input
                      maxLength={50}
                      className="field-input"
                      value={item.label}
                      onChange={(e) => update(index, { label: e.target.value })}
                    />
                  </label>
                  <small>
                    Use “{item.account}” as the account label when importing.
                  </small>
                  <label className="form-field">
                    Closing day (optional)
                    <input
                      type="number"
                      className="field-input"
                      placeholder="End of month"
                      min={1}
                      max={31}
                      value={item.closing ?? ""}
                      onChange={(e) =>
                        update(index, {
                          closing: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                    />
                  </label>
                  <small>
                    After this day, transactions count toward the next
                    statement. An explicit statement month takes priority.
                  </small>
                  <div className="form-pair">
                    {(["start", "end"] as const).map((field) => (
                      <label key={field} className="form-field">
                        {field === "start" ? "From" : "Through"} (optional)
                        <input
                          type="month"
                          min="1900-01"
                          max="2200-12"
                          className="field-input"
                          value={item[field] || ""}
                          onChange={(e) =>
                            update(index, { [field]: e.target.value })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => {
                      setRemoved([...removed, item.account]);
                      setItems(items.filter((i) => i !== item));
                      setError("");
                    }}
                  >
                    Remove from checklist
                  </button>
                </div>
              </details>
            </article>
          ))}
          {!!removed.length && (
            <details>
              <summary>Removed accounts ({removed.length})</summary>
              {removed.map((n) => (
                <button
                  className="button button-text"
                  key={n}
                  type="button"
                  onClick={() => add(n)}
                >
                  Restore {n}
                </button>
              ))}
            </details>
          )}
        </div>
        <div className="modal-footer">
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          {warning}
          <button
            className="button button-outline"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button className="button button-primary" disabled={busy}>
            Save changes
          </button>
        </div>
      </form>
    </dialog>
  );
}
