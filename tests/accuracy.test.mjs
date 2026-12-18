import test from "node:test";
import assert from "node:assert/strict";
import Ledger from "../src/ledger.js";
import Statements from "../src/statements.js";
import {
  extractTotals,
  reconcile,
  categoryScore,
  confidence,
  dateWarning,
} from "../src/accuracy.js";
const lines = (text) =>
  Statements.positionText(
    text.map((str, i) => ({
      str,
      width: 260,
      transform: [1, 0, 0, 1, 40, 700 - i * 20],
    })),
  );
const totals = {
  debits: 1250,
  credits: 4000,
  count: 2,
  opening: 10000,
  closing: 12750,
};
const base = {
  currencies: ["MYR"],
  count: 2,
  debits: 1250,
  credits: 4000,
  expected: totals,
};
const rows = [{ date: "2025-03-01" }, { date: "2025-03-03" }];

test("reconciliation is independent and fails closed on missing or partial data", () => {
  const check = (overrides) =>
    reconcile({ ...base, ...overrides }, rows).status;
  assert.equal(check({}), "Verified");
  for (const key of ["debits", "credits", "count", "closing"])
    assert.equal(
      check({ expected: { ...totals, [key]: totals[key] + 1 } }),
      "Mismatch",
    );
  assert.equal(check({ expected: { debits: 1250 } }), "Unverified");
  assert.equal(check({ expected: undefined }), "Unverified");
  for (const key of [
    "excluded",
    "missingRates",
    "foreign",
    "duplicates",
    "invalid",
  ])
    assert.equal(check({ issues: { [key]: 1 } }), "Needs review");
  assert.equal(check({ currencies: ["SGD", "MYR"] }), "Needs review");
  assert.equal(
    check({ expected: { ...totals, currency: "SGD" } }),
    "Needs review",
  );
  assert.equal(
    check({ source: "Credit card", expected: { ...totals, closing: 7250 } }),
    "Verified",
  );
  assert.equal(
    reconcile({ ...base, importId: "x" }, rows.slice(1)).status,
    "Needs review",
  );
});
test("independent PDF totals ignore transaction text, ambiguous subtotals and mixed currencies", () => {
  assert.deepEqual(
    extractTotals(
      lines([
        "Baki awal RM 100.00",
        "Jumlah debit 12.50",
        "Jumlah kredit 40.00",
        "Jumlah transaksi 2",
        "Baki akhir RM 127.50",
        "01/03/2025 Total credits 41.00",
      ]),
    ),
    { ...totals, currency: "MYR" },
  );
  assert.deepEqual(
    extractTotals(lines(["Total debits RM 12.00", "Total debits RM 13.00"])),
    {},
  );
  assert.deepEqual(
    extractTotals(lines(["Total debits RM 12.00", "Total credits SGD 13.00"])),
    {},
  );
});
test("year and cycle checks accept December activity on January statements", () => {
  const check = (d) => dateWarning(d, "2026-01", "2026-01-31");
  assert.equal(check("2025-12-02"), "");
  assert.ok(check("2003-01-01"));
  assert.ok(check("2025-11-30"));
  assert.ok(check("2026-02-01"));
  assert.ok(check("2025-02-29"));
});
test("category score counts only reviewed original predictions", () => {
  const item = {
    merchant: "CBTL",
    type: "expense",
    category: "Snacks",
    predictedCategory: "Snacks",
  };
  assert.equal(confidence(item, {}), "Medium");
  assert.equal(
    confidence(item, { [Ledger.merchantKey(item.merchant)]: "Snacks" }),
    "High",
  );
  assert.equal(confidence({ ...item, category: "Other" }, {}), "Low");
  assert.equal(categoryScore([item]).score, "—");
  const correct = { ...item, categoryReviewed: true };
  assert.deepEqual(
    categoryScore([
      correct,
      { ...correct, category: "Lunch" },
      item,
      { categoryReviewed: true },
      { ...correct, link: {} },
    ]),
    { total: 3, correct: 1, reviewed: 2, corrections: 1, score: "50.0%" },
  );
});
// Synthetic statement layouts, without customer identifiers or real transactions.
for (const [name, account, unit] of [
  ["M2U SA", "Maybank", "MYR"],
  ["Maybank Credit Card", "Maybank card", "MYR"],
  ["CIMB", "CIMB", "MYR"],
  ["CIMB SG", "CIMB Singapore", "SGD"],
  ["DBS", "DBS Singapore", "SGD"],
  ["HLB", "Hong Leong", "MYR"],
  ["TNG", "Touch ’n Go", "MYR"],
])
  test(name + " independent summary checks in source currency", () => {
    const source = Statements.identifySource(name + ".pdf");
    assert.equal(source.account, account);
    const pdf = Statements.extractPdfRows(
      lines([
        name,
        "Statement Date 31 March 2025",
        "Date Description Amount",
        "01/03/2025 CBTL 12.50 DR",
        "03/03/2025 REFUND 40.00 CR",
        "Total Debits " + unit + " 12.50",
        "Total Credits " + unit + " 40.00",
        "Transaction Count 2",
      ]),
      source.kind,
    );
    const table = Statements.pdfTable(pdf, pdf.statementMonth);
    const result = Ledger.importEntries(
      table,
      {
        columns: table.columns,
        account,
        currency: unit,
        source: Statements.sourceLabels[source.kind],
        rate: "3.20",
        sign: "negative",
      },
      [],
      {},
    );
    assert.deepEqual(
      result.entries.map((e) => [e.date, e.cents, e.category]),
      [
        ["2025-03-01", unit === "SGD" ? 4000 : 1250, "Snacks"],
        ["2025-03-03", unit === "SGD" ? 12800 : 4000, "Income"],
      ],
    );
    assert.equal(
      reconcile(
        { ...result, count: result.entries.length, expected: pdf.totals },
        result.entries,
      ).status,
      "Verified",
    );
  });
