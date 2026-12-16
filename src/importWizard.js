import Ledger from "./ledger";
import Statements from "./statements";
import {
  icons,
  categoryKey,
  categoryArtwork,
  plural,
  money,
  formatDate,
} from "./shared";
const icon = (name) =>
  '<i class="icon" aria-hidden="true">&#' + icons[name] + ";</i>";
function categoryArt(category) {
  const key = categoryKey(category);
  const index = categoryArtwork.indexOf(key);
  const x = ((index % 4) * 100) / 3;
  const y = (Math.floor(index / 4) * 100) / 3;
  return (
    '<span aria-hidden="true" class="category-art" style="--tile-x:' +
    x +
    "%;--tile-y:" +
    y +
    "%;--art-hue:var(--hue-" +
    key +
    ')"></span>'
  );
}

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
  let importDraft;
  let importBatch = [];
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
      const draft = {
        name,
        source,
        account: "",
        order: "dmy",
        sign: "",
        month: "",
        size: file.size,
        telegramId: file.telegramId,
      };
      try {
        const result = await Statements.read(file, (incorrect) => {
          if (token !== readingFile) return Promise.resolve(null);
          return askStatementPassword(name, incorrect);
        });
        if (token !== readingFile || !$("#import-dialog").open) return;
        Object.assign(draft, result);
        draft.detectedAccount = result.account;
        draft.account = "";
        draft.month = draft.pdf?.statementMonth || "";
        if (draft.pdf)
          draft.table = Statements.pdfTable(draft.pdf, draft.month);
        draft.columns = { ...draft.table.columns };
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
        (item, index) =>
          '<option value="' +
          index +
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
        '<input id="import-account" class="field-input" type="text" maxlength="50" placeholder="' +
        escape(
          statementAccount(importDraft) ||
            (selectedSource(importDraft) === "spendee"
              ? "Use wallets in the file"
              : "Enter account name"),
        ) +
        '" value="' +
        escape(importDraft.account) +
        '"></label></div>';
      if (pdf?.shortYears) {
        fields +=
          '<label class="form-field">Short dates<select class="select-field" id="import-date-order"><option value="dmy">Day first (DD/MM/YY)</option><option value="ymd">Year first (YY/MM/DD)</option><option value="statement">Use statement month to infer the year</option></select></label>';
      }
      if (pdf?.needsMonth || pdf?.shortYears) {
        fields +=
          '<label class="form-field">Statement month<input class="field-input" id="statement-month" type="month" value="' +
          escape(importDraft.month) +
          '"><span class="form-hint">Used for dates without a year and when you choose to infer the year.</span></label>';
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
      fields +
      '<div id="import-preview-result" class="form-grid" aria-live="polite"></div>' +
      '<div id="import-error" class="error-text" role="status" hidden></div></div>';
    $("#import-footer").innerHTML =
      statementInput +
      '<button type="button" class="button button-text" data-action="choose-file">Add files</button>' +
      '<button type="button" class="button button-outline" data-action="remove-file">Remove file</button>' +
      '<button type="button" class="button button-primary" data-action="confirm-import" id="confirm-import">Import</button>';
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
        columns: item.columns,
        order: item.order,
        sign: defaultSign(item),
        account:
          item.account ||
          (item.table.columns.account < 0 ? statementAccount(item) : ""),
        fallbackAccount:
          statementAccount(item) ||
          (source === "Bank account" ? "Bank statement" : source),
        source,
      };
      const { entries: extracted, issues } = Ledger.importEntries(
        item.table,
        options,
        seen,
        state.rules,
      );
      issues.invalid += item.pdf?.unreadable || 0;
      imports.push({
        item,
        issues,
        start: entries.length,
        count: extracted.length,
      });
      for (const entry of extracted) {
        entries.push(entry);
        seen.push(entry);
      }
    }
    const matched = Ledger.matchWalletFunding(entries, state.entries);
    const years = [
      ...new Set(matched.map((entry) => entry.date.slice(0, 4))),
    ].sort();
    const now = Number(Ledger.localToday().slice(0, 4));
    const unusual = years.filter((year) => +year < now - 10 || +year > now);
    return { entries: matched, imports, years, unusual };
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
    const total = batch.entries.length;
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
    confirm.disabled = !total || !!batch.unusual.length;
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
      (entries.length
        ? '<div class="preview-table"><table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Amount</th></tr></thead><tbody>' +
          entries
            .slice(0, 6)
            .map(
              (entry) =>
                "<tr><td>" +
                formatDate(entry.date) +
                " " +
                entry.date.slice(0, 4) +
                "</td><td>" +
                escape(entry.merchant) +
                '</td><td><span class="preview-category">' +
                categoryArt(entry.category) +
                escape(
                  entry.type === "income"
                    ? Ledger.incomeSource(entry)
                    : entry.category,
                ) +
                "</span></td><td>" +
                (entry.type === "income"
                  ? "+"
                  : entry.type === "expense"
                    ? "−"
                    : "") +
                money(entry.cents) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : "") +
      (entries.length > 6
        ? '<p class="form-hint">Showing the first six transactions in this file.</p>'
        : "");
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
      const { entries, imports, unusual } = calculateBatch();
      if (unusual.length && !$("#check-years")?.checked) return;
      if (!entries.length) {
        showImportResult();
        return;
      }
      await saveState({
        ...state,
        started: true,
        entries: [
          ...state.entries,
          ...entries.map((entry) => ({ ...entry, id: makeId() })),
        ],
        history: [
          ...imports
            .filter((record) => record.count)
            .map((record) => ({
              name: record.item.name,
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
      case "choose-file":
        if (!writing) $("#import-file").click();
        break;
      case "remove-file":
        if (writing) break;
        importBatch = importBatch.filter((item) => item !== importDraft);
        importDraft = importBatch[0];
        if (importDraft) renderImportPreview();
        else renderImportStart();
        break;
      case "confirm-import":
        commitImport();
        break;
    }
  });

  root.addEventListener("change", (event) => {
    const target = event.target;
    if (target.id === "check-years")
      $("#confirm-import").disabled = !target.checked;
    if (target.id === "import-file") selectFiles(target.files);
    if (target.id === "review-file") {
      importDraft = importBatch[Number(target.value)];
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
      if (target.id === "statement-month") importDraft.month = target.value;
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
