import { checkedHistory } from "./accuracy.js";
import Ledger from "./ledger.js";

const day = 86400000;
export function shiftMonth(date, n) {
  const d = new Date(date);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0),
  );
  last.setUTCDate(Math.min(last.getUTCDate(), d.getUTCDate()));
  return last.toISOString().slice(0, 10);
}
export function cycle(date, startDay) {
  const anchor = date.slice(0, 8) + String(startDay).padStart(2, "0");
  const start = date < anchor ? shiftMonth(anchor, -1) : anchor;
  const next = shiftMonth(start, 1);
  return {
    start,
    end: new Date(Date.parse(next) - day).toISOString().slice(0, 10),
  };
}
export function budgetStatus(entries, budget, today) {
  const { start, end } = cycle(today, budget.day);
  const totals = new Map();
  for (const e of entries) {
    if (
      e.type !== "expense" ||
      (budget.category && budget.category !== e.category) ||
      e.date > end
    )
      continue;
    const key = cycle(e.date, budget.day).start;
    totals.set(key, (totals.get(key) || 0) + e.cents);
  }
  let extra = 0;
  if (budget.rollover) {
    for (
      let month = budget.since;
      month < start;
      month = shiftMonth(month, 1)
    ) {
      extra = Math.max(0, extra + budget.limit - (totals.get(month) || 0));
    }
  }
  const spent = totals.get(start) || 0;
  const limit = budget.limit + extra;
  const remaining = limit - spent;
  const daily = Math.floor(
    Math.max(0, remaining) / ((Date.parse(end) - Date.parse(today)) / day + 1),
  );
  return {
    spent,
    limit,
    remaining,
    daily,
    extra,
    start,
    end,
    percent: Math.floor((spent * 100) / limit),
  };
}

