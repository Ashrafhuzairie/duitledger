import test from "node:test";
import assert from "node:assert/strict";
import Ledger from "../src/ledger.js";

const rows = [
  ["2023-12-31", "expense", 110],
  ["2024-01-01", "expense", 300],
  ["2024-02-29", "income", 10000],
  ["2024-03-01", "transfer", 1500],
  ["2024-12-31", "expense", 800],
  ["2025-01-01", "income", 500],
].map(([date, type, cents]) => ({
  date,
  type,
  cents,
  category: "Dining",
  merchant: "Shop",
}));
test("annual overview uses 12 calendar months and excludes transfers", () => {
  const stats = Ledger.rangeStats(
    rows,
    Ledger.calendarPeriod("2024"),
    "2026-01-01",
  );
  assert.equal(stats.net, 8900);
  assert.equal(stats.dayCount, 366);
  assert.equal(stats.values.length, 12);
  assert.equal(stats.values[0], 300);
  assert.equal(stats.values[11], 800);
  assert.equal(stats.incomeValues[1], 10000);
  assert.deepEqual(stats.categories, [["Dining", 1100]]);
  assert.equal(
    Ledger.rangeStats([], Ledger.calendarPeriod("2024"), "2024-03-01").dayCount,
    61,
  );
});
test("inclusive daily ranges cross New Year and support a single day", () => {
  const stats = Ledger.rangeStats(
    rows,
    { mode: "Custom", start: "2023-12-31", end: "2024-01-01" },
    "2026-01-01",
  );
  assert.deepEqual(stats.keys, ["2023-12-31", "2024-01-01"]);
  assert.deepEqual(stats.values, [110, 300]);
  assert.equal(stats.dailyAverage, 205);
  assert.equal(
    Ledger.rangeStats(
      rows,
      { mode: "Custom", start: "2024-02-29", end: "2024-02-29" },
      "2026-01-01",
    ).net,
    10000,
  );
});
test("long custom ranges group by month without adding transactions outside the boundaries", () => {
  const stats = Ledger.rangeStats(
    rows,
    { mode: "Custom", start: "2024-01-31", end: "2025-01-01" },
    "2026-01-01",
  );
  assert.equal(stats.keys.length, 13);
  assert.equal(stats.keys[1], "2024-02");
  assert.equal(stats.total, 800);
  assert.equal(stats.income, 10500);
  assert.equal(
    Ledger.monthStats(rows, "2024-02", "2026-01-01").incomeValues[28],
    10000,
  );
});
