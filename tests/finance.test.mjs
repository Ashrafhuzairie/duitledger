import test from "node:test";
import assert from "node:assert/strict";
import Ledger from "../src/ledger.js";
import Statements from "../src/statements.js";
import {
  budgetStatus,
  cycle,
  recurring,
  transferPairs,
  cimbRates,
  linkPair,
  undoImport,
  gaps,
  shiftMonth,
} from "../src/finance.js";
import { annualRates } from "../worker/rates.mjs";
const day = "2026-01-16";
const parse = (rows, options = {}, existing = []) => {
  const table = Ledger.readTable(
    "Date,Merchant,Amount,Currency,Converted Amount,Main Currency\n" + rows,
  );
  return Ledger.importEntries(
    table,
    {
      columns: table.columns,
      source: "Bank account",
      account: "CIMB SG",
      sign: "negative",
      ...options,
    },
    existing,
    {},
  );
};
test("SGD pricing respects statement, override, confirmed bank rate and non-future ECB quotes", () => {
  const row = day + ",Payroll,1000,SGD";
  const opts = { rates: { "2026-01-15": 3.12, "2026-01-17": 3.2 } };
  const [salary] = parse(row, opts).entries;
  assert.equal(salary.sgd, 100000);
  assert.equal(salary.cents, 312000);
  assert.equal(salary.rateDate, "2026-01-15");
  assert.equal(
    parse(row, { ...opts, cimb: { [day]: 3.18 } }).entries[0].cents,
    318000,
  );
  assert.equal(
    parse(row, { ...opts, rate: "3.28", cimb: { [day]: 3.18 } }).entries[0]
      .cents,
    328000,
  );
  assert.equal(
    parse(row + ",3200,MYR", { rate: "3.28" }).entries[0].cents,
    320000,
  );
  assert.equal(parse(row, { rate: "3.28" }, [salary]).issues.duplicates, 1);
  assert.equal(
    parse(row, { rates: { "2026-01-07": 3.2 } }).issues.missingRates,
    1,
  );
  assert.equal(parse(row).entries.length, 0);
  assert.equal(
    parse(day + ",Payroll,1000,,", { currency: "SGD", rate: 3.1 }).entries[0]
      .cents,
    310000,
  );
  assert.equal(
    Statements.identifySource("CIMB SG.pdf").account,
    "CIMB Singapore",
  );
  assert.equal(Statements.identifySource("DBS.pdf").account, "DBS Singapore");
});
test("the exchange rate proxy restricts requests to the public ECB pair and valid quotes", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(
      url,
      "https://api.frankfurter.dev/v2/rates?from=2025-12-24&to=2026-12-31&base=SGD&quotes=MYR&providers=ECB",
    );
    assert.equal(opts.headers, undefined);
    return Response.json([
      { base: "SGD", quote: "MYR", date: day, rate: 3.2 },
      { base: "SGD", quote: "USD", date: day, rate: 0.7 },
    ]);
  });
  await assert.rejects(annualRates("2026/extra"));
  assert.deepEqual(await (await annualRates("2026")).json(), { [day]: 3.2 });
});
test("reconciliation uses original currency before exclusions and overrides", () => {
  const report = parse(day + ",Shop,-15,SGD\n" + day + ",Work,250,SGD", {
    review: true,
    rate: 3,
    edits: new Map([
      [0, { exclude: true }],
      [1, { date: "2025-12-10" }],
    ]),
  });
  assert.equal(report.debits, 1500);
  assert.equal(report.credits, 25000);
  assert.equal(report.entries[0].excluded, true);
  assert.equal(report.entries[1].date, "2025-12-10");
});
test("undo restores the other transfer leg and leaves unrelated records and planning intact", () => {
  const a = {
    id: "a",
    importId: "one",
    date: day,
    account: "CIMB SG",
    type: "expense",
    category: "Other",
    sgd: 10000,
    cents: 31900,
  };
  const b = {
    id: "b",
    importId: "two",
    date: day,
    account: "CIMB MY",
    type: "income",
    category: "Income",
    cents: 32000,
  };
  assert.equal(transferPairs([a, b]).length, 1);
  const entries = linkPair([a, b], "a", "b", "pair");
  assert.equal(Ledger.monthStats(entries, "2026-01", day).net, 0);
  assert.equal(cimbRates(entries)[day], 3.2);
  assert.equal(
    cimbRates([
      ...entries,
      ...linkPair([a, { ...b, cents: 31000 }], "a", "b", "another"),
    ])[day],
    null,
  );
  const state = {
    entries,
    history: [{ importId: "one" }, { importId: "two" }],
    goals: [{ name: "test" }],
  };
  const next = undoImport(state, "one");
  assert.deepEqual(next.entries, [b]);
  assert.equal(next.goals, state.goals);
  assert.throws(() => undoImport(state, undefined));
  assert.equal(state.entries.length, 2);
});
test("payday budgets cross years, count only matching expenses and carry forward unspent money", () => {
  const budget = {
    since: "2025-12-25",
    day: 25,
    category: "Lunch",
    rollover: true,
    limit: 10000,
  };
  const e = {
    category: "Lunch",
    cents: 3000,
    type: "expense",
    date: "2026-01-23",
  };
  assert.deepEqual(cycle("2026-01-23", 25), {
    start: "2025-12-25",
    end: "2026-01-24",
  });
  const snapshot = budgetStatus(
    [
      e,
      { ...e, type: "transfer" },
      { ...e, category: "Other" },
      { ...e, date: "2026-01-25" },
    ],
    budget,
    "2026-02-24",
  );
  assert.equal(snapshot.extra, 7000);
  assert.equal(snapshot.daily, 14000);
  assert.equal(snapshot.spent, 3000);
  assert.equal(shiftMonth("2024-01-31", 1), "2024-02-29");
});
test("recurring suggestions need three matching months and flag price changes", () => {
  const rows = ["2026-01-31", "2026-02-28", "2026-03-31"].map((date, i) => ({
    date,
    account: "Card",
    type: "expense",
    merchant: "Music",
    cents: i === 2 ? 1100 : 1000,
  }));
  const [r] = recurring(rows, "2026-04-10");
  assert.equal(r.next, "2026-04-30");
  assert.equal(r.increase, true);
  assert.deepEqual(recurring(rows.slice(1), "2026-04-10"), []);
  assert.deepEqual(gaps([rows[0], rows[2]]), [
    { account: "Card", start: "2026-02", end: "2026-02" },
  ]);
});
