import {extractTotals} from "./accuracy.js";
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
  const token = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}(?:[-/.](?:\d{4}|\d{2}))?|\d{1,2}[\s-]+[a-z]{3,9}(?:[\s,-]+(?:\d{4}|\d{2}(?![\s-]+(?:jan|feb|mar|mac|apr|may|mei|jun|jul|aug|ogo|sep|oct|okt|nov|dec|dis)[a-z]*\b)))?)(?=[\s,]|$)/i;
  const amountPattern = /(?<![\w.,])(?:MYR|RM|SGD|S\$)?\s*[(-]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?:\s*[)\-])?(?:\s*(?:CR|DR)\b)?(?![\d.,])/gi;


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
      [/\b(dbs|posb)\b/, "DBS Singapore"],
      [/\bcimb (sg|singapore)\b/, "CIMB Singapore"],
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

  function readWorkbook(bytes) {
    return new Promise((resolve,reject)=>{
      const worker=new Worker("/spreadsheet/read-worker.js");
      const timer=setTimeout(()=>finish(null),15000);
      function finish(sheets){
        worker.terminate();
        clearTimeout(timer);
        if(Array.isArray(sheets)) resolve(sheets);
        else reject(new Error("This workbook could not be read within the file limits. Try a shorter CSV export."));
      }
      worker.onerror=()=>finish(null);
      worker.onmessage=event=>finish(event.data);
      worker.postMessage(bytes,[bytes.buffer]);
    });
  }

  // Keep a bounded, local first-page image only for the active review.
  async function firstPagePreview(doc) {
    const canvas = document.createElement("canvas");
    try {
      const page = await doc.getPage(1);
      const size = page.getViewport({scale: 1});
      const viewport = page.getViewport({scale: 1440 / Math.max(size.width, size.height)});
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({canvasContext: canvas.getContext("2d"), viewport}).promise;
      return await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
    } catch {
      return null;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  async function read(file, askPassword, preview = false) {
    if (file.size > 20 * 1024 * 1024) throw new Error("This file is larger than 20 MB. Try exporting a shorter period.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if(bytes.byteLength > 20 * 1024 * 1024) throw new Error("This file is larger than 20 MB.");
    const magic = Array.from(bytes.slice(0, 4)).join(",");
    if ((file.telegramId || /\.pdf$/i.test(file.name)) && (magic !== "37,80,68,70" || bytes[4] !== 45))
      throw new Error("This document does not match the expected PDF format.");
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
        let textItems = 0;
        for (let index = 1; index <= doc.numPages; index++) {
          const page = await doc.getPage(index);
          const content = await page.getTextContent();
          textItems += content.items.length;
          if (textItems > 200000 || content.items.length>30000) throw new Error("This statement contains too much text. Choose a shorter export.");
          lines.push(...positionText(content.items));
          page.cleanup();
        }
        if (!lines.length) throw new Error("This PDF has no selectable text. Download the original statement PDF or use a CSV export.");
        const firstTable = lines.findIndex(headingColumns);
        const headerText = lines.slice(0, firstTable >= 0 ? Math.min(firstTable, 18) : 8).map(line => line.text).join(" ");
        const identified = identifySource(file.name, headerText);
        const parsed = extractPdfRows(lines, identified.kind);
        if (!parsed.rows.length) throw new Error("No transaction table was recognised in this PDF. Try the original digital statement or a CSV export.");
        return { preview: preview ? await firstPagePreview(doc) : null, currency:/\bSGD\b/i.test(headerText) && !/\bMYR\b/i.test(headerText)?"SGD":"", pdf: parsed, detected: identified.kind, account: identified.account, format: "PDF" };
      } finally {
        await task.destroy().catch(() => {});
      }
    }
    let table;
    let format = "CSV";
    const recognizedWorkbook = magic === "80,75,3,4" || magic === "208,207,17,224";
    if (recognizedWorkbook) {
      const sheets = (await readWorkbook(bytes)).map(csv=>{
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
    return columns.length ? { columns, postingFirst: /\b(?:posting|post|posted) date\b.*\b(?:transaction|trans|txn) date\b/i.test(text) } : null;
  }

  const shortYear = /^(\d{1,2}[-/.]\d{1,2}|\d{1,2}[ -]+[a-z]{3,9})[-/., ]+\d{2}$/i;
  function scanDate(value, month, order) {
    // A PDF can put a second day or a merchant number after a yearless date.
    // Only reinterpret short years on request, never an explicit four-digit year.
    const short = value.match(shortYear);
    if (short && order === "statement") value = short[1];
    const full = ledger.readDate(value, order);
    if (full) return full;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) return null;
    const [year, statementMonth] = month.split("-").map(Number);
    const dated = y => ledger.readDate(value + (/^\d+[-/.]/.test(value) ? "/" : " ") + y);
    const guessed = dated(year) || dated(year - 1) || dated(year + 1);
    if (!guessed) return null;
    const difference = +guessed.slice(5, 7) - statementMonth;
    const corrected = difference > 6 ? year - 1 : difference < -6 ? year + 1 : year;
    return dated(corrected);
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
      else if ((kind === "card" || !selected.parsed.negative) && /\b(refund|cashback|payment received|salary|payroll|gaji|dividen|dividend|credit interest|interest credited|money received)\b/i.test(merchant)) type = "Credit";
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
    const shortYears = rows.some(row => shortYear.test(row.date));
    return { rows, totals: extractTotals(lines), statementMonth, unreadable, shortYears, needsMonth: rows.some(row => !ledger.readDate(row.date)) };
  }

  function pdfTable(pdf, month, order = "dmy") {
    return {
      header: pdfHeader,
      columns: ledger.matchColumns(pdfHeader),
      rows: pdf.rows.map(row => [scanDate(row.date, month, order) || "", row.merchant, row.amount, row.type, ""])
    };
  }

  return { sourceLabels, identifySource, positionText, extractPdfRows, pdfTable, read };
})();

export default Statements;
