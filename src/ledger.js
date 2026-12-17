"use strict";

const Ledger = (() => {
  const categories = ["Lunch", "Dinner", "Snacks", "Dining", "Groceries", "Transport", "Shopping", "Bills", "Entertainment", "Health", "Other", "Income", "Transfers"];
  const aliases = {
    date: ["date", "transaction date", "trans date", "txn date", "transaction datetime", "transaction date time", "date time", "posting date", "posted date", "value date", "tarikh", "tarikh transaksi", "tarikh urus niaga"],
    merchant: ["merchant", "merchant name", "payee", "description", "transaction description", "transaction details", "transaction particulars", "particulars", "details", "butiran", "keterangan", "recipient", "narration", "name", "title"],
    note: ["note", "notes", "remarks", "remark", "reference note", "memo", "catatan"],
    amount: ["amount", "transaction amount", "total amount", "amount myr", "amount rm", "amount sgd", "transaction amount myr", "transaction amount rm", "jumlah", "amaun", "amaun rm"],
    debit: ["debit", "debit amount", "debit myr", "debit rm","debit sgd", "withdrawal", "withdrawals", "money out", "paid out", "outflow", "pengeluaran"],
    credit: ["credit", "credit amount", "credit myr", "credit rm","credit sgd", "deposit", "deposits", "money in", "paid in", "inflow", "kemasukan"],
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
    let cells=0;
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      if (row.length >= 128 || rows.length > 20000 || field.length > 32768 || cells>500000)
        throw new Error("This table exceeds the import limits. Export a shorter statement.");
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
        cells++;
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
      if (order === "ymd" && numeric[3].length === 2)
        return dateFromParts(2000 + +numeric[1], +numeric[2], +numeric[3]);
      const year = +numeric[3] + (numeric[3].length === 2 ? 2000 : 0);
      return order === "mdy" ? dateFromParts(year, +numeric[1], +numeric[2]) : dateFromParts(year, +numeric[2], +numeric[1]);
    }
    const named = text.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{4}|\d{2})(?:\s|$)/);
    if (!named) return null;
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const malay = { mac: "mar", mei: "may", ogo: "aug", okt: "oct", dis: "dec" };
    const name = named[2].toLowerCase().slice(0, 3);
    const year = +named[3] + (named[3].length === 2 ? 2000 : 0);
    return dateFromParts(year, months.indexOf(malay[name] || name) + 1, +named[1]);
  }

  function readMoney(value) {
    let text = String(value ?? "").trim().replace(/\u2212/g, "-");
    if (!text || text === "-") return null;
    const stated = text.match(/\s*(DR|CR)\s*$/i)?.[1]?.toUpperCase();
    text = text.replace(/\s*(DR|CR)\s*$/i, "").replace(/SGD|S\$|MYR|RM/gi, "").replace(/\s+/g, "");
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

  // Match a service before its parent brand, and the store before its location.
  // A food name alone does not tell us which meal the user ate.
  /** @type {Array<[string, RegExp]>} */
  const merchantPatterns = [
    ["Lunch", /\b(lunch|makan tengah hari)\b/],
    ["Dinner", /\b(dinner|supper|makan malam)\b/],
    ["Transport", /\b(parking|parkir|toll|tol|rfid|paydirect|grab ?car|grab ride|airasia ride|rapid ?kl|ktmb|mrt|lrt|monorail|transit)\b/],
    ["Groceries", /\b(grab ?mart|panda ?mart|foodpanda shops)\b/],
    ["Dining", /\b(grab ?food|food ?panda|shopee ?food)\b/],
    ["Health", /\b(sunway ?multi ?care|multi ?care pharmacy|watsons?|guardian|pharmacy|farmasi|clinic|klinik|hospital|alpro|dental|big pharmacy)\b/],
    ["Entertainment", /\b(cinema|gsc|tgv|netflix|spotify|steam|disney plus|youtube premium|playstation|golden screen cinemas|mbo cinemas)\b/],
    ["Bills", /\b(tnb|tenaga nasional|maxis|celcom ?digi|celcom|digi|unifi|utilities|internet|electricity|mobile bill|air selangor|syabas|indah water|iwk|astro|yes 5g|u ?mobile|telekom malaysia|bil air|bil elektrik)\b/],
    ["Transport", /\b(shell|petronas|caltex|ctx|petrol|fuel|petron|bhp ?petrol|setel)\b/],
    ["Snacks", /\b(cbtl|coffee|cafe|tea|tealive|starbucks|zus|bakery|bake|boba|snack|dessert|mixue|llaollao|secret recipe|family ?mart|mynews|my news com|chagee|kenangan coffee|baskin robbins)\b/],
    ["Dining", /\b(rest (?!(?:stop|area|house|day)\b)[a-z]+|restaurant|restoran|kedai makan|kedai makanan|kafe|tom ?yam|tomya|kopitiam|mamak|mcdonalds?|kfc|sushi|pizza|subway|marrybrown|burger|nasi campur|nasi lemak|nasi kandar|steamboat|hot ?pot|warung|medan selera|ayam penyet|ayam goreng|satay|texas chicken|domino s)\b/],
    ["Shopping", /\b(shopee|lazada|uniqlo|department store|mr d ?i ?y|daiso|courts|decathlon|senheng|ikea|popular bookstore|bookxcess)\b/],
    ["Groceries", /\b(grocery|groceries|supermarket|jaya grocer|lotus|mydin|aeon big|village grocer|speed ?mart|99 ?speed ?mart|gs ?mart|econsave|giant|ben s independent grocer|mercato|nsk|kedai runcit|pasar raya|pasaraya|pasar basah|billion supermarket|the food merchant|tf value mart)\b/],
    ["Dining", /\b(food|ayam)\b/],
    ["Shopping", /\b(shopping|aeon)\b/],
  ];

  function legacyMerchantKey(merchant) {
    const key = normalize(merchant);
    return key.replace(/^(?:(?:debit card purchase|credit card purchase|duitnow qr|pos purchase|card purchase|visa purchase|qr payment|e wallet payment) +)+/, "") || key;
  }

  function merchantKey(merchant) {
    // Keep branch names and numbers such as 99 Speedmart. Strip only labelled
    // transaction IDs and payment rails, never arbitrary numbers in the name.
    return normalize(merchant)
      .replace(/^(?:(?:duit ?now qr(?: pay(?:ment)?)?|qr pay(?:ment)?|qrpay|pos purchase|(?:debit card|credit card|card|visa|mastercard) purchase|e ?wallet payment) +)+/, "")
      .replace(/ (?:ref(?:erence)?|rrn|txn|transaction id|no rujukan)(?: no)? (?=[a-z0-9]*\d)[a-z0-9]{6,}$/, "")
      .trim();
  }

  function canRemember(merchant) {
    const key = merchantKey(merchant);
    return /\p{L}/u.test(key) &&
      !/^(?:duit ?now qr(?: pay(?:ment)?)?|qr pay(?:ment)?|unnamed transaction|other|unknown|grab|grabpay|payment|purchase|debit|credit|deposit|transfer|tng|touch n go|e ?wallet|visa|mastercard|jompay|fpx|duit ?now|qr|qrpay|duit ?now transfer|online transfer|bank transfer|fund transfer|interbank giro|ibg|card purchase|salary|gaji|payroll|cash|ref \w+)$/u.test(key);
  }

  function savedCategory(merchant, rules) {
    if (!canRemember(merchant)) return;
    for (const key of [merchantKey(merchant), legacyMerchantKey(merchant), normalize(merchant)]) {
      const rule = Object.hasOwn(rules, key) && rules[key];
      if (typeof rule === "string" && rule && !["Income","Transfers"].includes(rule)) return rule;
    }
  }

  function suggestion(merchant, rules = {}) {
    const saved = savedCategory(merchant, rules);
    if (saved) return { category: saved, saved: true, reason: "Your saved rule" };
    const key = merchantKey(merchant);
    for (const [category, pattern] of merchantPatterns) {
      const match = key.match(pattern);
      if (match) return { category, reason: "Matched “" + match[0] + "”" };
    }
    return { category: "Other", reason: "No merchant match" };
  }

  function reviewSuggestion(entry, rules) {
    if (entry.type !== "expense" || entry.categoryReviewed) return null;
    const match = suggestion(entry.merchant, rules);
    if (match.category === "Other" || match.category === entry.category) return null;
    // Never propose replacing a custom or explicit meal label with a broad guess.
    if (!match.saved && ((!categories.includes(entry.category) && !/^(others?|uncategori[sz]ed|unknown)$/i.test(entry.category)) ||
       (["Lunch", "Dinner"].includes(entry.category) && match.category === "Dining"))) return null;
    return match;
  }

  function categoryFor(raw, merchant, type, rules) {
    if (type === "transfer") return "Transfers";
    if (type === "income") return "Income";
    const guess = suggestion(merchant, rules);
    if (guess.saved) return guess.category;
    const value = String(raw ?? "").trim().slice(0, 60);
    const key = normalize(value);
    if (/^(food drink|food drinks|food and drinks|restaurants|eating out|food|restaurant)$/.test(key)) {
      return ["Lunch", "Dinner", "Snacks", "Groceries"].includes(guess.category) ? guess.category : "Dining";
    }
    if (value && !["other", "others", "uncategorized", "uncategorised", "unknown", "income", "expense", "expenses", "payment", "purchase", "debit", "qr payment", "duitnow qr"].includes(key)) {
      return categories.find(category => normalize(category) === key) || value;
    }
    return guess.category;
  }

  function fingerprint(entry) {
    const account = normalize(entry.account);
    const value = entry.sgd ? "SGD"+entry.sgd : entry.cents;
    if (entry.reference) return JSON.stringify(["ref", account, entry.reference.trim().toLowerCase(), entry.date, value, normalize(entry.merchant)]);
    return JSON.stringify([account, entry.date, value, entry.originalType || entry.type, normalize(entry.merchant)]);
  }

  function rateFor(date, rates, override) {
    if (override) return Number(override)>0 && Number(override)<20 ? {rate:Number(override), rateDate:date, rateSource:"Manual"} : null;
    for (let back=0;back<=7;back++){
      const day = new Date(Date.parse(date)-back*86400000).toISOString().slice(0,10);
      const rate = rates?.[day];
      if(Number.isFinite(rate)&&rate>0&&rate<20) return {rate,rateDate:day,rateSource:"ECB"};
    }
    return null;
  }

  /** @param {import("./shared").Entry[]} entries */
  function yearChanges(entries, from, to, account = "", month = "") {
    if (from === to || !/^\d{4}$/.test(to) || +to < 1900 || to > localToday().slice(0,4)) return [];
    const existing = new Set(entries.filter(e => e.date.startsWith(to + "-")).map(fingerprint));
    return entries.filter(e => !e.manual && e.date.startsWith(from + "-") &&
      (!account || e.account === account) && (!month || e.date.startsWith(month + "-")))
      .sort((a,b) => a.date.localeCompare(b.date)).map(entry => {
        const date = to + entry.date.slice(4);
        const reason = entry.sgd||entry.link ? "FX or linked transfer" : !readDate(date) ? "Invalid date" :
          existing.has(fingerprint({...entry, date})) ? "Possible duplicate" : "";
        return {entry, date, reason};
      });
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
    const issues = { invalid: 0, foreign: 0, duplicates: 0, missingRates:0, excluded:0 };
    const missingYears = new Set();
    const skipped=[];
    let debits=0,credits=0;
    const currencies=new Set();
    const originalCounts = new Map();
    const batchCounts = new Map();
    for (const entry of existing) {
      const key = fingerprint(entry);
      originalCounts.set(key, (originalCounts.get(key) || 0) + 1);
    }
    for (const [rowIndex,row] of table.rows.entries()) {
      const get = field => row[options.columns[field]] || "";
      const edit=options.edits?.get(rowIndex);
      const date = readDate(edit?.date || get("date"), options.order);
      const marked = [get("amount"), get("debit"), get("credit")].join(" ");
      const currency = get("currency").trim() || (/SGD|S\$/i.test(marked) ? "SGD" : /MYR|RM/i.test(marked) ? "MYR" : options.currency || "MYR");
      const sgd = ["sgd","singapore dollar","s$"].includes(currency.toLowerCase());
      const isMYR = currencyIsMYR(currency);
      const canConvert = Boolean(get("mainCurrency")) && currencyIsMYR(get("mainCurrency")) && Boolean(get("mainAmount"));
      let amount = readMoney(get("amount"));
      const debit = readMoney(get("debit"));
      const credit = readMoney(get("credit"));
      const sourceAmount = debit?.cents ? debit : credit?.cents ? credit : amount;
      // Bank extracts may include closing balances and statement footers.
      if (!date || !sourceAmount?.cents || (debit?.cents && credit?.cents)) {
        skipped.push([rowIndex,"Invalid date, zero or ambiguous amount"]); issues.invalid++;
        continue;
      }
      if (!isMYR && !canConvert && !sgd) {
        skipped.push([rowIndex,"Unsupported currency"]);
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
      const direction = (explicitType !== "transfer" && explicitType) || (debit?.cents ? "expense" : credit?.cents ? "income" :
          sourceAmount.stated ? readType(sourceAmount.stated) :
          /^(salary|payroll|gaji|dividend|dividen)$/.test(normalize(get("type"))) && !sourceAmount.negative ? "income" :
            sourceAmount.negative === (options.sign === "negative") ? "expense" : "income");
      const type = knownTransfer || explicitType==="transfer" ? "transfer" : direction;
      currencies.add(sgd?"SGD":isMYR?"MYR":currency.toUpperCase());
      if(direction==="income")credits+=sourceAmount.cents;
      else debits+=sourceAmount.cents;
      let fx;
      if (!isMYR){
        amount=canConvert ? readMoney(get("mainAmount")) : null;
        if(sgd){
          fx = amount?.cents ? {rate:amount.cents/sourceAmount.cents, rateDate:date,rateSource:"Statement"} :
            !options.rate && options.cimb?.[date] ? {rate:options.cimb[date],rateDate:date,rateSource:"CIMB"} :
            rateFor(date,options.rates,edit?.rate || options.rate);
          if(!fx) { missingYears.add(date.slice(0,4));issues.missingRates++;skipped.push([rowIndex,"Missing SGD rate"]);continue; }
          amount={cents:Math.round(sourceAmount.cents*fx.rate)};
        }
        if(!amount?.cents || !Number.isSafeInteger(amount.cents)) {issues.foreign++;skipped.push([rowIndex,"Invalid conversion"]);continue;}
      }
      const entry = {
        merchant, account, date, type, originalType: type, direction,
        ...(fx?{sgd:sourceAmount.cents,...fx}:{}),
        cents: isMYR ? sourceAmount.cents : amount.cents,
        category: categoryFor(rawCategory, merchant, type, rules),
        ...(type === "income" ? { incomeSource: incomeSource({merchant: rawCategory + " " + get("type") + " " + merchant}) } : {}),
        reference: get("reference").slice(0, 120),
        source: options.source
      };
      const key = fingerprint(entry);
      const seen = batchCounts.get(key) || 0;
      batchCounts.set(key, seen + 1);
      if (seen < (originalCounts.get(key) || 0) || (entry.reference && seen > 0)) {
        skipped.push([rowIndex,"Duplicate"]); issues.duplicates++;
        continue;
      }
      if (options.review) {
        entry.rowIndex=rowIndex;
        if(edit?.exclude) {entry.excluded=true;issues.excluded++;}
      }
      entries.push(entry);
    }
    return { entries, issues, skipped, missingYears, debits, credits, currencies:[...currencies] };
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

  const incomeSources = ["Salary", "Freelance", "Business", "Investments", "Rental", "Refunds", "Other income"];
  function incomeSource(entry) {
    if (incomeSources.includes(entry.incomeSource)) return entry.incomeSource;
    const text = normalize(entry.merchant);
    if (/\b(refund|reversal|cashback|cash back|bayaran balik)\b/.test(text)) return "Refunds";
    if (/\b(salary|payroll|gaji|bonus|wages)\b/.test(text)) return "Salary";
    if (/\b(freelance|freelancer|gig payment|honorarium)\b/.test(text)) return "Freelance";
    if (/\b(dividend|dividen|interest|faedah|profit credit|distribution income)\b/.test(text)) return "Investments";
    if (/\b(rent|rental|sewa)\b/.test(text)) return "Rental";
    if (/\b(sales|business|invoice|jualan)\b/.test(text)) return "Business";
    return "Other income";
  }

  function monthStats(entries, month, today) {
    return rangeStats(entries, calendarPeriod(month), today);
  }

  function calendarPeriod(key) {
    const year = Number(key.slice(0, 4));
    if (key.length === 4) return {start:key+"-01-01", end:key+"-12-31", mode:"Year"};
    const end = new Date(Date.UTC(year, Number(key.slice(5)), 0)).toISOString().slice(0,10);
    return {start:key+"-01", end, mode:"Month"};
  }

  function inPeriod(date, period) {
    return date >= period.start && date <= period.end;
  }

  function rangeStats(entries, period, today) {
    const {start, end, mode} = period;
    const days = last => (Date.parse(last) - Date.parse(start)) / 86400000 + 1;
    const dayCount = days(inPeriod(today, period) ? today : end);
    const monthly = mode === "Year" || days(end) > 62;
    const monthIndex = date => Number(date.slice(0,4))*12 + Number(date.slice(5,7));
    const indexOf = date => monthly ? monthIndex(date)-monthIndex(start) : days(date)-1;
    const scoped = entries.filter(entry => inPeriod(entry.date, period));
    const last = mode === "Month" && inPeriod(today,period)
      ? scoped.reduce((latest,e)=>e.date>latest?e.date:latest,today) : end;
    const keys = Array.from({length:indexOf(last)+1}, (_,i)=>{
      const date = new Date(start);
      if (monthly) date.setUTCMonth(date.getUTCMonth()+i,1);
      else date.setUTCDate(date.getUTCDate()+i);
      return date.toISOString().slice(0,monthly?7:10);
    });
    const values = keys.map(()=>0);
    const incomeValues = keys.map(()=>0);
    const sources = new Map();
    let income = 0, incomeCount = 0;
    for (const entry of scoped) {
      if (entry.type !== "income") continue;
      const source = incomeSource(entry);
      income += entry.cents;
      incomeCount++;
      const index = indexOf(entry.date);
      incomeValues[index] += entry.cents;
      sources.set(source, (sources.get(source) || 0) + entry.cents);
    }
    const spending = scoped.filter(entry => entry.type === "expense");
    const categoryTotals = new Map();
    const merchants = new Set();
    let total = 0;
    for (const entry of spending) {
      total += entry.cents;
      const dayIndex = indexOf(entry.date);
      values[dayIndex] += entry.cents;
      categoryTotals.set(entry.category, (categoryTotals.get(entry.category) || 0) + entry.cents);
      merchants.add(normalize(entry.merchant));
    }
    return {
      keys, monthly, income, incomeCount, net: income - total, incomeValues,
      sources: [...sources].sort((a,b) => b[1] - a[1]),
      total, spending, values, dayCount, merchants: merchants.size,
      dailyAverage: Math.round(total / dayCount), categories: [...categoryTotals].sort((a, b) => b[1] - a[1])
    };
  }

  function earlierMonth(month) {
    const [year, number] = month.split("-").map(Number);
    return number === 1 ? (year - 1) + "-12" : year + "-" + String(number - 1).padStart(2, "0");
  }

  return { rateFor, yearChanges, categories, incomeSources, incomeSource, normalize, merchantKey, canRemember, suggestion, reviewSuggestion, matchColumns, readTable, localToday, readDate, readMoney, importEntries, matchWalletFunding, calendarPeriod, inPeriod, rangeStats, monthStats, earlierMonth };
})();

export default Ledger;
