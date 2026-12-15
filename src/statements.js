import ledger from "./ledger.js";

const Statements = (() => {
  const sourceLabels = {
    auto: "Detect automatically",
    bank: "Bank account",
    card: "Credit card",
    tng: "Touch ’n Go",
    spendee: "Spendee"
  };
  const pdfHeader = ["Date", "Description", "Amount", "Type", "Currency"];
  const token = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}(?:[-/.](?:\d{4}|\d{2}))?|\d{1,2}[\s-]+[a-z]{3,9}(?:[\s,-]+(?:\d{4}|\d{2}(?![\s-]+(?:jan|feb|mar|apr|may|mei|jun|jul|aug|ogo|sep|oct|okt|nov|dec|dis)[a-z]*\b)))?)(?=[\s,]|$)/i;
  const amountPattern = /(?<![\w.,])(?:MYR|RM)?\s*[(-]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?:\s*[)\-])?(?:\s*(?:CR|DR)\b)?(?![\d.,])/gi;
  let spreadsheetLibrary;

  function readText(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return new TextDecoder("windows-1252").decode(bytes); }
  }

  function identifySource(name, text = "") {
    const key = ledger.normalize(name + " " + text);
    const spacedKey = key.replace(/_/g, " ");
    const wallet = /\b(touch n go|touchngo|tng|tng digital|tng ewallet)\b/.test(spacedKey);
    const bank = [
      [/\b(maybank|maybank2u|malayan banking|maybank islamic|m2u|mae)\b/, "Maybank"],
      [/\b(cimb|cimbclicks|cimb clicks|octo)\b/, "CIMB"],
      [/\b(hong leong|hongleong|hlb|hlb connect|hong leong bank)\b/, "Hong Leong"]
    ].find(([pattern]) => pattern.test(spacedKey))?.[1] || "";
    const card = /\b(credit card|creditcard|card statement|cardmember|card member|card number|card no|card ending|billed transactions|kad kredit)\b/.test(spacedKey);
    if (wallet && (!bank || /\b(tng digital|touch n go ewallet)\b/.test(spacedKey))) return { kind: "tng", account: "Touch ’n Go" };
    if (/\bspendee\b/.test(spacedKey)) return { kind: "spendee", account: "" };
    const type = card ? "card" : "bank";
    const masked = (name + " " + text).match(/(?:x|\*){3,}[\s-]*(\d{4})\b/i)?.[1];
    const account = bank ? bank + (card ? " card" : "") + (masked ? " •" + masked : "") : "";
    return { kind: type, account };
  }

  function fallbackKind(table, identified) {
    return identified.kind === "bank" && !identified.account && table.columns.account >= 0 &&
      (table.columns.category >= 0 || table.columns.type >= 0) ? "spendee" : identified.kind;
  }

  function loadSpreadsheet() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!spreadsheetLibrary) {
      spreadsheetLibrary = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/spreadsheet/xlsx.full.min.js";
        script.onload = () => resolve(window.XLSX);
        script.onerror = () => {
          spreadsheetLibrary = null;
          reject(new Error("The spreadsheet reader could not load. Save the file as CSV and try again."));
        };
        document.head.append(script);
      });
    }
    return spreadsheetLibrary;
  }

  async function read(file, askPassword) {
    if (file.size > 20 * 1024 * 1024) throw new Error("This file is larger than 20 MB. Try exporting a shorter period.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const magic = Array.from(bytes.slice(0, 4)).join(",");
    if (magic === "37,80,68,70") {
      // Use an absolute URL so Vite serves this vendored module unchanged in dev.
      const pdfPath = new URL("/pdf/pdf.min.mjs", document.baseURI).href;
      const pdf = await import(/* @vite-ignore */ pdfPath);
      pdf.GlobalWorkerOptions.workerSrc = new URL("/pdf/pdf.worker.min.mjs", document.baseURI).href;
      const task = pdf.getDocument({
        data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
        standardFontDataUrl: new URL("/pdf/standard_fonts/", document.baseURI).href,
        cMapUrl: new URL("/pdf/cmaps/", document.baseURI).href, cMapPacked: true
      });
      task.onPassword = (unlock, reason) => {
        askPassword(reason === pdf.PasswordResponses.INCORRECT_PASSWORD).then(password => {
          if (password === null) task.destroy();
          else unlock(password);
        });
      };
      try {
        const doc = await task.promise;
        if (doc.numPages > 80) throw new Error("This PDF has more than 80 pages. Export a shorter statement.");
        const lines = [];
        for (let index = 1; index <= doc.numPages; index++) {
          const page = await doc.getPage(index);
          const content = await page.getTextContent();
          lines.push(...positionText(content.items));
          page.cleanup();
        }
        if (!lines.length) throw new Error("This PDF has no selectable text. Download the original statement PDF or use a CSV export.");
        const firstTable = lines.findIndex(headingColumns);
        const headerText = lines.slice(0, firstTable >= 0 ? Math.min(firstTable, 18) : 8).map(line => line.text).join(" ");
        const identified = identifySource(file.name, headerText);
        const parsed = extractPdfRows(lines, identified.kind);
        if (!parsed.rows.length) throw new Error("No transaction table was recognised in this PDF. Try the original digital statement or a CSV export.");
        return { pdf: parsed, detected: identified.kind, account: identified.account, format: "PDF" };
      } finally {
        await task.destroy().catch(() => {});
      }
    }
    let table;
    let format = "CSV";
    const recognizedWorkbook = magic === "80,75,3,4" || magic === "208,207,17,224";
    if (recognizedWorkbook) {
      const sheetjs = await loadSpreadsheet();
      const workbook = sheetjs.read(bytes, { type: "array", cellDates: true });
      const sheets = workbook.SheetNames.map(name => {
        const rows = sheetjs.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: "", blankrows: false });
        const csv = rows.map(row => row.map(cell => {
          const value = cell instanceof Date
            ? cell.getFullYear() + "-" + String(cell.getMonth() + 1).padStart(2, "0") + "-" + String(cell.getDate()).padStart(2, "0")
            : String(cell ?? "");
          return '"' + value.replaceAll('"', '""') + '"';
        }).join(",")).join("\n");
        try { return ledger.readTable(csv); } catch { return null; }
      }).filter(Boolean);
      table = sheets.find(sheet => sheet.columns.date >= 0 && ["amount", "debit", "credit"].some(field => sheet.columns[field] >= 0)) || sheets[0];
      if (!table) throw new Error("The spreadsheet does not contain a transaction table.");
      format = "Spreadsheet";
    } else {
      if (/\.(pdf|xlsx?)$/i.test(file.name)) throw new Error("This file does not match its PDF or spreadsheet extension.");
      table = ledger.readTable(readText(bytes));
    }
    const identified = identifySource(file.name);
    return { table, detected: fallbackKind(table, identified), account: identified.account, format };
  }

  function positionText(items) {
    const lines = [];
    for (const item of items.filter(item => item.str?.trim() && item.transform).sort((a, b) => b.transform[5] - a.transform[5])) {
      const x = item.transform[4];
      const y = item.transform[5];
      let line = lines.at(-1);
      if (!line || Math.abs(line.y - y) > 2.2) {
        line = { y, parts: [] };
        lines.push(line);
      }
      line.parts.push({ x, width: item.width, text: item.str.trim() });
    }
    return lines.map(line => {
      const parts = line.parts.sort((a, b) => a.x - b.x);
      let cursor = 0;
      for (const part of parts) {
        part.index = cursor;
        cursor += part.text.length + 1;
      }
      return { parts, text: parts.map(part => part.text).join(" ") };
    });
  }

  function positionAt(line, index) {
    const part = line.parts.findLast(part => part.index <= index);
    return part ? part.x + part.width * Math.min(1, (index - part.index) / Math.max(1, part.text.length)) : 0;
  }

  function headingColumns(line) {
    const text = line.text;
    if (!/\b(date|tarikh)\b/i.test(text) || !/\b(description|details|particulars|transaction|butiran|keterangan|merchant|urus niaga)\b/i.test(text)) return null;
    const patterns = {
      debit: /\b(?:debit|withdrawals?|money out|pengeluaran)\b/i,
      credit: /\b(?:credit|deposits?|money in|kemasukan)\b/i,
      balance: /\b(?:balance|baki)\b/i,
      amount: /\b(?:amount|amaun|jumlah)\b/i
    };
    const columns = Object.entries(patterns).flatMap(([name, pattern]) => {
      const match = text.match(pattern);
      return match ? [{ name, x: positionAt(line, match.index + match[0].length / 2) }] : [];
    }).sort((a, b) => a.x - b.x);
    return columns.length ? { columns, postingFirst: /\b(?:posting|post) date\b.*\b(?:transaction|trans) date\b/i.test(text) } : null;
  }

  function scanDate(value, month) {
    const full = ledger.readDate(value);
    if (full) return full;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) return null;
    const [year, statementMonth] = month.split("-").map(Number);
    const guessed = ledger.readDate(value + (/^[\d]+[/-]/.test(value) ? "/" : " ") + year);
    if (!guessed) return null;
    const difference = +guessed.slice(5, 7) - statementMonth;
    const corrected = difference > 6 ? year - 1 : difference < -6 ? year + 1 : year;
    return (corrected === year ? guessed : corrected + guessed.slice(4));
  }

  function searchStatementMonth(lines) {
    for (let i = 0; i < Math.min(35, lines.length); i++) {
      if (!/\b(statement date|statement period|date of statement|tarikh penyata|tempoh penyata|transaction period)\b/i.test(lines[i].text)) continue;
      const pattern = /(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})|\d{1,2}[\s-]+[a-z]{3,9}[\s,-]+\d{4})/gi;
      const dates = lines[i].text.match(pattern) || lines[i + 1]?.text.match(pattern) || [];
      const parsed = dates.map(date => ledger.readDate(date)).filter(Boolean);
      if (parsed.length) return parsed.at(-1).slice(0, 7);
    }
    return "";
  }

  function extractPdfRows(lines, kind) {
    let layout = null;
    let pending = null;
    const rows = [];
    let unreadable = 0;
    const statementMonth = searchStatementMonth(lines);

    for (const line of lines) {
      const text = line.text;
      const headings = headingColumns(line);
      if (headings) {
        layout = headings;
        pending = null;
        continue;
      }
      const first = text.match(token);
      if (!first && (!pending || !layout)) continue;
      const second = first && text.slice(first[0].length).trimStart().match(token);
      const date = first ? (layout?.postingFirst && second ? second[0] : first[0]) : pending.date;
      const dateEnd = first ? (second ? text.indexOf(second[0], first[0].length) + second[0].length : first[0].length) : 0;
      const amounts = [...text.matchAll(amountPattern)].filter(match => match.index >= dateEnd);
      const body = text.slice(dateEnd, amounts[0]?.index).replace(/^\s*,\s*/, "").trim()
        .replace(/^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?\s*/i, "");
      const merchant = first ? body : (pending.merchant + " " + body).trim();
      if (!amounts.length) {
        pending = first && !amounts.length && body ? { date, merchant } : null;
        continue;
      }
      pending = null;
      if (!merchant || /\b(opening balance|closing balance|balance brought forward|balance carried forward|previous balance|baki awal|baki akhir|statement period|statement date|minimum payment|payment due date)\b/i.test(merchant)) continue;
      const candidates = amounts.map(match => {
        const parsed = ledger.readMoney(match[0]);
        const x = positionAt(line, match.index + match[0].length - 1);
        const column = layout?.columns.reduce((best, col) => !best || Math.abs(col.x - x) < Math.abs(best.x - x) ? col : best, null);
        return { value: match[0].trim(), parsed, field: column?.name };
      });
      // Card and wallet statements usually have one amount column. Account statements may also contain the running balance.
      const balance = candidates.length > 1 && layout?.columns.some(column => column.name === "balance") ? candidates.at(-1) : null;
      const usable = candidates.filter(candidate => candidate !== balance && candidate.parsed?.cents);
      if (usable.length !== 1) {
        unreadable++;
        continue;
      }
      const selected = usable[0];
      let type = "";
      if (selected.parsed.stated) type = selected.parsed.stated === "CR" ? "Credit" : "Debit";
      else if (selected.field === "debit") type = "Debit";
      else if (selected.field === "credit") type = "Credit";
      else if (/\b(refund|cashback|payment received|salary|credit interest|money received)\b/i.test(merchant)) type = "Credit";
      else if (kind === "tng" && /\b(reload|add money|top[ -]?up|tambah nilai)\b/i.test(merchant)) type = "Credit";
      else if (kind === "tng" && /\b(purchase|payment|paid|toll|parking|paydirect)\b/i.test(merchant)) type = "Debit";
      rows.push({ date, merchant, amount: selected.value, type, balance: balance?.parsed?.cents });
    }
    for (let index = 1; index < rows.length; index++) {
      const previous = rows[index - 1];
      const current = rows[index];
      if (current.type || !Number.isFinite(previous.balance) || !Number.isFinite(current.balance)) continue;
      const delta = current.balance - previous.balance;
      if (Math.abs(delta) === ledger.readMoney(current.amount).cents) current.type = delta < 0 ? "Debit" : "Credit";
    }
    return { rows, statementMonth, unreadable, needsMonth: rows.some(row => !ledger.readDate(row.date)) };
  }

  function pdfTable(pdf, month) {
    return {
      header: pdfHeader,
      columns: ledger.matchColumns(pdfHeader),
      rows: pdf.rows.map(row => [scanDate(row.date, month) || "", row.merchant, row.amount, row.type, "MYR"])
    };
  }

  return { sourceLabels, identifySource, positionText, extractPdfRows, pdfTable, read };
})();

export default Statements;
