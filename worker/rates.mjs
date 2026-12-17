import { HttpError, json } from "./supabase.mjs";

// One public series per year. No ledger fields, session or client headers are forwarded.
export async function annualRates(year) {
  if (
    !/^\d{4}$/.test(year) ||
    +year < 1999 ||
    +year > new Date().getUTCFullYear() + 1
  )
    throw new HttpError("Choose a supported rate year.");
  const url =
    "https://api.frankfurter.dev/v2/rates?from=" +
    (+year - 1) +
    "-12-24&to=" +
    year +
    "-12-31&base=SGD&quotes=MYR&providers=ECB";
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    cf: { cacheEverything: true, cacheTtl: 3600 },
  });
  if (!res.ok) throw new HttpError("Exchange rates unavailable.", 503);
  const rates = {};
  for (const row of await res.json()) {
    if (
      row.base === "SGD" &&
      row.quote === "MYR" &&
      /^\d{4}-\d\d-\d\d$/.test(row.date) &&
      Number.isFinite(row.rate) &&
      row.rate > 0 &&
      row.rate < 20
    )
      rates[row.date] = row.rate;
  }
  return json(rates);
}
