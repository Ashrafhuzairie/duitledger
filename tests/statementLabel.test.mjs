import test from "node:test";
import assert from "node:assert/strict";
import { filenameMonth, statementLabel } from "../src/statementLabel.js";
const rows = [
  { account: "Maybank card", date: "2026-10-04" },
  { account: "Maybank card", date: "2026-09-27" },
];
test("billing month takes priority over the activity range", () => {
  const { title, span } = statementLabel("2026-10", rows, "Card");
  assert.equal(title, "Oct 2026 · Maybank card");
  assert.match(span, /27 Sep.*4 Oct 2026/);
});
test("missing periods show the transaction range or an explicit unknown", () => {
  assert.match(
    statementLabel("", rows, "Card").title,
    /^Activity 27 Sep.*4 Oct 2026/,
  );
  assert.equal(
    statementLabel(undefined, [], "Card").title,
    "Period unknown · Card",
  );
});
test("English, Malay and numeric statement filenames", () => {
  for (const name of [
    "October 2026.pdf",
    "Maybank_Okt2026 (1).PDF",
    "CIMB-2026-Oktober.csv",
    "2026_10.xlsx",
    "10-2026.pdf",
    "DBS_202610.pdf",
    "TNG_20261031.pdf",
    "31102026.pdf",
    "31.10.2026.pdf",
    "2026-10-31.pdf",
  ])
    assert.equal(filenameMonth(name), "2026-10", name);
});
test("no guessing from incomplete, invalid, conflicting or embedded dates", () => {
  for (const name of [
    "Statement.pdf",
    "Maybank2026.pdf",
    "November.pdf",
    "01-02.pdf",
    "2026-02-31.pdf",
    "12342026101234.pdf",
    "20260901_20261031.pdf",
    "Oct2026 Nov2026.pdf",
  ])
    assert.equal(filenameMonth(name), "", name);
});
test("HLB receipt dates and M2U month labels with account suffixes", () => {
  assert.equal(filenameMonth("HLB Receipt-2026-12-16"), "2026-12");
  assert.equal(filenameMonth("M2U SA 999999 Nov 2026.pdf"), "2026-11");
  assert.equal(filenameMonth("M2U Bill 9999 nov 2026.PDF"), "2026-11");
});