export function recurring(entries, today) {
  const groups = new Map();
  for (const e of entries) {
    if (
      e.type !== "expense" ||
      e.date > today ||
      !Ledger.canRemember(e.merchant)
    )
      continue;
    const key = JSON.stringify([
      Ledger.merchantKey(e.merchant),
      e.account,
      e.sgd ? "SGD" : "MYR",
    ]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const results = [];
  for (const [key, rows] of groups) {
    if (rows.length < 3) continue;
    const [last, prev, first] = rows.sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    const amount = (e) => e.sgd || e.cents;
    const similar = (a, b) =>
      Math.abs(Date.parse(a.date) - Date.parse(shiftMonth(b.date, 1))) <=
        5 * day && Math.abs(amount(a) / amount(b) - 1) <= 0.25;
    if (!similar(last, prev) || !similar(prev, first)) continue;
    const next = shiftMonth(last.date, 1);
    results.push({
      key,
      last,
      next,
      increase: amount(last) > amount(prev),
      late: Date.parse(today) - Date.parse(next) > 7 * day,
    });
  }
  return results.sort((a, b) => a.next.localeCompare(b.next));
}

export function transferPairs(entries) {
  const candidates = entries.filter((e) => !e.link && !e.manual);
  const incoming = new Map();
  for (const e of candidates) {
    if ((e.direction || e.type) !== "income") continue;
    if (!incoming.has(e.date)) incoming.set(e.date, []);
    incoming.get(e.date).push(e);
  }
  const results = [];
  for (const a of candidates) {
    if ((a.direction || a.type) !== "expense") continue;
    for (let offset = -2; offset <= 2; offset++) {
      const date = new Date(Date.parse(a.date) + offset * day)
        .toISOString()
        .slice(0, 10);
      for (const b of incoming.get(date) || []) {
        if (a.account === b.account) continue;
        const fx = !!a.sgd !== !!b.sgd;
        if (
          fx
            ? Math.abs(a.cents / b.cents - 1) > 0.05
            : (a.sgd || a.cents) !== (b.sgd || b.cents)
        )
          continue;
        if (
          !fx &&
          a.type !== "transfer" &&
          b.type !== "transfer" &&
          !/transfer|payment|pymt|giro|duitnow|funds|remit|top.?up|reload/i.test(
            a.merchant + " " + b.merchant,
          )
        )
          continue;
        results.push({ a, b, fx });
        if (results.length === 100) return results;
      }
    }
  }
  return results;
}
export function unlink(entry) {
  if (!entry.link) return entry;
  const { link, ...rest } = entry;
  return { ...rest, type: link.type, category: link.category };
}
export function linkPair(entries, a, b, id) {
  return entries.map((e) =>
    e.id === a || e.id === b
      ? {
          ...e,
          type: "transfer",
          category: "Transfers",
          link: { id, type: e.type, category: e.category },
        }
      : e,
  );
}
export function undoImport(state, id) {
  if (!id || !state.history.some((h) => h.importId === id))
    throw new Error("Unknown import");
  const links = new Set(
    state.entries
      .filter((e) => e.importId === id && e.link)
      .map((e) => e.link.id),
  );
  const entries = state.entries
    .filter((e) => e.importId !== id)
    .map((e) => (e.link && links.has(e.link.id) ? unlink(e) : e));
  return {
    ...state,
    entries,
    history: state.history.filter((h) => h.importId !== id),
  };
}

export function gaps(entries) {
  const months = new Map();
  for (const e of entries) {
    if (e.manual) continue;
    if (!months.has(e.account)) months.set(e.account, new Set());
    months.get(e.account).add(e.date.slice(0, 7));
  }
  const results = [];
  for (const [account, dates] of months) {
    const sorted = [...dates].sort();
    for (let i = 1; i < sorted.length; i++) {
      const next = shiftMonth(sorted[i - 1] + "-01", 1).slice(0, 7);
      if (next !== sorted[i])
        results.push({
          account,
          start: next,
          end: Ledger.earlierMonth(sorted[i]),
        });
    }
  }
  return results;
}

// Only confirmed, same-institution pairs supply a reference for other SGD rows.
// Multiple distinct rates on a day are ambiguous, so don't pick one silently.
export function cimbRates(entries) {
  const result = Object.create(null),
    pairs = new Map();
  for (const entry of entries) {
    if (!entry.link || !/\bcimb\b/i.test(entry.account)) continue;
    const other = pairs.get(entry.link.id);
    if (!other) {
      pairs.set(entry.link.id, entry);
      continue;
    }
    if (!!other.sgd === !!entry.sgd) continue;
    const [sg, my] = entry.sgd ? [entry, other] : [other, entry];
    const rate = my.cents / sg.sgd;
    if (rate > 0 && rate < 20)
      result[sg.date] =
        sg.date in result && result[sg.date] !== rate ? null : rate;
  }
  return result;
}

/** @param {import("./shared").LedgerData} state
 * @returns {import("./shared").ChecklistItem[]} */
export function checklistItems(state) {
  const cash = new Set(
    (state.accounts || []).filter((a) => a.kind === "Cash").map((a) => a.name),
  );
  const items = (state.checklist?.items || []).slice();
  const known = new Set([
    ...items.map((i) => i.account),
    ...(state.checklist?.removed || []),
  ]);
  const names = new Set((state.accounts || []).map((a) => a.name));
  for (const e of state.entries) if (!e.manual) names.add(e.account);
  for (const account of [...names].sort((a, b) => a.localeCompare(b))) {
    if (!cash.has(account) && !known.has(account))
      items.push({ account, label: account, enabled: true });
  }
  return items;
}

// Statement dates identify the billing cycle even if a card spans two months.
// For older imports use transaction dates, never the file upload date.
/** @param {import("./shared").LedgerData} state
 * @param {string} month */
export function statementChecklist(state, month) {
  const files = new Map(
    checkedHistory(state)
      .filter(({ file }) => file.importId)
      .map(({ file, check }) => [
        file.importId,
        { ...file, checkStatus: check.status },
      ]),
  );
  const items = checklistItems(state).filter(
    (item) =>
      item.enabled &&
      (!item.start || month >= item.start) &&
      (!item.end || month <= item.end),
  );
  const tracked = new Map(items.map((item) => [item.account, item]));
  const activity = new Map();
  for (const entry of state.entries) {
    const item = tracked.get(entry.account);
    if (entry.manual || !item) continue;
    const file = entry.importId ? files.get(entry.importId) : undefined;
    const cycleMonth =
      file?.statementMonth ||
      (item.closing && +entry.date.slice(8) > item.closing
        ? shiftMonth(entry.date, 1).slice(0, 7)
        : entry.date.slice(0, 7));
    if (cycleMonth !== month) continue;
    if (!activity.has(entry.account))
      activity.set(entry.account, { count: 0, legacy: 0, files: new Set() });
    const row = activity.get(entry.account);
    row.count++;
    if (file) row.files.add(file);
    else row.legacy++;
  }
  return items.map(({ account: name, label, closing }) => {
    const row = activity.get(name);
    /** @type {(import("./shared").LedgerData["history"][number] & {checkStatus:string})[]} */
    const sources = row ? [...row.files] : [];
    const review =
      !!row?.legacy ||
      sources.some(
        (f) =>
          f.partial ||
          f.difference ||
          f.checkStatus === "Mismatch" ||
          f.checkStatus === "Needs review" ||
          Object.values(f.issues || {}).some((n) => n > 0),
      );
    const key = JSON.stringify([month, name]);
    const signature = JSON.stringify([
      row?.count || 0,
      ...sources.map((f) => f.importId).sort(),
    ]);
    const marked = state.statementChecks?.[key] === signature;
    const status = marked
      ? row
        ? "Verified"
        : "Not due"
      : !row
        ? "Pending"
        : review
          ? "Review"
          : "Imported";
    return {
      name: label,
      account: name,
      closingDate: closing
        ? month +
          "-" +
          String(
            Math.min(
              closing,
              Number(Ledger.calendarPeriod(month).end.slice(-2)),
            ),
          ).padStart(2, "0")
        : undefined,
      key,
      signature,
      status,
      marked,
      count: Number(row?.count || 0),
      legacy: Number(row?.legacy || 0),
      sources,
    };
  });
}
