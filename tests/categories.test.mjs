import assert from "node:assert/strict";
import test from "node:test";
import Ledger from "../src/ledger.js";

function importOne(
  merchant,
  { rules = {}, category = "", amount = "-9.90", source = "Maybank" } = {},
) {
  const columns = { date: 0, merchant: 1, amount: 2, category: 3 };
  const data = { rows: [["2026-03-12", merchant, amount, category]] };
  return Ledger.importEntries(
    data,
    { columns, order: "dmy", sign: "negative", source, account: "bank" },
    [],
    rules,
  ).entries[0];
}

test("Malaysian merchant variants and abbreviated statement descriptions", () => {
  for (const [merchant, expected] of [
    ["SUNWAYMULTICARE", "Health"],
    ["SUNWAY MULTICARE PHARMACY", "Health"],
    ["REST EXAMPLE TOMYA", "Dining"],
    ["QR PAYMENT KAFE EXAMPLE", "Dining"],
    ["Speed Mart", "Groceries"],
    ["99SPEEDMART", "Groceries"],
    ["99 Speed Mart Sdn Bhd", "Groceries"],
    ["CBTL", "Snacks"],
    ["VISA PURCHASE CTX", "Transport"],
    ["GS MART", "Groceries"],
    ["DUITNOW QR PAY KEDAI RUNCIT", "Groceries"],
    ["MR.D.I.Y.", "Shopping"],
    ["NASI LEMAK", "Dining"],
    ["Makan tengah hari", "Lunch"],
    ["Makan malam", "Dinner"],
    ["NASI KANDAR", "Dining"],
    ["GS MARTIN", "Other"],
    ["FACTXYZ", "Other"],
    ["REST AREA", "Other"],
  ])
    assert.equal(
      importOne(merchant, { category: "Others" }).category,
      expected,
      merchant,
    );
});

test("store and service take precedence over mall or marketplace", () => {
  for (const [merchant, expected] of [
    ["WATSONS AEON MALL", "Health"],
    ["GUARDIAN LOTUS'S", "Health"],
    ["AEON MALL PARKING", "Transport"],
    ["GSC AEON", "Entertainment"],
    ["GRAB*CAR", "Transport"],
    ["GRAB MART", "Groceries"],
    ["GRAB*FOOD", "Dining"],
    ["GRAB", "Other"],
    ["Shopee Food", "Dining"],
    ["Shopee", "Shopping"],
  ])
    assert.equal(importOne(merchant).category, expected, merchant);
});

test("remembered categories survive changing labelled references, with distinct merchants kept separate", () => {
  const rules = {
    [Ledger.merchantKey("DUITNOW QR PAYMENT Kafe Example Ref 123456")]: "Lunch",
  };
  assert.equal(
    importOne("POS PURCHASE KAFE EXAMPLE RRN 12358942", { rules }).category,
    "Lunch",
  );
  assert.equal(
    importOne("QR PAYMENT KAFE EXAMPLE 2", { rules }).category,
    "Dining",
  );
  assert.equal(
    importOne("DUITNOW QR PAYMENT KAFE EXAMPLE", {
      rules: { "payment kafe example": "Dinner" },
    }).category,
    "Dinner",
  );
  assert.equal(
    importOne("Kafe Example", { category: "Dinner" }).category,
    "Dinner",
  );
  for (const name of [
    "DuitNow QR",
    "QR PAYMENT",
    "GRAB",
    "FPX",
    "Unnamed transaction",
    "12345678",
  ])
    assert.equal(Ledger.canRemember(name), false);
});

test("expense rules never change income, wallet funding or card repayments", () => {
  for (const [merchant, options, type] of [
    ["GS MART", { amount: "90.00" }, "income"],
    ["TNG RELOAD CBTL", {}, "transfer"],
    [
      "PAYMENT RECEIVED GS MART",
      { source: "Credit card", amount: "50.00" },
      "transfer",
    ],
  ]) {
    const rules = { [Ledger.merchantKey(merchant)]: "Lunch" };
    const entry = importOne(merchant, { ...options, rules });
    assert.equal(entry.type, type);
    assert.equal(Ledger.reviewSuggestion(entry, rules), null);
  }
});

test("suggestions retain user decisions and never replace known categories with Other", () => {
  const purchase = { merchant: "CBTL", type: "expense", category: "Other" };
  assert.equal(Ledger.reviewSuggestion(purchase, {}).category, "Snacks");
  assert.equal(
    Ledger.reviewSuggestion(purchase, { cbtl: "Lunch" }).category,
    "Lunch",
  );
  for (const change of [
    { category: "Snacks" },
    { categoryReviewed: true },
    { category: "Work meals" },
    { merchant: "Unknown", category: "Dining" },
  ])
    assert.equal(Ledger.reviewSuggestion({ ...purchase, ...change }, {}), null);
});
