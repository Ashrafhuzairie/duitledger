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

import { checkedPdf } from "../worker/telegram-cloud.mjs";
test("Telegram downloads enforce file type and actual size without trusting metadata", async () => {
  await assert.rejects(checkedPdf(new Response("wrong format")), {
    status: 422,
  });
  const chunk = new Uint8Array(1024 * 1024);
  let count = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (count++ < 21) controller.enqueue(chunk);
      else controller.close();
    },
  });
  await assert.rejects(checkedPdf(new Response(stream)), { status: 413 });
  const file = await checkedPdf(new Response("%PDF-test"));
  assert.equal(await file.text(), "%PDF-test");
});
test("reject mislabeled PDF and large tables before review", async () => {
  await assert.rejects(
    Statements.read(new File(["Date,Merchant,Amount"], "Bank.pdf")),
    /PDF format/,
  );
  assert.throws(
    () => Ledger.readTable("Date,Merchant,Amount\n" + ",".repeat(150)),
    /limits/,
  );
});
