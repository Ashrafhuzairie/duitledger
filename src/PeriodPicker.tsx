import { useState, useEffect, useRef } from "react";
import Ledger from "./ledger";
import { type Entry, today, thisMonth, months, formatDate } from "./shared";

export type Period = ReturnType<typeof Ledger.calendarPeriod>;
export function periodLabel({ start, end, mode }: Period) {
  if (mode === "Month") return months(start.slice(0, 7));
  if (mode === "Year") return start.slice(0, 4);
  const first =
    formatDate(start) +
    (start.slice(0, 4) === end.slice(0, 4) ? "" : " " + start.slice(0, 4));
  return (
    (start === end ? "" : first + " – ") +
    formatDate(end) +
    " " +
    end.slice(0, 4)
  );
}
function ago(days: number) {
  const date = new Date(today);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}
type Props = {
  entries: Entry[];
  period: Period;
  options: string[];
  apply: (period: Period) => void;
};
export function PeriodPicker(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="month-control period-button"
        id="month-control"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <i className="icon" aria-hidden="true">
          &#xe10a;
        </i>
        <span>{periodLabel(props.period)}</span>
        <i className="icon chevron" aria-hidden="true">
          &#xe136;
        </i>
      </button>
      {open && <Picker {...props} close={() => setOpen(false)} />}
    </>
  );
}
function Picker({
  entries,
  period,
  options,
  apply,
  close,
}: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const [draft, setDraft] = useState(period);
  const { start, end, mode } = draft;
  const years = [...new Set(options.map((m) => m.slice(0, 4)))];
  const earliest = entries.reduce(
    (date, e) => (e.date < date ? e.date : date),
    today,
  );
  const latest = entries.reduce(
    (date, e) => (e.date > date ? e.date : date),
    today,
  );
  const presets: [string, string, string][] = [
    ["Last 7 days", ago(6), today],
    ["Last 30 days", ago(29), today],
    ["Year to date", today.slice(0, 4) + "-01-01", today],
    ["All time", earliest, latest],
  ];
  const valid =
    start.length === 10 &&
    end.length === 10 &&
    start <= end &&
    Ledger.readDate(start) &&
    Ledger.readDate(end);
  return (
    <dialog
      ref={ref}
      className="modal period-picker"
      aria-labelledby="period-title"
      onClose={close}
    >
      <div className="modal-heading">
        <h2 id="period-title">Date range</h2>
        <p>Applies to Overview and Transactions.</p>
      </div>
      <div className="modal-body form-grid">
        <div className="flow-switch" role="group" aria-label="Period">
          {["Month", "Year", "Custom"].map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                if (m === mode) return;
                const anchor =
                  start.length === 10 && Ledger.readDate(start)
                    ? start.slice(0, 7)
                    : thisMonth;
                const activeMonth =
                  mode === "Year"
                    ? options.find((month) =>
                        month.startsWith(anchor.slice(0, 4)),
                      ) || anchor
                    : anchor;
                setDraft(
                  m === "Custom"
                    ? { ...draft, mode: m }
                    : Ledger.calendarPeriod(
                        m === "Year" ? anchor.slice(0, 4) : activeMonth,
                      ),
                );
              }}
            >
              {m}
            </button>
          ))}
        </div>
        {mode === "Custom" ? (
          <div className="form-pair">
            <label className="form-field">
              From
              <input
                className="field-input"
                type="date"
                min="1900-01-01"
                max="2200-12-31"
                value={start}
                onChange={(e) => setDraft({ ...draft, start: e.target.value })}
              />
            </label>
            <label className="form-field">
              Through
              <input
                className="field-input"
                type="date"
                min="1900-01-01"
                max="2200-12-31"
                value={end}
                onChange={(e) => setDraft({ ...draft, end: e.target.value })}
              />
            </label>
          </div>
        ) : (
          <label className="form-field">
            {mode}
            <select
              className="select-field"
              id="month"
              value={start.slice(0, mode === "Month" ? 7 : 4)}
              onChange={(e) => setDraft(Ledger.calendarPeriod(e.target.value))}
            >
              {[
                ...new Set([
                  ...(mode === "Month" ? options : years),
                  start.slice(0, mode === "Month" ? 7 : 4),
                ]),
              ]
                .sort()
                .reverse()
                .map((k) => (
                  <option key={k} value={k}>
                    {mode === "Month" ? months(k) : k}
                  </option>
                ))}
            </select>
          </label>
        )}
        {!valid && (
          <p role="alert" className="error-text">
            Choose both dates with the end on or after the start.
          </p>
        )}
        <div className="period-presets">
          {presets.map(([label, a, b]) => (
            <button
              key={label}
              className="button button-outline"
              aria-pressed={mode === "Custom" && start === a && end === b}
              onClick={() => setDraft({ mode: "Custom", start: a, end: b })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="modal-footer">
        <button className="button button-outline" onClick={close}>
          Cancel
        </button>
        <button
          disabled={!valid}
          className="button button-primary"
          onClick={() => {
            apply(draft);
            close();
          }}
        >
          Apply dates
        </button>
      </div>
    </dialog>
  );
}
