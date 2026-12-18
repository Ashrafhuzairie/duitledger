import {
  labels,
  confidence,
  dateWarning,
  reconcile,
  comparisonText,
} from "./accuracy";
import { filenameMonth, statementLabel } from "./statementLabel";
import { cimbRates } from "./finance";
import { accountFetch } from "./utils/supabase";
import Ledger from "./ledger";
import Statements from "./statements";
import { icons, plural, money } from "./shared";
const icon = (name) =>
  '<i class="icon" aria-hidden="true">&#' + icons[name] + ";</i>";
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );

export function mountImport(root, state, saveState, onComplete, files) {
  const $ = (selector) =>
    selector === "#import-dialog" ? root : root.querySelector(selector);
  let writing = false;
  const cimb = cimbRates(state.entries);
  const rates = {},
    requested = new Set(),
    loading = new Set();
  async function loadRates(year) {
    if (requested.has(year) || requested.size >= 24) return;
    requested.add(year);
    loading.add(year);
    try {
      const response = await accountFetch("/api/rates/" + year, "GET");
      if (response.ok) Object.assign(rates, await response.json());
    } catch {
      /* A manual quote remains available offline. */
    } finally {
      loading.delete(year);
      if (root.open && !writing && $("#import-preview-result"))
        showImportResult();
    }
  }
  let importDraft;
  let importBatch = [];
  let nextFileNumber = 1;
  let importSource = "auto";
  let cancelUnlock;
  let readingFile = 0;
  function startImport(source = "auto") {
    importDraft = null;
    importBatch = [];
    importSource = source;
    renderImportStart();
    $("#import-dialog").showModal();
  }

  const statementInput =
    '<input id="import-file" type="file" accept=".pdf,.csv,.tsv,.txt,.xlsx,.xls,application/pdf,text/csv" multiple hidden>';

  function sourceOptions(value) {
    return Object.entries(Statements.sourceLabels)
      .map(
        ([key, label]) =>
          '<option value="' +
          key +
          '"' +
          (key === value ? " selected" : "") +
          ">" +
          label +
          "</option>",
      )
      .join("");
  }

  function renderImportStart() {
    $("#import-title").textContent = "Import statements";
    $("#import-description").textContent =
      "Add a month of bank, credit-card and Touch ’n Go statements.";
    $("#import-body").innerHTML =
      '<div class="form-grid"><label class="form-field">Statement type<select class="select-field" id="import-source">' +
      sourceOptions(importSource) +
      '</select></label><div class="drop-zone" id="drop-zone">' +
      icon("file") +
      "<strong>Drop your statements here</strong><p>PDF, CSV and Excel · Up to 20 MB each</p>" +
      '<button type="button" class="button button-outline" data-action="choose-file">Choose files</button>' +
      statementInput +
      '</div><div id="import-error" class="error-text" role="status" hidden></div></div>';
    $("#import-footer").innerHTML =
      '<button type="button" class="button button-outline" data-close="import-dialog">Cancel</button>';
  }

  function selectedSource(item) {
    return item.source === "auto" ? item.detected : item.source;
  }

  function sourceName(item) {
    return Statements.sourceLabels[selectedSource(item)] || "Bank account";
  }

  function statementAccount(item) {
    if (item.account) return item.account;
    if (item.table?.columns.account >= 0 && !item.detectedAccount) return "";
    return item.detectedAccount || "";
  }

  function updateImportError(message) {
    const error = $("#import-error");
    if (!error) return;
    error.textContent = message;
    error.hidden = !message;
  }

  function askStatementPassword(name, incorrect) {
    $("#import-title").textContent = "Unlock statement";
    $("#import-description").textContent = name;
    $("#import-body").innerHTML =
      '<form id="statement-password-form" class="form-grid">' +
      '<label class="form-field">PDF password<input class="field-input" id="statement-password" type="password" autocomplete="off" required></label>' +
      '<p class="form-hint">The password is used in this browser to open this file.</p>' +
      (incorrect
        ? '<p class="error-text" role="status">That password didn’t unlock the PDF. Check it and try again.</p>'
        : "") +
      "</form>";
    $("#import-footer").innerHTML =
      '<button type="button" class="button button-outline" id="skip-locked-file">Skip file</button>' +
      '<button class="button button-primary" type="submit" form="statement-password-form">Unlock PDF</button>';
    $("#statement-password").focus();
    return new Promise((resolve) => {
      const finish = (password) => {
        cancelUnlock = null;
        $("#statement-password").value = "";
        resolve(password);
      };
      cancelUnlock = () => finish(null);
      $("#statement-password-form").addEventListener(
        "submit",
        (event) => {
          event.preventDefault();
          finish($("#statement-password").value);
        },
        { once: true },
      );
      $("#skip-locked-file").addEventListener("click", () => finish(null), {
        once: true,
      });
    });
  }

  async function selectFiles(files) {
    const list = Array.from(files || []);
    if (!list.length || !$("#import-dialog").open) return;
    if (list.length + importBatch.length > 20) {
      updateImportError("Import up to 20 statements at a time.");
      return;
    }
    const totalBytes = [...list, ...importBatch].reduce(
      (n, file) => n + (file.size || 0),
      0,
    );
    if (totalBytes > 60 * 1024 * 1024) {
      updateImportError("Choose at most 60 MB of statements per batch.");
      return;
    }
    const token = ++readingFile;
    const firstNew = importBatch.length;
    const source = $("#import-source")?.value || "auto";
    for (const file of list) {
      const name = file.name.slice(0, 180) || "Untitled statement";
      $("#import-title").textContent = "Reading statements";
      $("#import-description").textContent = name;
      $("#import-body").innerHTML =
        '<p class="preview-summary" role="status">Reading file ' +
        (importBatch.length - firstNew + 1) +
        " of " +
        list.length +
        " in your browser…</p>";
      $("#import-footer").innerHTML =
        '<button type="button" class="button button-outline" data-close="import-dialog">Cancel</button>';
      const namedMonth = filenameMonth(name);
      const draft = {
        name,
        importId: makeId(),
        fileNumber: nextFileNumber++,
        edits: new Map(),
        selected: new Set(),
        page: 0,
        rate: "",
        expected: {},
        source,
        account: "",
        order: "dmy",
        sign: "",
        month: namedMonth,
        monthFromName: !!namedMonth,
        size: file.size,
        telegramId: file.telegramId,
      };
      try {
        const digest = await crypto.subtle.digest(
          "SHA-256",
          await file.arrayBuffer(),
        );
        draft.digest = Array.from(new Uint8Array(digest), (v) =>
          v.toString(16).padStart(2, "0"),
        ).join("");
        if (
          importBatch.some((b) => b.digest === draft.digest && !b.error) ||
          state.history.some((b) => b.digest === draft.digest && !b.partial)
        )
          throw new Error(
            "This exact statement is already in the ledger or batch. Remove it here, or undo its previous import first.",
          );
        const result = await Statements.read(
          file,
          (incorrect) => {
            if (token !== readingFile) return Promise.resolve(null);
            return askStatementPassword(
              draft.fileNumber + " · " + name,
              incorrect,
            );
          },
          true,
        );
        if (token !== readingFile || !$("#import-dialog").open) return;
        Object.assign(draft, result);
        draft.expected = { ...result.pdf?.totals };
        draft.detectedAccount = result.account;
        draft.account = "";
        if (draft.pdf?.statementMonth) {
          draft.month = draft.pdf.statementMonth;
          draft.monthFromName = false;
        }
        if (draft.pdf)
          draft.table = Statements.pdfTable(draft.pdf, draft.month);
        draft.columns = { ...draft.table.columns };
        draft.currency ||= state.accounts?.find(
          (a) => a.name === draft.detectedAccount,
        )?.currency;
        draft.currency ||=
          /singapore/i.test(result.account) ||
          draft.table.header.some((h) => /\bsgd\b/i.test(h))
            ? "SGD"
            : "MYR";
      } catch (error) {
        if (token !== readingFile || !$("#import-dialog").open) return;
        draft.error =
          error?.message === "Loading aborted"
            ? "This password-protected PDF was skipped."
            : error?.message || "This statement could not be read.";
      }
      importBatch.push(draft);
    }
    importDraft =
      importBatch.slice(firstNew).find((item) => item.table) ||
      importBatch[firstNew];
    renderImportPreview();
  }

  function mappingField(field, label) {
    const table = importDraft.table;
    const options = table.header.map(
      (name, index) =>
        '<option value="' +
        index +
        '"' +
        (importDraft.columns[field] === index ? " selected" : "") +
        ">" +
        escape(name || "Column " + (index + 1)) +
        "</option>",
    );
    return (
      '<label class="form-field">' +
      label +
      '<select class="select-field" data-column="' +
      field +
      '"><option value="-1">Select a column</option>' +
      options.join("") +
      "</select></label>"
    );
  }

  function importReady(item) {
    if (
      !item.table ||
      ((item.pdf?.needsMonth || item.order === "statement") && !item.month)
    )
      return false;
    return (
      item.columns.date >= 0 &&
      ["amount", "debit", "credit"].some((field) => item.columns[field] >= 0)
    );
  }

  function renderImportPreview() {
    $("#import-title").textContent = "Review statements";
    $("#import-description").textContent =
      plural(importBatch.length, "file") + " in this batch";
    const fileList = importBatch
      .map(
        (item) =>
          '<option value="' +
          item.importId +
          '"' +
          (item === importDraft ? " selected" : "") +
          ">" +
          escape(item.name) +
          (item.error ? " · unavailable" : "") +
          "</option>",
      )
      .join("");
    const statementPicker =
      '<label class="form-field">Statement<select class="select-field" id="review-file">' +
      fileList +
      "</select></label>";
    let fields = "";
    if (!importDraft.error) {
      const { pdf } = importDraft;
      fields +=
        '<div class="form-pair"><label class="form-field">Statement type<select class="select-field" id="review-source">' +
        sourceOptions(importDraft.source) +
        '</select></label><label class="form-field">Account label' +
        '<input id="import-account" list="wallet-options" class="field-input" type="text" maxlength="50" placeholder="' +
        escape(
          statementAccount(importDraft) ||
            (selectedSource(importDraft) === "spendee"
              ? "Use wallets in the file"
              : "Enter account name"),
        ) +
        '" value="' +
        escape(importDraft.account) +
        '"></label></div>';
      fields += `<datalist id="wallet-options">${[...new Set([...(state.accounts || []).map((a) => a.name), ...(state.checklist?.items || []).filter((i) => i.enabled).map((i) => i.account), ...state.entries.map((e) => e.account)])].map((a) => '<option value="' + escape(a) + '"></option>').join("")}</datalist>`;
      fields += `<div class="form-pair">
      <label class="form-field">Default currency<select id="statement-currency" class="select-field"><option>MYR</option><option ${importDraft.currency === "SGD" ? "selected" : ""}>SGD</option></select></label>
      <label class="form-field">SGD → MYR override<input class="field-input" type="number" min="0.000001" max="19.999999" step="any" id="fx-rate" value="${escape(importDraft.rate)}" placeholder="Daily ECB rates"></label></div>
      <details><summary class="form-hint">How conversion works</summary><p class="form-hint">Explicit currencies and converted statement amounts take priority. SGD uses a unique confirmed CIMB rate for that day, then the latest ECB rate on or before each date (up to 7 days earlier). A manual rate applies to the whole file.</p></details>
      <details class="statement-check"><summary>Check statement totals · <span id="check-status"></span></summary>
      <p class="form-hint">Check the printed totals in the original currency. Confirm any PDF values below. Use positive balances for amounts owed on a credit card. Leave missing values blank.</p>
      <div class="check-inputs">${Object.entries(labels)
        .map(([key, label]) => {
          const value = importDraft.expected[key],
            count = key === "count";
          return `<label class="form-field">${label}${value != null && pdf?.totals?.[key] === value ? " · PDF" : ""}<input class="field-input" type="number" ${["opening", "closing"].includes(key) ? "" : 'min="0"'} step="${count ? 1 : 0.01}" id="expected-${key}" data-total="${key}" placeholder="Optional" value="${value == null ? "" : count ? value : (value / 100).toFixed(2)}"></label>`;
        })
        .join("")}</div></details>`;
      if (pdf?.shortYears) {
        fields +=
          '<label class="form-field">Short dates<select class="select-field" id="import-date-order"><option value="dmy">Day first (DD/MM/YY)</option><option value="ymd">Year first (YY/MM/DD)</option><option value="statement">Use statement month to infer the year</option></select></label>';
      }
      {
        fields +=
          '<label class="form-field">Statement month for checklist<input class="field-input" id="statement-month" type="month" min="1900-01" max="2200-12" value="' +
          escape(importDraft.month) +
          '"><span class="form-hint">Use the billing month for cards. Leave blank to group by transaction date. Required when PDF dates need an inferred year.</span></label>';
      }
      if (!pdf) {
        fields +=
          '<details id="column-settings"' +
          (importReady(importDraft) ? "" : " open") +
          '><summary class="form-field form-summary">Match columns and dates</summary>' +
          '<div class="form-grid mapping-grid"><div class="form-pair">' +
          mappingField("date", "Date") +
          mappingField("merchant", "Description") +
          '</div><div class="form-pair">' +
          mappingField("amount", "Amount") +
          mappingField("type", "Transaction type") +
          '</div><div class="form-pair">' +
          mappingField("debit", "Debit") +
          mappingField("credit", "Credit") +
          '</div><div class="form-pair">' +
          mappingField("currency", "Currency") +
          mappingField("account", "Account") +
          "</div>" +
          '<label class="form-field">Date format<select class="select-field" id="import-date-order"><option value="dmy">DD/MM/YYYY</option>' +
          '<option value="mdy">MM/DD/YYYY</option><option value="ymd">YY/MM/DD</option></select></label></div></details>';
      }
      fields +=
        '<label class="form-field" id="sign-field">Amounts without a debit or credit label<select class="select-field" id="import-sign">' +
        '<option value="negative">Negative amounts are expenses</option><option value="positive">Positive amounts are expenses</option>' +
        "</select></label>";
    }
    $("#import-body").innerHTML =
      '<div class="form-grid"><div id="import-batch-summary" class="import-batch-summary" aria-live="polite"></div>' +
      statementPicker +
      '<div id="file-identity" class="form-hint"></div>' +
      (importDraft.preview
        ? '<details id="pdf-peek"><summary>Preview PDF · Page 1</summary><p class="form-hint">Available only during review. The PDF is not saved to your ledger.</p><canvas aria-label="First page"></canvas></details>'
        : "") +
      fields +
      '<div id="import-preview-result" class="form-grid" aria-live="polite"></div>' +
      '<div id="import-error" class="error-text" role="status" hidden></div></div>';
    $("#import-footer").innerHTML =
      statementInput +
      '<button type="button" class="button button-text" data-action="choose-file">Add files</button>' +
      '<button type="button" class="button button-outline" data-action="remove-file">' +
      (importDraft.telegramId ? "Skip for now" : "Remove file") +
      "</button>" +
      '<button type="button" class="button button-primary" data-action="confirm-import" id="confirm-import">Import</button>';
    const peek = $("#pdf-peek");
    if (peek) {
      const blob = importDraft.preview;
      peek.ontoggle = async () => {
        const canvas = peek.querySelector("canvas");
        if (!peek.open) {
          canvas.width = canvas.height = 0;
          return;
        }
        try {
          const image = await createImageBitmap(blob);
          if (peek.isConnected && peek.open) {
            canvas.width = image.width;
            canvas.height = image.height;
            canvas.getContext("2d").drawImage(image, 0, 0);
          }
          image.close();
        } catch {
          peek.textContent =
            "Page preview unavailable. Review the transaction rows below.";
        }
      };
    }
    if ($("#import-date-order"))
      $("#import-date-order").value = importDraft.order;
    if ($("#import-sign")) $("#import-sign").value = defaultSign(importDraft);
    showImportResult();
  }

  function defaultSign(item) {
    return (
      item.sign || (selectedSource(item) === "card" ? "positive" : "negative")
    );
  }

  function calculateBatch() {
    const seen = [...state.entries];
    const imports = [];
    const entries = [];
    for (const item of importBatch) {
      if (!importReady(item)) continue;
      const source = sourceName(item);
      const options = {
        review: true,
        cimb,
        edits: item.edits,
        rates,
        rate: item.rate,
        currency: item.currency,
        columns: item.columns,
        order: item.order,
        sign: defaultSign(item),
        account:
          item.account ||
          (item.columns.account < 0 ? statementAccount(item) : ""),
        fallbackAccount:
          statementAccount(item) ||
          (source === "Bank account" ? "Bank statement" : source),
        source,
      };
      const report = Ledger.importEntries(
        item.table,
        options,
        seen,
        state.rules,
      );
      report.issues.invalid += item.pdf?.unreadable || 0;
      for (const year of report.missingYears)
        if (!item.rate) void loadRates(year);
      const current = { ...report, item, start: entries.length, count: 0 };
      imports.push(current);
      for (const entry of report.entries) {
        if (entry.excluded) continue;
        entry.importId = item.importId;
        current.count++;
        entries.push(entry);
        seen.push(entry);
      }
    }
    const matched = Ledger.matchWalletFunding(entries, state.entries);
    for (const report of imports) {
      const { item, start, count } = report;
      const active = matched.slice(start, start + count);
      const indexed = new Map(active.map((e) => [e.rowIndex, e]));
      report.rows = report.entries.map((e) => indexed.get(e.rowIndex) || e);
      for (const entry of report.rows) {
        entry.predictedCategory = entry.category;
        entry.confidence = confidence(entry, state.rules);
        const edit = item.edits.get(entry.rowIndex);
        if (edit?.category) {
          entry.category = edit.category;
          entry.type =
            edit.category === "Income"
              ? "income"
              : edit.category === "Transfers"
                ? "transfer"
                : "expense";
          entry.categoryReviewed = true;
          if (entry.type !== "transfer") entry.direction = entry.type;
        }
      }
      report.parsedCount = report.entries.length + report.issues.duplicates;
      report.difference =
        item.expected.debits == null ||
        report.currencies.length !== 1 ||
        (item.expected.currency &&
          item.expected.currency !== report.currencies[0])
          ? null
          : item.expected.debits - report.debits;
      report.check = reconcile(
        {
          ...report,
          source: sourceName(item),
          statementMonth: item.month,
          expected: item.expected,
        },
        active,
      );
    }
    const blocked = imports.some(
      (r) =>
        r.item.invalidTotal ||
        r.issues.missingRates ||
        (r.item.rate && !(+r.item.rate > 0 && +r.item.rate < 20)),
    );
    const mismatch = imports.some(
      (r) =>
        r.check.status === "Mismatch" ||
        r.check.dates ||
        (Object.values(r.item.expected).some((v) => v != null) &&
          r.check.status === "Needs review"),
    );
    const years = [
      ...new Set(matched.map((entry) => entry.date.slice(0, 4))),
    ].sort();
    const now = Number(Ledger.localToday().slice(0, 4));
    const unusual = years.filter((year) => +year < now - 10 || +year > now);
    return { entries: matched, imports, years, unusual, blocked, mismatch };
  }

  function showImportResult() {
    if (!importDraft) return;
    const sign = $("#sign-field");
    if (sign) {
      const { columns, pdf } = importDraft;
      sign.hidden =
        columns.amount < 0 ||
        (columns.debit >= 0 && columns.credit >= 0) ||
        (pdf &&
          pdf.rows.every(
            (row) => row.type || /\b(?:CR|DR)$/i.test(row.amount),
          ));
    }
    const result = $("#import-preview-result");
    const confirm = $("#confirm-import");
    const batch = calculateBatch();
    const current = batch.imports.find((record) => record.item === importDraft);
    if ($("#check-status"))
      $("#check-status").textContent = current?.check.status || "Unverified";
    const total = batch.entries.length;
    for (const [index, item] of importBatch.entries()) {
      const rec = batch.imports.find((r) => r.item === item);
      const { title, span } = statementLabel(
        item.month,
        rec?.rows || [],
        statementAccount(item) || sourceName(item),
      );
      if (item === importDraft)
        $("#file-identity").textContent = [
          title,
          item.monthFromName &&
            "From filename · Check the statement month below",
          item.name,
          item.month && span && "Activity " + span,
        ]
          .filter(Boolean)
          .join(" · ");
      $("#review-file").options[index].textContent =
        item.fileNumber +
        " · " +
        title +
        " · " +
        item.name +
        (item.error
          ? " · unavailable"
          : !rec
            ? " · setup needed"
            : rec.issues.missingRates
              ? " · check FX"
              : ["Mismatch", "Needs review"].includes(rec.check.status)
                ? " · " + rec.check.status
                : " · " + rec.count + " new");
    }
    const skipped = importBatch.length - batch.imports.length;
    const uncategorized = batch.entries.filter(
      (entry) => entry.type === "expense" && entry.category === "Other",
    ).length;
    const income = batch.entries.reduce(
      (sum, e) => sum + (e.type === "income" ? e.cents : 0),
      0,
    );
    const transfers = batch.entries.filter(
      (entry) => entry.type === "transfer",
    ).length;
    $("#import-batch-summary").innerHTML =
      "<strong>" +
      plural(total, "transaction") +
      " ready</strong><span>" +
      [
        batch.years.length ? "Years " + batch.years.join(", ") : "",
        batch.entries.some((e) => e.type === "expense")
          ? money(
              batch.entries.reduce(
                (n, e) => (e.type === "expense" ? n + e.cents : n),
                0,
              ),
            ) + " expenses"
          : "",
        income ? money(income) + " income" : "",
        transfers ? plural(transfers, "transfer") : "",
        uncategorized ? plural(uncategorized, "uncategorised purchase") : "",
        skipped ? plural(skipped, "file") + " skipped until ready" : "",
      ]
        .filter(Boolean)
        .join(" · ") +
      "</span>";
    if (batch.unusual.length) {
      $("#import-batch-summary").insertAdjacentHTML(
        "beforeend",
        '<label class="check-field"><input type="checkbox" id="check-years">I checked the unusual years (' +
          batch.unusual.join(", ") +
          ") against my statements.</label>",
      );
    }
    if (batch.blocked)
      $("#import-batch-summary").insertAdjacentHTML(
        "beforeend",
        '<p class="error-text">' +
          (batch.imports.some((r) => r.item.invalidTotal)
            ? "Check statement totals. Use whole counts and up to two decimal places."
            : loading.size
              ? "Loading historical rates…"
              : "SGD conversion incomplete. Check the dates or enter a valid bank rate for each affected file.") +
          "</p>",
      );
    if (batch.mismatch)
      $("#import-batch-summary").insertAdjacentHTML(
        "beforeend",
        '<label class="check-field"><input type="checkbox" id="check-total">I checked the flagged statements, dates and differences.</label>',
      );
    confirm.dataset.ready = total && !batch.blocked ? "yes" : "no";
    confirm.disabled =
      !total || batch.blocked || batch.mismatch || !!batch.unusual.length;
    confirm.textContent = total
      ? "Import " + plural(total, "transaction")
      : "Import";
    if (!current) {
      const missing =
        importDraft.error ||
        ((importDraft.pdf?.needsMonth || importDraft.order === "statement") &&
        !importDraft.month
          ? "Choose the statement month to infer transaction years."
          : "Select the date column and an amount, debit or credit column.");
      result.innerHTML = '<p class="error-text">' + escape(missing) + "</p>";
      return;
    }
    const entries = batch.entries.slice(
      current.start,
      current.start + current.count,
    );
    const issues = current.issues;
    const warnings = [];
    if (issues.excluded)
      warnings.push(plural(issues.excluded, "row") + " excluded");
    if (issues.missingRates)
      warnings.push(
        plural(issues.missingRates, "SGD row") + " awaiting conversion",
      );
    if (issues.duplicates)
      warnings.push(plural(issues.duplicates, "duplicate") + " skipped");
    if (issues.foreign)
      warnings.push(plural(issues.foreign, "non-MYR row") + " skipped");
    if (issues.invalid)
      warnings.push(
        plural(issues.invalid, "unreadable or zero-value row") + " skipped",
      );
    const received = entries.reduce(
      (sum, e) => sum + (e.type === "income" ? e.cents : 0),
      0,
    );
    const expenses = entries
      .filter((entry) => entry.type === "expense")
      .reduce((sum, entry) => sum + entry.cents, 0);
    result.innerHTML =
      '<p class="preview-summary"><strong>' +
      plural(entries.length, "new transaction") +
      "</strong>" +
      (entries.length ? " · " + money(expenses) + " in expenses" : "") +
      (received ? " · " + money(received) + " in income" : "") +
      (warnings.length ? "<br>" + warnings.join(" · ") : "") +
      "</p>" +
      reviewRows(current);
  }

  function categoryOptions(category) {
    return [...new Set([...Ledger.categories, ...(category ? [category] : [])])]
      .map(
        (c) =>
          `<option ${category === c ? "selected" : ""}>${escape(c)}</option>`,
      )
      .join("");
  }
  function reviewRows(report) {
    const { rows, item, skipped, difference, currencies, issues } = report;
    const pages = Math.ceil(rows.length / 20);
    item.page = Math.max(0, Math.min(item.page, pages - 1));
    const currency = currencies.length === 1 ? escape(currencies[0]) : "";
    const check = `<div class="statement-check"><strong>${report.check.status} · Statement / parsed ${currency}</strong><small>Before exclusions and duplicate removal. Verification requires both totals and a transaction count.</small>
    ${report.check.comparisons
      .filter(
        (c) => c.key !== "closing" || c.reference != null || c.value != null,
      )
      .map((c) => "<small>" + escape(comparisonText(c, currency)) + "</small>")
      .join("")}
    <small>${escape(report.check.warnings.join(" · "))}</small></div>`;
    const skippedRows = skipped.length
      ? `<details><summary>Skipped rows (${skipped.length})</summary>${skipped.map(([n, reason]) => `<p class="form-hint">Row ${n + 1} · ${reason} · ${escape(item.table.rows[n][item.columns.date])}</p>`).join("")}</details>`
      : "";
    const controls = rows.length
      ? `<div class="review-tools"><label class="check-field"><input type="checkbox" id="select-review" ${rows.every((r) => item.selected.has(r.rowIndex)) ? "checked" : ""}>All pages</label>
    <select class="select-field" id="bulk-category" aria-label="Bulk category"><option value="">Category</option>${categoryOptions()}</select>
    <input class="field-input" id="bulk-year" aria-label="Bulk year" type="number" placeholder="Year" min="1900" max="2200">
    <button class="button button-outline" data-action="bulk-edit">Apply (${item.selected.size})</button></div>`
      : "";
    return (
      check +
      skippedRows +
      (item.edits.size
        ? '<button class="button button-text" data-action="reset-edits">Reset row edits for this file</button>'
        : "") +
      controls +
      rows
        .slice(item.page * 20, item.page * 20 + 20)
        .map((e) => {
          const i = e.rowIndex;
          return `<article class="review-entry">
      <label class="check-field"><input type="checkbox" data-pick="${i}" ${item.selected.has(i) ? "checked" : ""}><b>${escape(e.merchant)}</b> <strong>${e.type === "income" ? "+" : e.type === "expense" ? "−" : ""}${money(e.cents)}</strong></label>
      <small>${e.categoryReviewed ? "Category reviewed" : e.confidence + " category confidence"}${dateWarning(e.date, item.month) ? " · " + dateWarning(e.date, item.month) : ""}</small>
      ${e.sgd ? `<small>SGD ${(e.sgd / 100).toFixed(2)} × ${Number(e.rate.toFixed(6))} · ${e.rateSource} ${e.rateDate}</small>` : ""}
      <div class="form-pair"><input type="date" class="field-input" data-date="${i}" aria-label="Transaction date" value="${e.date}">
      <select class="select-field" aria-label="Category" data-cat="${i}">${categoryOptions(e.category)}</select></div>
      <label class="check-field"><input type="checkbox" data-exclude="${i}" ${e.excluded ? "checked" : ""}>Exclude from import</label></article>`;
        })
        .join("") +
      (pages > 1
        ? `<div class="review-pages"><button class="button button-outline" data-action="prev" ${item.page ? "" : "disabled"}>Previous</button>${item.page + 1} / ${pages}<button class="button button-outline" data-action="next" ${item.page + 1 === pages ? "disabled" : ""}>Next</button></div>`
        : "")
    );
  }

  async function commitImport() {
    if (writing) return;
    const button = $("#confirm-import");
    const dialog = $("#import-dialog");
    writing = true;
    if (button) button.disabled = true;
    $("#import-body").inert = true;
    try {
      if (!dialog.open) return;
      const { entries, imports, unusual, blocked, mismatch } = calculateBatch();
      if (blocked || (mismatch && !$("#check-total")?.checked)) return;
      if (unusual.length && !$("#check-years")?.checked) return;
      if (!entries.length) {
        showImportResult();
        return;
      }
      const batchId = makeId();
      await saveState({
        ...state,
        started: true,
        entries: [
          ...state.entries,
          ...entries.map(({ rowIndex, ...entry }) => ({
            ...entry,
            id: makeId(),
          })),
        ],
        history: [
          ...imports
            .filter((record) => record.count)
            .map((record) => ({
              name: record.item.name,
              batchId,
              statementMonth: record.item.month || undefined,
              monthCleared: record.item.monthCleared || undefined,
              importId: record.item.importId,
              digest: record.item.digest,
              partial: !!(
                record.issues.excluded ||
                record.issues.invalid ||
                record.issues.foreign ||
                record.issues.duplicates
              ),
              issues: record.issues,
              difference: record.difference,
              expected: record.item.expected,
              parsedCount: record.parsedCount,
              debits: record.debits,
              credits: record.credits,
              currencies: record.currencies,
              source: sourceName(record.item),
              date: Ledger.localToday(),
              count: record.count,
              telegramId: record.item.telegramId,
            })),
          ...state.history,
        ],
      });
      const month = entries
        .map((entry) => entry.date.slice(0, 7))
        .sort()
        .at(-1);
      dialog.close();
      onComplete(month, plural(entries.length, "transaction") + " imported.");
    } catch (error) {
      if (dialog.open) updateImportError(error.message);
    } finally {
      $("#import-body").inert = false;
      writing = false;
      if (dialog.open && $("#import-preview-result")) showImportResult();
    }
  }

  function makeId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const words = crypto.getRandomValues(new Uint32Array(4));
    return Array.from(words, (num) => num.toString(36)).join("-");
  }

  root.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) return;
    const close = event.target.closest("[data-close]");
    if (close) return writing ? undefined : root.close();
    const button = event.target.closest("[data-action]");
    switch (button?.dataset.action) {
      case "reset-edits":
        if (
          window.confirm(
            "Reset date, category and exclusion edits in this file?",
          )
        ) {
          importDraft.edits.clear();
          importDraft.selected.clear();
          showImportResult();
        }
        break;
      case "prev":
      case "next":
        importDraft.page += button.dataset.action === "prev" ? -1 : 1;
        showImportResult();
        $(".review-tools").scrollIntoView({ block: "start" });
        break;
      case "bulk-edit": {
        const category = $("#bulk-category").value,
          year = $("#bulk-year").value;
        const rows = calculateBatch()
          .imports.find((x) => x.item === importDraft)
          .rows.filter((e) => importDraft.selected.has(e.rowIndex));
        if (!rows.length || (!category && !year))
          return updateImportError("Select rows and a category or year.");
        if (
          year &&
          rows.some(
            (e) =>
              !/^\d{4}$/.test(year) || !Ledger.readDate(year + e.date.slice(4)),
          )
        )
          return updateImportError("Invalid year for selected dates.");
        for (const e of rows)
          importDraft.edits.set(e.rowIndex, {
            ...importDraft.edits.get(e.rowIndex),
            ...(category ? { category } : {}),
            ...(year ? { date: year + e.date.slice(4) } : {}),
          });
        importDraft.selected.clear();
        updateImportError("");
        showImportResult();
        break;
      }
      case "choose-file":
        if (!writing) $("#import-file").click();
        break;
      case "remove-file": {
        if (writing) break;
        const picker = $("#review-file");
        const index = importBatch.findIndex(
          (item) => item.importId === picker.value,
        );
        if (index < 0) {
          updateImportError("Select the file to remove.");
          break;
        }
        const [removed] = importBatch.splice(index, 1);
        importDraft = importBatch[index] ?? importBatch.at(-1);
        if (importDraft) renderImportPreview();
        else renderImportStart();
        const status = document.createElement("p");
        status.className = "preview-summary";
        status.setAttribute("role", "status");
        status.textContent =
          (removed.telegramId ? "Skipped file " : "Removed file ") +
          removed.fileNumber +
          " · " +
          [removed.month, removed.name].filter(Boolean).join(" · ") +
          ". " +
          (removed.telegramId
            ? "Still in Telegram Inbox. Choose Remove there to clear it. "
            : "") +
          (importBatch.length
            ? plural(importBatch.length, "file") + " left."
            : "No files left.");
        $("#import-body").prepend(status);
        (importDraft ? $("#review-file") : $("#import-source")).focus({
          preventScroll: true,
        });
        status.scrollIntoView({ block: "nearest" });
        break;
      }
      case "confirm-import":
        commitImport();
        break;
    }
  });

  root.addEventListener("change", (event) => {
    const target = event.target;
    if (["check-years", "check-total"].includes(target.id)) {
      const btn = $("#confirm-import");
      btn.disabled =
        btn.dataset.ready !== "yes" ||
        !!$("#import-batch-summary input:not(:checked)");
    }
    const draft = importDraft;
    if (target.id === "select-review") {
      const rows = calculateBatch().imports.find((x) => x.item === draft).rows;
      draft.selected = new Set(
        target.checked ? rows.map((e) => e.rowIndex) : [],
      );
      showImportResult();
    }
    if (target.dataset.pick !== undefined) {
      const i = +target.dataset.pick;
      if (target.checked) draft.selected.add(i);
      else draft.selected.delete(i);
      $('[data-action="bulk-edit"]').textContent =
        "Apply (" + draft.selected.size + ")";
      $("#select-review").checked = false;
    }
    for (const [key, field] of [
      ["cat", "category"],
      ["date", "date"],
      ["exclude", "exclude"],
    ]) {
      if (target.dataset[key] === undefined) continue;
      const i = +target.dataset[key];
      draft.edits.set(i, {
        ...draft.edits.get(i),
        [field]: key === "exclude" ? target.checked : target.value,
      });
      showImportResult();
    }
    if (target.id === "statement-currency") {
      draft.currency = target.value;
      showImportResult();
    }
    if (target.id === "fx-rate") {
      draft.rate = target.value;
      showImportResult();
    }
    if (target.dataset.total) {
      const key = target.dataset.total;
      const value = Math.round(
        target.valueAsNumber * (key === "count" ? 1 : 100),
      );
      if (!target.value) delete draft.expected[key];
      else if (Number.isSafeInteger(value)) draft.expected[key] = value;
      draft.invalidTotal = Array.from(
        root.querySelectorAll("[data-total]"),
      ).some(
        (input) =>
          !input.validity.valid ||
          (input.value &&
            !Number.isSafeInteger(Math.round(input.valueAsNumber * 100))),
      );
      if (!Object.keys(labels).some((k) => draft.expected[k] != null))
        delete draft.expected.currency;
      target.parentElement.firstChild.textContent = labels[key];

      showImportResult();
    }
    if (target.id === "import-file") selectFiles(target.files);
    if (target.id === "review-file") {
      const selected = importBatch.find(
        (item) => item.importId === target.value,
      );
      if (!selected) return;
      importDraft = selected;
      renderImportPreview();
      $("#review-file").focus();
    }
    if (target.id === "review-source") {
      importDraft.source = target.value;
      $("#import-sign").value = defaultSign(importDraft);
      showImportResult();
    }
    if (target.id === "import-date-order") importDraft.order = target.value;
    if (target.id === "statement-month" || target.id === "import-date-order") {
      if (target.id === "statement-month") {
        importDraft.month = target.value;
        importDraft.monthFromName = false;
        importDraft.monthCleared = !target.value;
      }
      if (importDraft.pdf)
        importDraft.table = Statements.pdfTable(
          importDraft.pdf,
          importDraft.month,
          importDraft.order,
        );
      showImportResult();
    }
    if (target.id === "import-sign") {
      importDraft.sign = target.value;
      showImportResult();
    }
    if (target.dataset.column) {
      importDraft.columns[target.dataset.column] = +target.value;
      showImportResult();
    }
  });

  root.addEventListener("input", (event) => {
    if (event.target.id === "import-account") {
      importDraft.account = event.target.value.trim();
      const wallet = state.accounts?.find(
        (a) => a.name === importDraft.account,
      );
      if (wallet) {
        importDraft.currency = wallet.currency;
        $("#statement-currency").value = wallet.currency;
      }
      showImportResult();
    }
  });

  for (const name of ["dragover", "dragleave", "drop"]) {
    $("#import-dialog").addEventListener(name, (event) => {
      const zone = event.target.closest("#drop-zone");
      if (!zone) return;
      event.preventDefault();
      zone.classList.toggle("dragover", name === "dragover");
      if (name === "drop") selectFiles(event.dataTransfer.files);
    });
  }
  $("#import-dialog").addEventListener("close", () => {
    readingFile++;
    cancelUnlock?.();
  });

  root.oncancel = (event) => {
    if (writing) event.preventDefault();
  };
  startImport();
  if (files.length) selectFiles(files);
  return () => {
    readingFile++;
    cancelUnlock?.();
    root.close();
  };
}
