"use strict";

const Ledger = (() => {
  const categories = ["Lunch", "Dinner", "Snacks", "Dining", "Groceries", "Transport", "Shopping", "Bills", "Entertainment", "Health", "Other", "Income", "Transfers"];
  const aliases = {
    date: ["date", "transaction date", "trans date", "txn date", "transaction datetime", "transaction date time", "date time", "posting date", "posted date", "value date", "tarikh", "tarikh transaksi", "tarikh urus niaga"],
    merchant: ["merchant", "merchant name", "payee", "description", "transaction description", "transaction details", "transaction particulars", "particulars", "details", "butiran", "keterangan", "recipient", "narration", "name", "title"],
    note: ["note", "notes", "remarks", "remark", "reference note", "memo", "catatan"],
    amount: ["amount", "transaction amount", "total amount", "amount myr", "amount rm", "transaction amount myr", "transaction amount rm", "jumlah", "amaun", "amaun rm"],
    debit: ["debit", "debit amount", "debit myr", "debit rm", "withdrawal", "withdrawals", "money out", "paid out", "outflow", "pengeluaran"],
    credit: ["credit", "credit amount", "credit myr", "credit rm", "deposit", "deposits", "money in", "paid in", "inflow", "kemasukan"],
    account: ["wallet", "wallet name", "account", "account name", "source account", "account alias", "bank", "akaun", "e wallet"],
    category: ["category", "category name", "kategori"],
    type: ["type", "transaction type", "payment type", "debit credit", "debit or credit", "dr cr", "direction", "jenis", "jenis transaksi"],
    currency: ["currency", "currency code", "mata wang"],
    mainAmount: ["amount in main currency", "main currency amount", "converted amount"],
    mainCurrency: ["main currency", "base currency"],
    reference: ["reference", "reference number", "reference no", "transaction reference", "transaction id", "reference id", "txn id", "order id", "no rujukan", "nombor rujukan"]
  };

  function normalize(value) {
    return String(value ?? "").trim().toLowerCase().normalize("NFKD")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  function tableRows(text, delimiter) {
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '"') {
        if (quoted && text[i + 1] === '"') {
          field += '"';
          i++;
        } else if (quoted || field.trim() === "") {
          quoted = !quoted;
        } else {
          field += char;
        }
      } else if (!quoted && (char === delimiter || char === "\n" || char === "\r")) {
        row.push(field.trim());
        field = "";
        if (char !== delimiter) {
          if (row.some(Boolean)) rows.push(row);
          row = [];
          if (char === "\r" && text[i + 1] === "\n") i++;
        }
      } else {
        field += char;
      }
    }
    if (quoted) throw new Error("A quoted field is incomplete. Export the CSV again and retry.");
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function matchColumns(header) {
    const normalized = header.map(normalize);
    return Object.fromEntries(Object.entries(aliases).map(([key, names]) => [
      key, names.reduce((match, name) => match < 0 ? normalized.indexOf(name) : match, -1)
    ]));
  }

  function readTable(text) {
    const content = text.replace(/^\uFEFF/, "");
    if (content.includes("\0") || content.startsWith("%PDF") || content.startsWith("PK\x03\x04")) {
      throw new Error("Choose a CSV export. If the statement is a spreadsheet, save it as CSV first.");
    }
    if (!content.trim()) throw new Error("This file is empty.");
    let fallback = null;
    for (const delimiter of [",", ";", "\t"]) {
      const rows = tableRows(content, delimiter);
      for (let i = 0; i < Math.min(rows.length - 1, 24); i++) {
        const header = rows[i];
        const columns = matchColumns(header);
        if (columns.date >= 0 && (columns.amount >= 0 || columns.debit >= 0 || columns.credit >= 0)) {
          return { header, columns, rows: rows.slice(i + 1) };
        }
        // Retain a likely header for manual column selection.
        if (header.length >= 2) {
          const score = Object.values(columns).filter(index => index >= 0).length * 100 + Math.min(header.length, 50);
          if (!fallback || score > fallback.score) fallback = { header, columns, rows: rows.slice(i + 1), score };
        }
      }
    }
    if (!fallback) throw new Error("This CSV needs a header row and at least one transaction.");
    return fallback;
  }

  function localToday(now = new Date()) {
    const fields = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(now);
    const part = type => fields.find(field => field.type === type).value;
    return part("year") + "-" + part("month") + "-" + part("day");
  }

  function dateFromParts(year, month, day) {
    if (!Number.isInteger(year) || year < 1900 || year > 2200 || month < 1 || month > 12 ||
        day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
    return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  }

  function readDate(value, order = "dmy") {
    const text = String(value ?? "").trim();
    const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]|$)/);
    if (iso) return dateFromParts(+iso[1], +iso[2], +iso[3]);
    const numeric = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s|$)/);
    if (numeric) {
      const year = +numeric[3] + (numeric[3].length === 2 ? 2000 : 0);
      return order === "mdy" ? dateFromParts(year, +numeric[1], +numeric[2]) : dateFromParts(year, +numeric[2], +numeric[1]);
    }
    const named = text.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{4}|\d{2})(?:\s|$)/);
    if (!named) return null;
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const malay = { mei: "may", ogo: "aug", okt: "oct", dis: "dec" };
    const name = named[2].toLowerCase().slice(0, 3);
    const year = +named[3] + (named[3].length === 2 ? 2000 : 0);
    return dateFromParts(year, months.indexOf(malay[name] || name) + 1, +named[1]);
  }

  function readMoney(value) {
    let text = String(value ?? "").trim().replace(/\u2212/g, "-");
    if (!text || text === "-") return null;
    const stated = text.match(/\s*(DR|CR)\s*$/i)?.[1]?.toUpperCase();
    text = text.replace(/\s*(DR|CR)\s*$/i, "").replace(/MYR|RM/gi, "").replace(/\s+/g, "");
    const negative = /^\(.*\)$/.test(text) || text.startsWith("-") || text.endsWith("-");
    text = text.replace(/^[+(\-]|[)\-]$/g, "");
    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) text = text.replaceAll(",", "");
    else if (/^\d+,\d{1,2}$/.test(text)) text = text.replace(",", ".");
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
    const [units, minor = ""] = text.split(".");
    const cents = Number(units) * 100 + Number(minor.padEnd(2, "0"));
    if (!Number.isSafeInteger(cents)) return null;
    return { cents, negative, stated };
  }

  const currencyIsMYR = value => ["", "myr", "rm", "malaysian ringgit"].includes(normalize(value));

  function readType(value) {
    const key = normalize(value);
    if (/^(transfer|pindahan|own account transfer|transfer between own accounts)$/.test(key)) return "transfer";
    if (/^(cr|c|credit|deposit|income|inflow|refund|money in|payment received|pendapatan|kemasukan)$/.test(key)) return "income";
    if (/^(dr|d|debit|withdrawal|expense|purchase|outflow|spending|money out|payment|perbelanjaan|pengeluaran)$/.test(key)) return "expense";
    return "";
  }

  function classify(merchant) {
    const key = normalize(merchant);
    if (/\b(lunch|nasi campur|nasi lemak|nasi kandar)\b/.test(key)) return "Lunch";
    if (/\b(dinner|steamboat|hotpot|supper)\b/.test(key)) return "Dinner";
    if (/\b(coffee|cafe|tea|tealive|starbucks|zus|bakery|bake|boba|snack|dessert|mixue|llaollao|secret recipe|familymart)\b/.test(key)) return "Snacks";
    if (/\b(food|restaurant|restoran|kedai makan|grabfood|foodpanda|kopitiam|ayam|mamak|mcdonald|mcdonalds|kfc|sushi|pizza|subway|marrybrown|burger)\b/.test(key)) return "Dining";
    if (/\b(grocery|groceries|supermarket|jaya grocer|lotus|mydin|aeon big|village grocer|99 speedmart|econsave|giant|ben s independent grocer|mercato|nsk)\b/.test(key)) return "Groceries";
    if (/\b(shell|petronas|caltex|petrol|grabcar|parking|rapid kl|rapidkl|transit|toll|ktmb|fuel|petron|mrt|lrt|monorail|parkir|rfid|paydirect|airasia ride)\b/.test(key)) return "Transport";
    if (/\b(shopee|lazada|uniqlo|shopping|department store|mr diy|daiso|courts|decathlon|senheng|ikea|aeon)\b/.test(key)) return "Shopping";
    if (/\b(tnb|tenaga nasional|maxis|celcomdigi|celcom|digi|unifi|utilities|internet|electricity|mobile bill|air selangor|indah water|astro|yes 5g|u mobile)\b/.test(key)) return "Bills";
    if (/\b(cinema|gsc|tgv|netflix|spotify|steam|disney plus|youtube premium|playstation)\b/.test(key)) return "Entertainment";
    if (/\b(watsons|guardian|pharmacy|farmasi|clinic|klinik|hospital|alpro|caring pharmacy|dental)\b/.test(key)) return "Health";
    return "Other";
  }

  function merchantKey(merchant) {
    const key = normalize(merchant);
    return key.replace(/^(?:(?:debit card purchase|credit card purchase|duitnow qr|pos purchase|card purchase|visa purchase|qr payment|e wallet payment) +)+/, "") || key;
  }

  function categoryFor(raw, merchant, type, rules) {
    if (type === "transfer") return "Transfers";
    if (type === "income") return "Income";
    const rule = rules[merchantKey(merchant)] || rules[normalize(merchant)];
    if (typeof rule === "string" && !["Income", "Transfers"].includes(rule)) return rule;
    const value = String(raw ?? "").trim().slice(0, 60);
    const key = normalize(value);
    if (/^(food drink|food drinks|food and drinks|restaurants|eating out|food|restaurant)$/.test(key)) {
      const guessed = classify(merchant);
      return ["Lunch", "Dinner", "Snacks"].includes(guessed) ? guessed : "Dining";
    }
    if (value && !["other", "others", "uncategorized", "uncategorised", "unknown"].includes(key)) {
      return categories.find(category => normalize(category) === key) || value;
    }
    return classify(merchant);
  }

  function fingerprint(entry) {
    const account = normalize(entry.account);
    if (entry.reference) return JSON.stringify(["ref", account, entry.reference.trim().toLowerCase(), entry.date, entry.cents, normalize(entry.merchant)]);
    return JSON.stringify([account, entry.date, entry.cents, entry.originalType || entry.type, normalize(entry.merchant)]);
  }

  function statementTransfer(merchant, rawType, source) {
    const description = normalize(merchant);
    const type = normalize(rawType);
    if (/\b(own account transfer|transfer between own accounts|credit card repayment|credit card payment|payment to credit card|cc payment|card bill payment|bayaran kad kredit|e wallet top up|ewallet top up|e wallet reload|ewallet reload|tng top up|tng reload|tng ewallet reload|touch n go reload|touch n go top up)\b/.test(description)) return true;
    if (source === "Credit card" && /\b(payment received|pymt received|payment thank you|thank you payment|payment via|autopayment received|auto debit payment|online payment|bayaran diterima)\b/.test(description)) return true;
    if (source === "Touch ’n Go" && /\b(reload|top up|topup|add money|tambah nilai|cash in)\b/.test(description + " " + type)) return true;
    return false;
  }

  function importEntries(table, options, existing, rules) {
    const entries = [];
    const issues = { invalid: 0, foreign: 0, duplicates: 0 };
    const originalCounts = new Map();
    const batchCounts = new Map();
    for (const entry of existing) {
      const key = fingerprint(entry);
      originalCounts.set(key, (originalCounts.get(key) || 0) + 1);
    }
    for (const row of table.rows) {
      const get = field => row[options.columns[field]] || "";
      const date = readDate(get("date"), options.order);
      const currency = get("currency");
      const isMYR = currencyIsMYR(currency);
      const canConvert = Boolean(get("mainCurrency")) && currencyIsMYR(get("mainCurrency")) && Boolean(get("mainAmount"));
      let amount = readMoney(get("amount"));
      const debit = readMoney(get("debit"));
      const credit = readMoney(get("credit"));
      const sourceAmount = debit?.cents ? debit : credit?.cents ? credit : amount;
      // Bank extracts may include closing balances and statement footers.
      if (!date || !sourceAmount?.cents || (debit?.cents && credit?.cents)) {
        issues.invalid++;
        continue;
      }
      if (!isMYR && !canConvert) {
        issues.foreign++;
        continue;
      }
      const merchant = (get("merchant") || get("note") || get("category") || "Unnamed transaction").slice(0, 180);
      const account = (options.account || get("account") || options.fallbackAccount).trim().slice(0, 50);
      const rawCategory = get("category");
      const rawType = readType(get("type"));
      const explicitType = rawType === "transfer" && options.source !== "Spendee" ? "" : rawType;
      const knownTransfer = /^(transfer|transfers|own accounts|own account transfer)$/.test(normalize(rawCategory)) ||
        statementTransfer(merchant, get("type"), options.source);
      const type = knownTransfer || explicitType === "transfer" ? "transfer" :
        explicitType || (debit?.cents ? "expense" : credit?.cents ? "income" :
          sourceAmount.stated ? readType(sourceAmount.stated) :
            sourceAmount.negative === (options.sign === "negative") ? "expense" : "income");
      if (!isMYR) amount = readMoney(get("mainAmount"));
      if (!isMYR && !amount?.cents) {
        issues.foreign++;
        continue;
      }
      const entry = {
        merchant, account, date, type, originalType: type,
        cents: isMYR ? sourceAmount.cents : amount.cents,
        category: categoryFor(rawCategory, merchant, type, rules),
        reference: get("reference").slice(0, 120),
        source: options.source
      };
      const key = fingerprint(entry);
      const seen = batchCounts.get(key) || 0;
      batchCounts.set(key, seen + 1);
      if (seen < (originalCounts.get(key) || 0) || (entry.reference && seen > 0)) {
        issues.duplicates++;
        continue;
      }
      entries.push(entry);
    }
    return { entries, issues };
  }

  function matchWalletFunding(entries, previous = []) {
    const combined = [...previous, ...entries];
    const reloads = combined.filter(entry => entry.source === "Touch ’n Go" && entry.type === "transfer" &&
      /\b(reload|top up|topup|add money|tambah nilai|cash in)\b/.test(normalize(entry.merchant)));
    const candidates = new Set(combined.filter(entry => entry.type === "expense" && entry.source !== "Touch ’n Go" &&
      /\b(touch n go|tng ewallet)\b/.test(normalize(entry.merchant)) &&
      !/\b(toll|parking|paydirect|rfid|travel)\b/.test(normalize(entry.merchant))));
    const match = (a, b) => a.cents === b.cents && normalize(a.account) !== normalize(b.account) &&
      Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= 86400000;
    return entries.map(entry => {
      if (!candidates.has(entry)) return entry;
      const matches = reloads.filter(reload => match(reload, entry));
      if (matches.length !== 1 || [...candidates].filter(candidate => match(matches[0], candidate)).length !== 1) return entry;
      return { ...entry, type: "transfer", category: "Transfers" };
    });
  }

  function monthStats(entries, month, today) {
    const [year, monthNumber] = month.split("-").map(Number);
    const numDays = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const dayCount = month === today.slice(0, 7) ? +today.slice(8) : numDays;
    const values = Array.from({ length: dayCount }, () => 0);
    const spending = entries.filter(entry => entry.type === "expense" && entry.date.slice(0, 7) === month);
    const categoryTotals = new Map();
    const merchants = new Set();
    let total = 0;
    for (const entry of spending) {
      total += entry.cents;
      const dayIndex = +entry.date.slice(8) - 1;
      if (dayIndex < dayCount) values[dayIndex] += entry.cents;
      categoryTotals.set(entry.category, (categoryTotals.get(entry.category) || 0) + entry.cents);
      merchants.add(normalize(entry.merchant));
    }
    return {
      total, spending, values, dayCount, merchants: merchants.size,
      dailyAverage: Math.round(total / dayCount), categories: [...categoryTotals].sort((a, b) => b[1] - a[1])
    };
  }

  function earlierMonth(month) {
    const [year, number] = month.split("-").map(Number);
    return number === 1 ? (year - 1) + "-12" : year + "-" + String(number - 1).padStart(2, "0");
  }

  function sampleEntries(today) {
    const rows = [
      [1, "TNB Electricity", "Bills", 8600, "CIMB"],
      [1, "Village Grocer", "Groceries", 6870, "Maybank"],
      [2, "ZUS Coffee", "Snacks", 1280, "Touch ’n Go"],
      [3, "Nasi Kandar Pelita", "Lunch", 1850, "Maybank"],
      [3, "Uniqlo", "Shopping", 8990, "CIMB"],
      [4, "Shell", "Transport", 5500, "Maybank"],
      [5, "Restoran Hameed", "Dinner", 3260, "Maybank"],
      [6, "Baker's Cottage", "Snacks", 1450, "Touch ’n Go"],
      [6, "Village Grocer", "Groceries", 9320, "Maybank"],
      [7, "Nasi Kandar Pelita", "Lunch", 2200, "Maybank"],
      [8, "Shopee", "Shopping", 6950, "CIMB"],
      [8, "Rapid KL", "Transport", 1000, "Touch ’n Go"],
      [9, "Unifi", "Bills", 12900, "CIMB"],
      [10, "Kedai Kopi Rasa", "Lunch", 2400, "Maybank"],
      [11, "Tealive", "Snacks", 1180, "Touch ’n Go"],
      [12, "Shell", "Transport", 6400, "Maybank"],
      [13, "Village Grocer", "Groceries", 14950, "Maybank"],
      [13, "Suki-Ya", "Dinner", 6290, "CIMB"],
      [15, "Nasi Kandar Pelita", "Lunch", 1980, "Maybank"],
      [16, "Village Grocer", "Groceries", 8290, "Maybank"],
      [17, "ZUS Coffee", "Snacks", 1140, "Touch ’n Go"],
      [18, "Restoran Little Heritage", "Dinner", 4600, "CIMB"],
      [19, "Rapid KL", "Transport", 600, "Touch ’n Go"],
      [20, "Kedai Kopi Rasa", "Lunch", 2450, "Maybank"],
      [20, "Baker's Cottage", "Snacks", 880, "Touch ’n Go"]
    ];
    const month = today.slice(0, 7);
    const last = earlierMonth(month);
    const count = +today.slice(8);
    return [last, month].flatMap((period, periodIndex) => rows.map(([day, merchant, category, cents, account], index) => ({
      id: "sample-" + periodIndex + "-" + index,
      date: period + "-" + String(periodIndex ? Math.max(1, Math.round(day * count / 20)) : day).padStart(2, "0"),
      merchant, category, account, cents: periodIndex ? cents : Math.round(cents * 0.88),
      type: "expense", reference: ""
    })));
  }

  return { categories, normalize, merchantKey, matchColumns, readTable, localToday, readDate, readMoney, importEntries, matchWalletFunding, monthStats, earlierMonth, sampleEntries };
})();

if (typeof module !== "undefined") module.exports = Ledger;
