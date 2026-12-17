import type { Drill } from "./Insights";
import { type Period, periodLabel } from "./PeriodPicker";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import Ledger from "./ledger";
import { setUpChart } from "./chart";
import {
  type LedgerData,
  icons,
  months,
  formatDate,
  today,
  thisMonth,
  shortMonth,
  plural,
  categoryKey,
  categoryArtwork,
  categoryTone,
  money,
  moneyNumber,
} from "./shared";
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <i className="icon" aria-hidden="true">
      {String.fromCodePoint(icons[name])}
    </i>
  );
}
export function Art({ category }: { category: string }) {
  const key = categoryKey(category);
  const i = categoryArtwork.indexOf(key);
  return (
    <span
      aria-hidden="true"
      className="category-art"
      style={
        {
          "--tile-x": ((i % 4) * 100) / 3 + "%",
          "--tile-y": (Math.floor(i / 4) * 100) / 3 + "%",
          "--art-hue": "var(--hue-" + key + ")",
        } as CSSProperties
      }
    />
  );
}
function Metric({
  title,
  value,
  detail,
  symbol,
  add,
}: {
  title: string;
  value: number;
  detail: string;
  add?: () => void;
  symbol: keyof typeof icons;
}) {
  return (
    <article
      className={"metric" + (symbol === "banknote" ? " metric-primary" : "")}
    >
      <div className="metric-top">
        {title}
        {add ? (
          <button className="button button-text add-income" onClick={add}>
            + Add income
          </button>
        ) : (
          <span className="metric-icon">
            <Icon name={symbol} />
          </span>
        )}
      </div>
      <div className="metric-value">
        {value < 0 ? "−" : ""}
        <span className="currency">RM</span>
        {moneyNumber.format(Math.abs(value) / 100)}
      </div>
      <p className="metric-detail">{detail}</p>
    </article>
  );
}
export function Overview({
  state,
  period,
  selectMonth,
  drill,
  theme,
  add,
}: {
  state: LedgerData;
  period: Period;
  selectMonth: (month: string) => void;
  drill: (d: Drill) => void;
  theme: string;
  add: () => void;
}) {
  const stats = Ledger.rangeStats(state.entries, period, today);
  const month = period.start.slice(0, 7);
  const frequency = stats.monthly ? "Monthly" : "Daily";
  const crossYear = period.start.slice(0, 4) !== period.end.slice(0, 4);
  const labels = stats.keys.map((key) =>
    stats.monthly
      ? months(key)
      : formatDate(key) + (crossYear ? " " + key.slice(0, 4) : ""),
  );
  const ticks = stats.keys.map((key) =>
    stats.monthly
      ? months(key).slice(0, 3) + (crossYear ? " ’" + key.slice(2, 4) : "")
      : period.mode === "Month"
        ? String(Number(key.slice(8)))
        : formatDate(key),
  );
  const [mode, setMode] = useState<"income" | "expense">();
  const incoming = mode ? mode === "income" : !stats.total && !!stats.income;
  const caption =
    frequency +
    (incoming ? " income" : " expenses") +
    " · " +
    periodLabel(period);
  const total = incoming ? stats.income : stats.total;
  const values = incoming ? stats.incomeValues : stats.values;
  const groups = incoming ? stats.sources : stats.categories;
  const tone = (category: string) =>
    incoming
      ? categoryTone(
          [
            "income",
            "transport",
            "shopping",
            "entertainment",
            "bills",
            "dining",
            "other",
          ][Ledger.incomeSources.indexOf(category)] || "other",
        )
      : categoryTone(category);
  const canvas = useRef<HTMLCanvasElement>(null),
    tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (canvas.current && tip.current)
      return setUpChart(canvas.current, tip.current, values, labels, ticks);
  }, [period, theme, state, incoming]);
  const previousMonth = Ledger.earlierMonth(month);
  const previous = state.entries.filter(
    (entry) => entry.type === "expense" && entry.date.startsWith(previousMonth),
  );
  const previousTotal = previous.reduce((sum, entry) => sum + entry.cents, 0);
  let detail = stats.total
    ? plural(stats.spending.length, "purchase") +
      " · " +
      money(stats.dailyAverage) +
      " daily"
    : "No purchases in this period";
  if (
    period.mode === "Month" &&
    previousTotal &&
    stats.total &&
    month < thisMonth
  ) {
    const change = Math.round(
      (Math.abs(stats.total - previousTotal) / previousTotal) * 100,
    );
    detail = change
      ? change +
        (stats.total > previousTotal ? "% more than " : "% less than ") +
        months(previousMonth, shortMonth)
      : "About the same as " + months(previousMonth, shortMonth);
  }
  const categories = groups.slice(0, 5);
  if (groups.length > 5) {
    categories.push([
      "Remaining",
      groups.slice(5).reduce((sum, entry) => sum + entry[1], 0),
    ]);
  }
  let angle = 0;
  const stops = categories.map(([category, cents]) => {
    const start = angle;
    angle += (cents / total) * 360;
    return tone(category) + " " + start + "deg " + Math.min(360, angle) + "deg";
  });
  return (
    <>
      <section className="metrics" aria-label="Period totals">
        <Metric
          title="Net cash flow"
          value={stats.net}
          detail={
            stats.net < 0
              ? "Expenses exceed income"
              : stats.income
                ? Math.round((stats.net / stats.income) * 100) +
                  "% of income left"
                : "Income minus expenses"
          }
          symbol="banknote"
        />
        <Metric
          title="Income"
          value={stats.income}
          detail={
            stats.incomeCount
              ? plural(stats.incomeCount, "payment") + " received"
              : "No income recorded"
          }
          symbol="bank"
          add={add}
        />
        <Metric
          title="Expenses"
          value={stats.total}
          detail={detail}
          symbol="receipt"
        />
      </section>
      {!!state.entries.length && (
        <div className="charts">
          <section className="panel chart-panel">
            <div className="panel-heading">
              <div>
                <h2>{incoming ? "Income" : "Spending"} activity</h2>
                <p>{caption}</p>
              </div>
              <div className="flow-switch" role="group" aria-label="Chart type">
                <button
                  aria-pressed={!incoming}
                  onClick={() => setMode("expense")}
                >
                  Expenses
                </button>
                <button
                  aria-pressed={incoming}
                  onClick={() => setMode("income")}
                >
                  Income
                </button>
              </div>
            </div>
            <div className="chart-frame">
              {total ? (
                <>
                  <canvas
                    id="spending-chart"
                    ref={canvas}
                    role="img"
                    aria-label={caption}
                  />
                  <div
                    id="chart-tooltip"
                    ref={tip}
                    className="chart-tooltip"
                    hidden
                  />
                  <details className="visually-hidden">
                    <summary>Read {frequency.toLowerCase()} totals</summary>
                    <ul>
                      {values.map((value: number, i: number) => (
                        <li key={i}>
                          {labels[i]}: {money(value)}
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              ) : (
                <p className="chart-empty">
                  {incoming
                    ? "Import a statement or add income to see payments."
                    : "No expenses recorded in this period."}
                </p>
              )}
            </div>
          </section>
          <section className="panel chart-panel">
            <div className="panel-heading">
              <div>
                <h2>
                  {incoming ? "Income by source" : "Expenses by category"}
                </h2>
              </div>
            </div>
            <div className="category-inner">
              {total ? (
                <>
                  <div
                    className="donut"
                    style={
                      {
                        "--donut": "conic-gradient(" + stops.join(",") + ")",
                      } as CSSProperties
                    }
                    aria-hidden="true"
                  >
                    <div className="donut-center">
                      <strong>{groups.length}</strong>
                      <span>
                        {incoming
                          ? groups.length === 1
                            ? "Source"
                            : "Sources"
                          : groups.length === 1
                            ? "Category"
                            : "Categories"}
                      </span>
                    </div>
                  </div>
                  <ul className="categories">
                    {categories.map(([category, cents], i) => (
                      <li
                        key={i}
                        style={
                          {
                            "--category-tone": tone(category),
                          } as CSSProperties
                        }
                      >
                        <span className="category-symbol" aria-hidden="true">
                          <Art category={incoming ? "Income" : category} />
                          <span className="category-dot" />
                        </span>
                        {category === "Remaining" ? (
                          <span>{category}</span>
                        ) : (
                          <button
                            className="category-drill"
                            title={category}
                            onClick={() =>
                              drill({
                                category,
                                type: incoming ? "income" : "expense",
                              })
                            }
                          >
                            {category}
                          </button>
                        )}
                        <strong>{money(cents)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="chart-empty">
                  {incoming
                    ? "No income sources in this period."
                    : "No expenses in this period."}
                </p>
              )}
            </div>
          </section>
        </div>
      )}
      {period.mode === "Year" && (
        <section className="panel annual">
          <div className="panel-heading">
            <div>
              <h2>Monthly breakdown</h2>
              <p>Select a month to explore its transactions.</p>
            </div>
          </div>
          <div className="annual-row">
            <span>Month</span>
            <span>Income</span>
            <span>Expenses</span>
            <span>Net</span>
          </div>
          {stats.keys.map((key, i) => {
            const net = stats.incomeValues[i] - stats.values[i];
            return (
              <button
                className="annual-row"
                key={key}
                onClick={() => {
                  selectMonth(key);
                  window.scrollTo(0, 0);
                }}
              >
                <strong>{months(key, shortMonth).slice(0, 3)}</strong>
                <span>{money(stats.incomeValues[i])}</span>
                <span>{money(stats.values[i])}</span>
                <strong>{money(net)}</strong>
              </button>
            );
          })}
        </section>
      )}
    </>
  );
}
