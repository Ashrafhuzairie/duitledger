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

test("monthly cash flow includes credits once and excludes transfers and other months", () => {
  const table = Ledger.readTable(
    [
      "Date,Description,Debit,Credit",
      "02/03/2026,GAJI MAC,,3500.25",
      "03/03/2026,Cafe,11.15,",
      "05/03/2026,Dividen ASB,,250",
      "07/03/2026,Own account transfer,,2500",
      "07/03/2026,Credit card payment,400,",
      "08/03/2026,TNG reload,50,",
      "01/04/2026,Payroll,,4000",
    ].join("\n"),
  );
  const options = {
    columns: table.columns,
    order: "dmy",
    sign: "negative",
    source: "Maybank",
    account: "Maybank",
  };
  const { entries } = Ledger.importEntries(table, options, [], {});
  const stats = Ledger.monthStats(entries, "2026-03", "2026-03-31");
  assert.equal(stats.income, 375025);
  assert.equal(stats.incomeCount, 2);
  assert.equal(stats.total, 1115);
  assert.equal(stats.net, 373910);
  assert.equal(stats.incomeValues[1], 350025);
  assert.deepEqual(stats.sources, [
    ["Salary", 350025],
    ["Investments", 25000],
  ]);
  assert.equal(
    Ledger.importEntries(table, options, entries, {}).entries.length,
    0,
  );
});

test("legacy credits, source overrides and negative net cash flow", () => {
  const rows = [
    { date: "2026-02-01", type: "income", merchant: "Payroll", cents: 500 },
    {
      date: "2026-02-03",
      type: "income",
      merchant: "Client",
      cents: 1200,
      incomeSource: "Freelance",
    },
    {
      date: "2026-02-04",
      type: "expense",
      merchant: "Food",
      category: "Lunch",
      cents: 2000,
    },
  ];
  const stats = Ledger.monthStats(rows, "2026-02", "2026-02-21");
  assert.deepEqual(stats.sources, [
    ["Freelance", 1200],
    ["Salary", 500],
  ]);
  assert.equal(stats.net, -300);
  assert.equal(Ledger.monthStats([], "2026-02", "2026-02-21").net, 0);
});

function cardDates(...lines) {
  return Statements.extractPdfRows(
    [
      "Statement Date 31 Mac 2026",
      "Posting Date Transaction Date Description Amount",
      ...lines,
    ].map((text) => ({ text, parts: [] })),
    "card",
  );
}

test("Maybank-style adjacent posting and transaction dates stay separate in English and Malay", () => {
  const pdf = cardDates("04 MAR 03 MAC SHOP 12.50", "03 Mar 02 Mar CAFE 15.00");
  assert.equal(pdf.statementMonth, "2026-03");
  assert.deepEqual(
    Statements.pdfTable(pdf, pdf.statementMonth).rows.map((row) =>
      row.slice(0, 2),
    ),
    [
      ["2026-03-03", "SHOP"],
      ["2026-03-02", "CAFE"],
    ],
  );
});

test("short dates stay day-first unless year-first or statement inference is selected", () => {
  const pdf = cardDates(
    "26/03/03 SHOP 10.00",
    "02 MAR 03 SHOP 10.00",
    "02 MAR 2003 SHOP 20.00",
    "31/12 SHOP 11.00",
  );
  assert.equal(pdf.shortYears, true);
  const dates = (order) =>
    Statements.pdfTable(pdf, "2026-01", order).rows.map((row) => row[0]);
  assert.equal(dates("dmy")[0], "2003-03-26");
  assert.equal(dates("ymd")[0], "2026-03-03");
  assert.deepEqual(dates("statement"), [
    "2026-03-26",
    "2026-03-02",
    "2003-03-02",
    "2025-12-31",
  ]);
  assert.equal(Ledger.readDate("26/03/03", "ymd"), "2026-03-03");
  assert.equal(Ledger.readDate("03/03/2026", "ymd"), "2026-03-03");
});

test("bulk year correction scopes imported rows and excludes duplicate or invalid dates", () => {
  const entry = {
    id: "1",
    date: "2003-03-02",
    merchant: "Store",
    account: "Card",
    type: "expense",
    cents: 900,
  };
  const rows = [
    entry,
    { ...entry, id: "2", manual: true },
    { ...entry, id: "3", account: "Bank" },
    { ...entry, id: "4", date: "2003-12-10" },
    { ...entry, id: "5", date: "2026-12-10" },
  ];
  assert.deepEqual(
    Ledger.yearChanges(rows, "2003", "2026", "Card", "2003-03"),
    [{ entry, date: "2026-03-02", reason: "" }],
  );
  assert.deepEqual(
    Ledger.yearChanges(rows, "2003", "2026").map((r) => r.reason),
    ["", "", "Possible duplicate"],
  );
  assert.equal(
    Ledger.yearChanges([{ ...entry, date: "2004-02-29" }], "2004", "2026")[0]
      .reason,
    "Invalid date",
  );
  assert.equal(Ledger.yearChanges(rows, "2003", "2003").length, 0);
  assert.equal(entry.date, "2003-03-02");
});
