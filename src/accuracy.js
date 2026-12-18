import Ledger from "./ledger.js";

export const labels = {
  debits: "Total debits",
  credits: "Total credits",
  count: "Transaction count",
  opening: "Opening balance",
  closing: "Closing balance",
};
const patterns = {
  debits: /^(?:total (?:debits?|withdrawals?)|jumlah (?:debit|pengeluaran))$/i,
  credits: /^(?:total (?:credits?|deposits?)|jumlah (?:kredit|deposit))$/i,
  count:
    /^(?:total (?:number of )?transactions|transaction count|no\.? of transactions|jumlah transaksi)$/i,
  opening: /^(?:opening balance|beginning balance|baki awal)$/i,
  closing: /^(?:closing balance|ending balance|baki akhir)$/i,
};
// Only standalone summary lines qualify. Never derive expectations from transaction rows.
export function extractTotals(lines) {
  const values = new Map(),
    currencies = new Set();
  for (const { text } of lines) {
    const match = text
      .trim()
      .match(
        /^([a-z. ]{4,48}?)\s*[:=]?\s+(?:(MYR|RM|SGD|S\$)\s*)?(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d\d)?)$/i,
      );
    if (!match) continue;
    const [, label, currency, raw] = match;
    const key = Object.keys(patterns).find((k) =>
      patterns[k].test(label.trim().replace(/\s+/g, " ")),
    );
    if (!key) continue;
    const count = key === "count";
    if (count ? currency || raw.includes(".") : !raw.includes(".")) continue;
    if (currency) currencies.add(/^s/i.test(currency) ? "SGD" : "MYR");
    const val = Number(raw.replaceAll(",", "").replace(".", ""));
    if (
      !Number.isSafeInteger(val) ||
      (val < 0 && !["opening", "closing"].includes(key))
    )
      continue;
    if (!values.has(key)) values.set(key, new Set());
    values.get(key).add(val);
  }
  if (currencies.size > 1 || [...values.values()].some((v) => v.size > 1))
    return {};
  return {
    ...Object.fromEntries([...values].map(([k, set]) => [k, [...set][0]])),
    currency: [...currencies][0],
  };
}

export function dateWarning(date, month, today = Ledger.localToday()) {
  if (!Ledger.readDate(date)) return "Invalid date";
  if (date > today) return "Future date";
  if (
    month &&
    date.slice(0, 7) !== month &&
    date.slice(0, 7) !== Ledger.earlierMonth(month)
  )
    return "Outside statement cycle";
  if (+date.slice(0, 4) < +today.slice(0, 4) - 10) return "Check year";
  return "";
}

export function confidence(entry, rules) {
  if (entry.category === "Other" || entry.merchant === "Unnamed transaction")
    return "Low";
  if (
    entry.type === "expense" &&
    Ledger.suggestion(entry.merchant, rules).saved
  )
    return "High";
  return "Medium";
}

/** @param {any} file @param {any[]} rows */
export function reconcile(file, rows, today = Ledger.localToday()) {
  const { debits, credits, issues = {}, expected = {}, statementMonth } = file;
  const currency = file.currencies?.length === 1 ? file.currencies[0] : "";
  const compatible =
    !!currency && (!expected.currency || expected.currency === currency);
  const count = file.parsedCount ?? (file.partial ? undefined : file.count);
  const card = file.source === "Credit card";
  const closing =
    expected.opening != null && credits != null && debits != null
      ? expected.opening + (card ? debits - credits : credits - debits)
      : undefined;
  const actual = { debits, credits, count, closing };
  const comparisons = Object.entries(actual).map(([key, value]) => {
    const reference = expected[key];
    const difference =
      (key === "count" || compatible) && value != null && reference != null
        ? value - reference
        : null;
    return { key, label: labels[key], value, reference, difference };
  });
  const dates = rows.filter((e) =>
    dateWarning(e.date, statementMonth, today),
  ).length;
  const warnings = [];
  if (expected.count != null && count != null && count < expected.count)
    warnings.push(
      "Possible missing transactions (" + (expected.count - count) + ")",
    );
  if (dates) warnings.push("Check dates (" + dates + ")");
  if (file.partial || Object.values(issues).some(Boolean))
    warnings.push("Skipped or excluded rows");
  if (file.importId && file.count != null && rows.length !== file.count)
    warnings.push("Saved row count changed");
  if (file.currencies?.length && !compatible)
    warnings.push(
      "Check original currency" +
        (expected.currency ? " · Statement " + expected.currency : ""),
    );
  if ((expected.opening == null) !== (expected.closing == null))
    warnings.push("Enter both balances");
  const mismatch =
    !!file.difference ||
    comparisons.some((c) => c.difference != null && c.difference !== 0);
  const verified =
    compatible && comparisons.slice(0, 3).every((c) => c.difference === 0);
  const status = mismatch
    ? "Mismatch"
    : warnings.length
      ? "Needs review"
      : verified
        ? "Verified"
        : "Unverified";
  return { status, comparisons, warnings, dates, currency };
}

export function comparisonText(c, currency) {
  const fmt = (n) =>
    n == null ? "—" : c.key === "count" ? String(n) : (n / 100).toFixed(2);
  if (c.key !== "count" && !currency) return c.label + " · No single currency";
  return (
    c.label +
    " · " +
    fmt(c.reference) +
    " / " +
    fmt(c.value) +
    (c.difference == null
      ? ""
      : c.difference === 0
        ? " · Match"
        : " · Difference " + fmt(c.difference))
  );
}

/** @param {any[]} entries */
export function categoryScore(entries) {
  const predicted = entries.filter((e) => e.predictedCategory && !e.link);
  const reviewed = predicted.filter((e) => e.categoryReviewed);
  const correct = reviewed.filter(
    (e) => e.predictedCategory === e.category,
  ).length;
  return {
    total: predicted.length,
    reviewed: reviewed.length,
    correct,
    corrections: reviewed.length - correct,
    score: reviewed.length
      ? ((100 * correct) / reviewed.length).toFixed(1) + "%"
      : "—",
  };
}

/** @param {import("./shared").LedgerData} state */
export function checkedHistory(state) {
  const grouped = new Map();
  for (const e of state.entries) {
    if (!e.importId) continue;
    if (!grouped.has(e.importId)) grouped.set(e.importId, []);
    grouped.get(e.importId).push(e);
  }
  const today = Ledger.localToday();
  return state.history.map((file) => {
    /** @type {import("./shared").Entry[]} */
    const rows = grouped.get(file.importId) || [];
    return { file, rows, check: reconcile(file, rows, today) };
  });
}
