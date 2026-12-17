import Ledger from "./ledger";
import { type LedgerData, money, today, formatDate } from "./shared";
import { budgetStatus, recurring, shiftMonth } from "./finance";
import type { Period } from "./PeriodPicker";
export type Drill = {
  account?: string;
  merchant?: string;
  category?: string;
  date?: string;
  type?: string;
};
export function Insights({
  state,
  period,
  drill,
}: {
  state: LedgerData;
  period: Period;
  drill: (d: Drill) => void;
}) {
  const stats = Ledger.rangeStats(state.entries, period, today);
  const byShop = new Map<string, number>(),
    byDay = new Map<string, number>();
  for (const e of stats.spending) {
    byShop.set(e.merchant, (byShop.get(e.merchant) || 0) + e.cents);
    byDay.set(e.date, (byDay.get(e.date) || 0) + e.cents);
  }
  const shops = [...byShop].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const peak = [...byDay].sort((a, b) => b[1] - a[1])[0];
  const budget = state.budgets
    ?.map((b) => ({
      ...budgetStatus(state.entries, b, today),
      category: b.category,
    }))
    .sort((a, b) => b.percent - a.percent)[0];
  const upcoming = recurring(state.entries, today)
    .filter((r) => state.recurring?.[r.key] === "Confirmed" && !r.late)
    .sort((a, b) => a.next.localeCompare(b.next))[0];
  const goals = state.goals || [];
  const closest = goals
    .filter((g) => g.saved < g.target)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  const day = 86400000;
  const before = (d: string, n: number) =>
    new Date(Date.parse(d) - n * day).toISOString().slice(0, 10);
  const end = Ledger.inPeriod(today, period) ? today : period.end;
  const previousEnd = before(period.start, 1);
  const previousStart =
    period.mode === "Year"
      ? shiftMonth(period.start, -12)
      : period.mode === "Month"
        ? shiftMonth(period.start, -1)
        : before(period.start, stats.dayCount);
  const comparisonEnd =
    end !== period.end && period.mode !== "Custom"
      ? shiftMonth(end, period.mode === "Year" ? -12 : -1)
      : previousEnd;
  const previous = state.entries
    .filter(
      (e) =>
        e.type === "expense" &&
        e.date >= previousStart &&
        e.date <= comparisonEnd,
    )
    .reduce((n, e) => n + e.cents, 0);
  const count = (Date.parse(end) - Date.parse(period.start)) / day + 1;
  const days =
    count <= 366
      ? Array.from({ length: count }, (_, i) => before(period.start, -i))
      : [];
  return (
    <div className="fin-grid insights">
      <section className="panel fin-card">
        <h2>At a glance</h2>
        {!!stats.income && (
          <div className="fin-line">
            <span>Net savings rate</span>
            <b>{((100 * stats.net) / stats.income).toFixed(1)}%</b>
          </div>
        )}
        {!!previous && (
          <div className="fin-line">
            <span>
              Spending change
              <small>
                vs {previousStart} – {comparisonEnd}
              </small>
            </span>
            <b>
              {stats.total >= previous ? "+" : "−"}
              {money(Math.abs(stats.total - previous))}
            </b>
          </div>
        )}
        {peak ? (
          <button
            className="fin-line drill"
            onClick={() => drill({ date: peak[0], type: "expense" })}
          >
            <span>
              Highest spending day<small>{peak[0]}</small>
            </span>
            <b>{money(peak[1])}</b>
          </button>
        ) : (
          <p>No spending in this period.</p>
        )}
        {budget && (
          <a className="fin-line" href="#plan">
            <span>
              Current budget · {budget.category || "All expenses"}
              <small>{money(budget.daily)} per day left</small>
            </span>
            <b>{budget.percent}% used</b>
          </a>
        )}
        {upcoming && (
          <a className="fin-line" href="#plan">
            <span>
              Next estimated bill · {upcoming.last.merchant}
              <small>{upcoming.next}</small>
            </span>
            <b>{money(upcoming.last.cents)}</b>
          </a>
        )}
        {closest && (
          <a href="#plan" className="fin-line">
            <span>
              {closest.name}
              <small>Goal · {closest.deadline}</small>
            </span>
            <b>{money(closest.target - closest.saved)} left</b>
          </a>
        )}
        {!budget && (
          <a className="button button-outline" href="#plan">
            Set a spending budget →
          </a>
        )}
      </section>
      <section className="panel fin-card">
        <h2>Top merchants</h2>
        {shops.map(([merchant, cents]) => (
          <button
            className="fin-line drill"
            onClick={() => drill({ merchant, type: "expense" })}
            key={merchant}
          >
            <span>{merchant}</span>
            <b>{money(cents)} ›</b>
          </button>
        ))}
        {!shops.length && (
          <p>Merchant totals appear after you record expenses.</p>
        )}
        {!!peak && !!days.length && (
          <details>
            <summary>Daily spending heatmap</summary>
            <p>
              Darker cells mean more spending. Select a day to see purchases.
            </p>
            <div className="heat">
              {days.map((d) => (
                <button
                  disabled={!byDay.has(d)}
                  key={d}
                  title={d + " · " + money(byDay.get(d) || 0)}
                  aria-label={d + " · " + money(byDay.get(d) || 0)}
                  style={{
                    opacity: byDay.has(d)
                      ? 0.35 + 0.65 * (byDay.get(d)! / peak[1])
                      : 0.1,
                  }}
                  onClick={() => drill({ date: d, type: "expense" })}
                />
              ))}
            </div>
            <small>
              {formatDate(days[0])} – {formatDate(days.at(-1)!)}
            </small>
          </details>
        )}
      </section>
    </div>
  );
}
