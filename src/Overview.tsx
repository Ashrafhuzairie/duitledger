import { useEffect, useRef, type CSSProperties } from "react";
import Ledger from "./ledger";
import { setUpChart } from "./chart";
import {
  type LedgerData,
  icons,
  months,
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
}: {
  title: string;
  value: number;
  detail: string;
  symbol: keyof typeof icons;
}) {
  return (
    <article
      className={"metric" + (symbol === "banknote" ? " metric-primary" : "")}
    >
      <div className="metric-top">
        {title}
        <span className="metric-icon">
          <Icon name={symbol} />
        </span>
      </div>
      <div className="metric-value">
        {symbol === "receipt" ? (
          value
        ) : (
          <>
            <span className="currency">RM</span>
            {moneyNumber.format(value / 100)}
          </>
        )}
      </div>
      <p className="metric-detail">{detail}</p>
    </article>
  );
}
export function Overview({
  state,
  month,
  theme,
}: {
  state: LedgerData;
  month: string;
  theme: string;
}) {
  const stats = Ledger.monthStats(state.entries, month, today);
  const canvas = useRef<HTMLCanvasElement>(null),
    tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (canvas.current && tip.current)
      return setUpChart(canvas.current, tip.current, stats.values, month);
  }, [month, theme, state]);
  const previousMonth = Ledger.earlierMonth(month);
  const previous = state.entries.filter(
    (entry) => entry.type === "expense" && entry.date.startsWith(previousMonth),
  );
  const previousTotal = previous.reduce((sum, entry) => sum + entry.cents, 0);
  let detail = stats.total
    ? "Expenses in " + months(month, shortMonth)
    : "No purchases this month";
  if (previousTotal && stats.total && month < thisMonth) {
    const change = Math.round(
      (Math.abs(stats.total - previousTotal) / previousTotal) * 100,
    );
    detail = change
      ? change +
        (stats.total > previousTotal ? "% more than " : "% less than ") +
        months(previousMonth, shortMonth)
      : "About the same as " + months(previousMonth, shortMonth);
  }
  const categories = stats.categories.slice(0, 5);
  if (stats.categories.length > 5) {
    categories.push([
      "Remaining",
      stats.categories.slice(5).reduce((sum, entry) => sum + entry[1], 0),
    ]);
  }
  let angle = 0;
  const stops = categories.map(([category, cents]) => {
    const start = angle;
    angle += (cents / stats.total) * 360;
    return (
      categoryTone(category) +
      " " +
      start +
      "deg " +
      Math.min(360, angle) +
      "deg"
    );
  });
  return (
    <>
      <section className="metrics" aria-label="Monthly totals">
        <Metric
          title="Total spent"
          value={stats.total}
          detail={detail}
          symbol="banknote"
        />
        <Metric
          title="Purchases"
          value={stats.spending.length}
          detail={
            stats.merchants
              ? "Across " + plural(stats.merchants, "merchant")
              : "No transactions yet"
          }
          symbol="receipt"
        />
        <Metric
          title="Daily average"
          value={stats.dailyAverage}
          detail={
            stats.spending.length
              ? "Across " + plural(stats.dayCount, "day")
              : "No spending recorded"
          }
          symbol="chart"
        />
      </section>
      {!!state.entries.length && (
        <div className="charts">
          <section className="panel chart-panel">
            <div className="panel-heading">
              <div>
                <h2>Spending activity</h2>
                <p>Daily expenses in {months(month, shortMonth)}</p>
              </div>
              <span className="chart-key">
                <span />
                Spent
              </span>
            </div>
            <div className="chart-frame">
              {stats.total ? (
                <>
                  <canvas
                    id="spending-chart"
                    ref={canvas}
                    role="img"
                    aria-label={"Daily expenses for " + months(month)}
                  />
                  <div
                    id="chart-tooltip"
                    ref={tip}
                    className="chart-tooltip"
                    hidden
                  />
                  <details className="visually-hidden">
                    <summary>Read daily totals</summary>
                    <ul>
                      {stats.values.map((value: number, i: number) => (
                        <li key={i}>
                          {i + 1} {months(month, shortMonth)}: {money(value)}
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              ) : (
                <p className="chart-empty">
                  Import your purchases to see your spending trend.
                </p>
              )}
            </div>
          </section>
          <section className="panel chart-panel">
            <div className="panel-heading">
              <div>
                <h2>By category</h2>
              </div>
            </div>
            <div className="category-inner">
              {stats.total ? (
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
                      <strong>{stats.categories.length}</strong>
                      <span>
                        {stats.categories.length === 1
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
                            "--category-tone": categoryTone(category),
                          } as CSSProperties
                        }
                      >
                        <span className="category-symbol" aria-hidden="true">
                          <Art category={category} />
                          <span className="category-dot" />
                        </span>
                        <span title={category}>{category}</span>
                        <strong>{money(cents)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="chart-empty">
                  Categories will appear here after an import.
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
