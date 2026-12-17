import test from "node:test";
import assert from "node:assert/strict";
import { statementChecklist, undoImport } from "../src/finance.js";
const state = {
  accounts: [
    { name: "Maybank" },
    { name: "Maybank card" },
    { name: "Cash", kind: "Cash" },
  ],
  history: [
    {
      name: "card.pdf",
      date: "2026-04-11",
      importId: "card",
      statementMonth: "2026-03",
    },
  ],
  entries: [
    { account: "Maybank card", date: "2026-02-28", importId: "card" },
    { account: "Maybank card", date: "2026-03-04", importId: "card" },
    { account: "Maybank", date: "2026-03-02", manual: true },
    { account: "CIMB", date: "2026-03-01" },
  ],
};
test("checklist separates accounts and uses the statement cycle instead of upload month", () => {
  const rows = statementChecklist(state, "2026-03");
  assert.deepEqual(
    rows.map((r) => [r.name, r.count, r.status]),
    [
      ["CIMB", 1, "Review"],
      ["Maybank", 0, "Pending"],
      ["Maybank card", 2, "Imported"],
    ],
  );
  for (const month of ["2026-02", "2026-04"])
    assert.ok(
      statementChecklist(state, month).every((r) => r.status === "Pending"),
    );
  assert.equal(
    statementChecklist(undoImport(state, "card"), "2026-03").at(-1).status,
    "Pending",
  );
});
test("partial imports need review and marks apply only to matching monthly evidence", () => {
  const s = { ...state, history: [{ ...state.history[0], partial: true }] };
  const row = statementChecklist(s, "2026-03").at(-1);
  assert.equal(row.status, "Review");
  s.statementChecks = { [row.key]: row.signature };
  assert.equal(statementChecklist(s, "2026-03").at(-1).status, "Verified");
  assert.equal(
    statementChecklist(undoImport(s, "card"), "2026-03").at(-1).status,
    "Pending",
  );
  const empty = statementChecklist(s, "2026-02")[1];
  s.statementChecks[empty.key] = empty.signature;
  assert.equal(statementChecklist(s, "2026-02")[1].status, "Not due");
  assert.equal(statementChecklist(s, "2026-03")[1].status, "Pending");
});
