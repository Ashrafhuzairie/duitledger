const monthFormat = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
/** @param {string | undefined} month
 * @param {{date:string,account:string}[]} rows
 * @param {string} fallback */
export function statementLabel(month, rows, fallback) {
  let first = "",
    last = "";
  const accounts = new Set();
  for (const row of rows) {
    if (row.account) accounts.add(row.account);
    if (
      !/^\d{4}-(0[1-9]|1[012])-\d\d$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date))
    )
      continue;
    if (!first || row.date < first) first = row.date;
    if (row.date > last) last = row.date;
  }
  const account =
    accounts.size > 1
      ? accounts.size + " accounts"
      : [...accounts][0] || fallback;
  const span = first
    ? dayFormat.formatRange(new Date(first), new Date(last))
    : "";
  const period =
    month && /^\d{4}-(0[1-9]|1[012])$/.test(month)
      ? monthFormat.format(new Date(month + "-01"))
      : span
        ? "Activity " + span
        : "Period unknown";
  return { title: [period, account].filter(Boolean).join(" · "), span };
}
