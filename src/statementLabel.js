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

const aliases = [
  "jan january januari",
  "feb february februari",
  "mar march mac",
  "apr april",
  "may mei",
  "jun june",
  "jul july julai",
  "aug august ogo ogos",
  "sep sept september",
  "oct october okt oktober",
  "nov november",
  "dec december dis disember",
];
const monthNumbers = new Map(
  aliases.flatMap((names, i) => names.split(" ").map((name) => [name, i + 1])),
);
/** Extract one unambiguous month. Never use the upload year or part of a longer account number.
 * @param {string} filename */
export function filenameMonth(filename) {
  const text = filename.toLowerCase().replace(/\.(pdf|csv|xlsx?)$/, "");
  const candidates = new Set();
  function add(year, month, day = 1) {
    const date = new Date(Date.UTC(+year, +month - 1, +day));
    if (
      date.getUTCFullYear() === +year &&
      date.getUTCMonth() === +month - 1 &&
      date.getUTCDate() === +day
    )
      candidates.add(date.toISOString().slice(0, 7));
  }
  const numeric =
    /(?<!\d)(?:(20\d{2})[-_. ]?(\d{2})(?:[-_. ]?(\d{2}))?|(?:(\d{2})[-_. ]?)?(\d{2})[-_. ]?(20\d{2}))(?!\d)/g;
  for (const [, y, m, d, day, month, year] of text.matchAll(numeric)) {
    if (y) add(y, m, d);
    else add(year, month, day);
  }
  const tokens = text.match(/[a-z]+|\d+/g) || [];
  for (const [i, token] of tokens.entries()) {
    const month = monthNumbers.get(token);
    if (!month) continue;
    for (const year of [tokens[i - 1], tokens[i + 1]])
      if (/^20\d{2}$/.test(year)) add(year, month);
  }
  return candidates.size === 1 ? [...candidates][0] : "";
}
