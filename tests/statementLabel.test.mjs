import test from "node:test";
import assert from "node:assert/strict";
import { statementLabel } from "../src/statementLabel.js";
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
