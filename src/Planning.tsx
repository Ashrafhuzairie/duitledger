import { useState } from "react";
import { type Budget, type Goal, money, today, plural } from "./shared";
import {
  type FinanceProps,
  Form,
  Amount,
  cents,
  useWrite,
} from "./FinanceForm";
import { budgetStatus, cycle, recurring, shiftMonth } from "./finance";
import Ledger from "./ledger";
import { Art } from "./Overview";

export function Planning(props: FinanceProps) {
  const [tab, set] = useState("Budgets");
  return (
    <div className="finance">
      <div className="flow-switch fin-switch">
        {["Budgets", "Recurring", "Goals"].map((label) => (
          <button
            key={label}
            aria-pressed={tab === label}
            onClick={() => set(label)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "Budgets" ? (
        <Budgets {...props} />
      ) : tab === "Recurring" ? (
        <Recurring {...props} />
      ) : (
        <Goals {...props} />
      )}
    </div>
  );
}
function Budgets({ state, save }: FinanceProps) {
  const budgets = state.budgets || [];
  const [edit, set] = useState<Budget>();
  const [category, choose] = useState("");
  const [day, setDay] = useState(1);
  function open(b: Budget) {
    set(b);
    choose(b.category);
    setDay(b.day);
  }
  const categories = [
    ...new Set([
      ...Ledger.categories.filter((c) => !["Income", "Transfers"].includes(c)),
      ...state.entries
        .filter((e) => e.type === "expense")
        .map((e) => e.category),
    ]),
  ];
  const rest = budgets.filter((b) => b.id !== edit?.id);
  const history = new Map<string, number>();
  const current = cycle(today, day).start;
  for (const e of state.entries) {
    if (
      e.type !== "expense" ||
      (category && e.category !== category) ||
      e.date >= current
    )
      continue;
    const start = cycle(e.date, day).start;
    history.set(start, (history.get(start) || 0) + e.cents);
  }
  const previous = [...history.keys()].sort().reverse().slice(0, 3);
  const suggested = previous.length
    ? Math.round(
        previous.reduce((n, k) => n + history.get(k)!, 0) / previous.length,
      )
    : 0;
  return (
    <>
      <div className="fin-line">
        <p>Current cycles · based on saved expenses</p>
        <button
          className="button button-primary"
          onClick={() =>
            open({
              id: "",
              category: "",
              day: 1,
              limit: 0,
              rollover: false,
              since: "",
            })
          }
        >
          + Budget
        </button>
      </div>
      {!budgets.length && (
        <article className="panel fin-card">
          <h2>Set your spending limit</h2>
          <p>
            Start with one monthly limit, or track individual categories. Alerts
            appear at 80%, 90% and 100% as you import.
          </p>
        </article>
      )}
      <div className="fin-grid">
        {budgets.map((b) => {
          const s = budgetStatus(state.entries, b, today);
          return (
            <article className="panel fin-card" key={b.id}>
              <div className="fin-line">
                <h2>
                  <Art category={b.category || "Other"} />{" "}
                  {b.category || "All expenses"}
                </h2>
                <button className="button button-text" onClick={() => open(b)}>
                  Edit
                </button>
              </div>
              <small>
                {s.start} – {s.end}
              </small>
              <div className="fin-line">
                <strong className="fin-big">{money(s.spent)}</strong>
                <span>of {money(s.limit)}</span>
              </div>
              <progress max={s.limit} value={s.spent} />
              <div className="fin-line">
                <b>
                  {money(Math.abs(s.remaining))}{" "}
                  {s.remaining < 0 ? "over" : "left"}
                </b>
                <span
                  className={"fin-tag " + (s.percent >= 80 ? "alert-tag" : "")}
                >
                  {s.percent}% ·{" "}
                  {s.percent >= 100
                    ? "Limit reached"
                    : s.percent >= 90
                      ? "Near limit"
                      : s.percent >= 80
                        ? "Watch spending"
                        : "On track"}
                </span>
              </div>
              <small>
                {money(s.daily)} per day left
                {b.rollover ? " · " + money(s.extra) + " carried over" : ""}
              </small>
            </article>
          );
        })}
      </div>
      {edit && (
        <Form
          title={edit.id ? "Edit budget" : "New budget"}
          save={save}
          close={() => set(undefined)}
          remove={edit.id ? () => ({ ...state, budgets: rest }) : undefined}
          submit={(f) => {
            if (rest.some((b) => b.category === category))
              throw Error("Edit the existing budget for this category.");
            const rollover = f.has("rollover");
            return {
              ...state,
              budgets: [
                ...rest,
                {
                  id: edit.id || crypto.randomUUID(),
                  day,
                  category,
                  limit: cents(f, "amount")!,
                  rollover,
                  since:
                    edit.id &&
                    edit.category === category &&
                    edit.day === day &&
                    edit.rollover === rollover &&
                    edit.limit === cents(f, "amount")
                      ? edit.since
                      : current,
                },
              ],
            };
          }}
        >
          <label className="form-field">
            Category
            <select
              className="select-field"
              value={category}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">All expenses</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <Amount
            name="amount"
            label="Monthly limit (RM)"
            value={edit.limit || undefined}
            required
          />
          {!!suggested && (
            <p className="form-hint">
              Suggested {money(suggested)} based on{" "}
              {plural(previous.length, "past cycle")} with recorded purchases.
            </p>
          )}
          <label className="form-field">
            Cycle starts on day (1–28)
            <input
              className="field-input"
              type="number"
              min={1}
              max={28}
              required
              defaultValue={day}
              onChange={(e) => {
                if (e.target.checkValidity()) setDay(+e.target.value);
              }}
            />
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              name="rollover"
              defaultChecked={edit.rollover}
            />
            Roll unused money into the next cycle
          </label>
          <small>
            Rollover starts this cycle and resets when you change the budget.
            Missing statements may overstate what’s left.
          </small>
        </Form>
      )}
    </>
  );
}
function Recurring({ state, save }: FinanceProps) {
  const items = recurring(state.entries, today);
  const { write, busy, warning } = useWrite(save);
  const status = (key: string) => state.recurring?.[key] || "Suggested";
  const confirmed = items.filter((r) => status(r.key) === "Confirmed");
  const amount = confirmed.reduce((n, r) => n + r.last.cents, 0);
  return (
    <section className="panel fin-card">
      <span className="fin-tag">Confirmed monthly payments</span>
      <strong className="fin-big">{money(amount)} / month</strong>
      <small>{money(amount * 12)} annual estimate · latest MYR prices</small>
      <p>
        Based on three consecutive monthly purchases at the same merchant and
        account, with similar dates and amounts. Confirm actual commitments.
        Dates are estimates.
      </p>
      {!items.length && <p>No monthly patterns detected yet.</p>}
      {warning}
      {items.map(({ last, key, next, increase, late }) => (
        <div className="fin-line" key={key}>
          <span>
            <b>{last.merchant}</b> · {money(last.cents)}
            <small>
              {last.account} ·{" "}
              {late
                ? "Check for a missing or cancelled payment"
                : "Expected " + next}
              {increase ? " · Price increased" : ""}
            </small>
          </span>
          <select
            className="select-field"
            aria-label={"Recurring status for " + last.merchant}
            disabled={busy}
            value={status(key)}
            onChange={(e) =>
              void write({
                ...state,
                recurring: { ...state.recurring, [key]: e.target.value },
              })
            }
          >
            <option>Suggested</option>
            <option>Confirmed</option>
            <option>Ignore</option>
          </select>
        </div>
      ))}
    </section>
  );
}
function Goals({ state, save }: FinanceProps) {
  const goals = state.goals || [];
  const [edit, set] = useState<Goal>();
  const rest = goals.filter((g) => g.id !== edit?.id);
  return (
    <>
      <div className="fin-line">
        <p>
          Track savings separately from cash flow. Update saved amounts as you
          contribute.
        </p>
        <button
          className="button button-primary"
          onClick={() =>
            set({
              name: "",
              id: "",
              target: 0,
              saved: 0,
              monthly: 0,
              deadline: "",
            })
          }
        >
          + Goal
        </button>
      </div>
      {!goals.length && (
        <article className="panel fin-card">
          <h2>What are you saving for?</h2>
          <p>
            Add a target and deadline to see your recommended monthly
            contribution.
          </p>
        </article>
      )}
      <div className="fin-grid">
        {goals.map((g) => {
          const left = Math.max(0, g.target - g.saved);
          const months = Math.max(
            1,
            (+g.deadline.slice(0, 4) - +today.slice(0, 4)) * 12 +
              Number(g.deadline.slice(5, 7)) -
              Number(today.slice(5, 7)) +
              1,
          );
          const duration = g.monthly ? Math.ceil(left / g.monthly) : 0;
          return (
            <article key={g.id} className="panel fin-card">
              <div className="fin-line">
                <h2>{g.name}</h2>
                <button className="button button-text" onClick={() => set(g)}>
                  Update
                </button>
              </div>
              <strong className="fin-big">{money(g.saved)}</strong>
              <small>
                of {money(g.target)} · {Math.floor((g.saved * 100) / g.target)}%
              </small>
              <progress max={g.target} value={g.saved} />
              <b>
                {!left
                  ? "Goal reached"
                  : g.deadline < today
                    ? "Target date passed"
                    : money(Math.ceil(left / months)) +
                      " / month starting this month"}
              </b>
              <small>
                Target {g.deadline}
                {left > 0 && duration > 0
                  ? " · At your pace " +
                    (duration > 1200
                      ? "over 100 years"
                      : shiftMonth(today, duration - 1).slice(0, 7))
                  : ""}
              </small>
            </article>
          );
        })}
      </div>
      {edit && (
        <Form
          title={edit.id ? "Update goal" : "New savings goal"}
          close={() => set(undefined)}
          save={save}
          remove={edit.id ? () => ({ ...state, goals: rest }) : undefined}
          submit={(f) => {
            const name = String(f.get("name")).trim();
            if (!name) throw Error("Name your goal.");
            return {
              ...state,
              goals: [
                ...rest,
                {
                  id: edit.id || crypto.randomUUID(),
                  name,
                  target: cents(f, "target")!,
                  saved: cents(f, "saved") || 0,
                  monthly: cents(f, "monthly") || 0,
                  deadline: String(f.get("deadline")),
                },
              ],
            };
          }}
        >
          <label className="form-field">
            Name
            <input
              className="field-input"
              name="name"
              maxLength={60}
              defaultValue={edit.name}
              required
            />
          </label>
          <div className="form-pair">
            <Amount
              required
              name="target"
              label="Target (RM)"
              value={edit.target || undefined}
            />
            <Amount
              name="saved"
              label="Already saved (RM)"
              value={edit.saved}
            />
          </div>
          <Amount
            name="monthly"
            label="Planned monthly deposit (RM)"
            value={edit.monthly || undefined}
          />
          <label className="form-field">
            Target date
            <input
              className="field-input"
              name="deadline"
              type="date"
              max="2200-12-31"
              required
              defaultValue={edit.deadline}
            />
          </label>
        </Form>
      )}
    </>
  );
}
