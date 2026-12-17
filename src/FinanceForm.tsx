import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LedgerData, Save } from "./shared";
export type FinanceProps = { state: LedgerData; save: Save };
export function useWrite(save: Save) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function write(next: LedgerData, done?: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await save(next);
      done?.();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return {
    write,
    busy,
    warning: error && (
      <p className="error-text" role="alert">
        {error}
      </p>
    ),
  };
}
export function Form({
  title,
  children,
  save,
  submit,
  close,
  remove,
}: {
  title: string;
  children: ReactNode;
  save: Save;
  submit: (f: FormData) => LedgerData;
  close: () => void;
  remove?: () => LedgerData;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { write, busy, warning } = useWrite(save);
  const [error, setError] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="modal finance-modal"
      aria-label={title}
      ref={ref}
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <div className="modal-heading">
        <h2>{title}</h2>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            setError("");
            void write(submit(new FormData(e.currentTarget)), close);
          } catch (err) {
            setError(String(err));
          }
        }}
      >
        <div className="modal-body form-grid">
          {children}
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          {warning}
        </div>
        <div className="modal-footer">
          {remove && (
            <button
              type="button"
              disabled={busy}
              className="button button-text"
              onClick={() => {
                if (
                  window.confirm(
                    "Remove this item? Your transactions will stay.",
                  )
                )
                  void write(remove(), close);
              }}
            >
              Remove
            </button>
          )}
          <button
            className="button button-outline"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button className="button button-primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
export function Amount({
  label,
  name,
  value,
  required = false,
  signed = false,
}: {
  label: string;
  name: string;
  value?: number;
  required?: boolean;
  signed?: boolean;
}) {
  return (
    <label className="form-field">
      {label}
      <input
        className="field-input"
        type="number"
        name={name}
        defaultValue={value == null ? "" : (value / 100).toFixed(2)}
        min={signed ? undefined : required ? 0.01 : 0}
        max="999999999"
        step="0.01"
        required={required}
      />
    </label>
  );
}
export function cents(f: FormData, key: string) {
  return f.get(key) ? Math.round(+String(f.get(key)) * 100) : undefined;
}
