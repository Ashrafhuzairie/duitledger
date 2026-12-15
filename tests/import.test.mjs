import assert from "node:assert/strict";
import test from "node:test";
import Ledger from "../src/ledger.js";
import Statements from "../src/statements.js";

test("CSV imports apply merchant rules, skip non-MYR rows and avoid duplicates", async () => {
  const file = new File(
    [
      "Date,Merchant,Amount,Currency\n14/03/2026,Test Cafe,-12.60,MYR\n15/03/2026,Store,-12.00,USD",
    ],
    "Maybank.csv",
  );
  const { table } = await Statements.read(file);
  const options = {
    columns: table.columns,
    order: "dmy",
    sign: "negative",
    source: "Maybank",
    account: "Maybank",
  };
  const rules = { [Ledger.merchantKey("Test Cafe")]: "Lunch" };
  const { entries, issues } = Ledger.importEntries(table, options, [], rules);
  assert.equal(issues.foreign, 1);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].category, "Lunch");
  assert.equal(Ledger.monthStats(entries, "2026-03", "2026-03-31").total, 1260);
  assert.equal(
    Ledger.importEntries(table, options, entries, rules).issues.duplicates,
    1,
  );
});
