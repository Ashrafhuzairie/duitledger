"use strict";

const $ = selector => document.querySelector(selector);
const icons = {
  overview: 0xe464, list: 0xe2f2, upload: 0xe4c0, bank: 0xe0b4, banknote: 0xe588,
  receipt: 0xe3ec, chart: 0xe150, file: 0xeb1c,
  search: 0xe30c, info: 0xe2ce, check: 0xe182
};
const icon = name => '<i class="icon" aria-hidden="true">&#' + icons[name] + ';</i>';
// The category artwork is a four-column sprite ordered left to right.
const categoryArtwork = [
  "lunch", "dinner", "snacks", "dining",
  "groceries", "transport", "shopping", "bills",
  "entertainment", "health", "other", "income",
  "transfers", "travel", "home", "gifts"
];
const categoryAliases = new Map([
  ["breakfast", "lunch"], ["coffee", "snacks"], ["food and drinks", "dining"], ["food drinks", "dining"],
  ["restaurants", "dining"], ["supermarket", "groceries"], ["public transport", "transport"],
  ["utilities", "bills"], ["subscriptions", "bills"], ["healthcare", "health"], ["health care", "health"], ["salary", "income"],
  ["transfer", "transfers"], ["holidays", "travel"], ["vacation", "travel"], ["housing", "home"],
  ["rent", "home"], ["gifts and donations", "gifts"], ["gifts donations", "gifts"], ["donations", "gifts"]
]);

function categoryArt(category) {
  const normalized = Ledger.normalize(category);
  const match = categoryArtwork.indexOf(categoryAliases.get(normalized) || normalized);
  const index = match < 0 ? categoryArtwork.indexOf("other") : match;
  const x = (index % 4) * 100 / 3;
  const y = Math.floor(index / 4) * 100 / 3;
  return '<span aria-hidden="true" class="category-art" style="--tile-x:' + x + '%;--tile-y:' + y + '%"></span>';
}

const escape = value => String(value ?? "").replace(/[&<>"']/g, char => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
));
const moneyNumber = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = cents => "RM " + moneyNumber.format(cents / 100);
const niceDate = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", timeZone: "UTC" });
const longMonth = new Intl.DateTimeFormat("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("en-MY", { month: "long", timeZone: "UTC" });
const months = (month, names = longMonth) => names.format(new Date(month + "-01T00:00:00Z"));
const formatDate = date => niceDate.format(new Date(date + "T00:00:00Z"));
const plural = (count, singular, other = singular + "s") => count + " " + (count === 1 ? singular : other);

const storageKey = "duitledger.ledger.v1";
const today = Ledger.localToday();
const thisMonth = today.slice(0, 7);
const pageDetails = {
  overview: ["Overview", "Monthly spending across your accounts"],
  transactions: ["Transactions", "Find purchases and update their categories"],
  imports: ["Imports", "Bring your statements into one ledger"]
};
const chartColors = ["#214fc6", "#3d6bda", "#6a8fea", "#8caaf1", "#b4cafa", "#d4e2fc"];
const originalSample = Ledger.sampleEntries(today);

let state = readStorage() || blankState();
let sample = originalSample.map(entry => ({ ...entry }));
let mode = state.started ? "real" : "sample";
let page = "";
let month = thisMonth;
let search = "";
let categoryFilter = "";
let pageCount = 1;
let chartObserver;
let importDraft;
let editing;
let toastTimer;
let readingFile = 0;

function blankState() {
  return { started: false, entries: [], history: [], rules: {} };
}

function readStorage() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return blankState();
    const data = JSON.parse(raw);
    if (!Array.isArray(data.entries) || !Array.isArray(data.history) || !data.rules) throw new Error("Invalid saved data");
    return data;
  } catch {
    const warning = $("#storage-warning");
    warning.hidden = false;
    warning.textContent = "DuitLedger couldn’t read this browser’s saved data. Imports and changes will require available browser storage.";
    return null;
  }
}

function saveState(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    state = next;
    $("#storage-warning").hidden = true;
    return true;
  } catch {
    return false;
  }
}

function currentEntries() {
  return mode === "sample" ? sample : state.entries;
}

function refreshState() {
  const latest = readStorage();
  if (latest) state = latest;
  return Boolean(latest);
}

function showToast(text) {
  window.clearTimeout(toastTimer);
  $("#toast").textContent = text;
  toastTimer = window.setTimeout(() => { $("#toast").textContent = ""; }, 3800);
}

function navigate() {
  const hash = location.hash.slice(1);
  const next = Object.hasOwn(pageDetails, hash) ? hash : "overview";
  if (next !== page) {
    if (page) window.scrollTo(0, 0);
    search = "";
    categoryFilter = "";
    pageCount = 1;
    page = next;
  }
  render();
}

function render() {
  chartObserver?.disconnect();
  const [title, description] = pageDetails[page];
  document.title = title + " · DuitLedger";
  $("#page-title").textContent = title;
  $("#page-description").textContent = description;
  for (const link of document.querySelectorAll("[data-page]")) {
    if (link.dataset.page === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("#demo-notice").hidden = mode !== "sample";
  $("#month-control").hidden = page === "imports";
  const entries = currentEntries();
  const options = [...new Set([thisMonth, ...entries.map(entry => entry.date.slice(0, 7))])].sort().reverse();
  if (!options.includes(month)) month = options[0];
  $("#month").innerHTML = options.map(value => '<option value="' + value + '">' + months(value) + '</option>').join("");
  $("#month").value = month;
  if (page === "imports") {
    $("#page-content").innerHTML = renderImports();
    return;
  }
  const monthly = entries.filter(entry => entry.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
  if (page === "transactions") {
    $("#page-content").innerHTML = transactionsPanel(monthly, true);
    $("#search").value = search;
    $("#category-filter").value = categoryFilter;
    return;
  }
  const stats = Ledger.monthStats(entries, month, today);
  $("#page-content").innerHTML = overview(stats) + transactionsPanel(monthly, false);
  if (stats.total) setUpChart(stats);
}

function metric(title, value, detail, symbol, primary = false, monetary = false) {
  const figure = monetary ? '<span class="currency">RM</span>' + moneyNumber.format(value / 100) : value;
  return '<article class="metric' + (primary ? ' metric-primary' : '') + '"><div class="metric-top">' + title +
    '<span class="metric-icon">' + icon(symbol) + '</span></div><div class="metric-value">' + figure +
    '</div><p class="metric-detail">' + detail + '</p></article>';
}

function overview(stats) {
  const previousMonth = Ledger.earlierMonth(month);
  const previous = currentEntries().filter(entry => entry.type === "expense" && entry.date.startsWith(previousMonth));
  const previousTotal = previous.reduce((sum, entry) => sum + entry.cents, 0);
  let detail = stats.total ? "Expenses in " + months(month, shortMonth) : "No purchases this month";
  if (previousTotal && stats.total && month < thisMonth) {
    const change = Math.round(Math.abs(stats.total - previousTotal) / previousTotal * 100);
    detail = change ? change + (stats.total > previousTotal ? "% more than " : "% less than ") + months(previousMonth, shortMonth)
      : "About the same as " + months(previousMonth, shortMonth);
  } else if (stats.total && mode === "sample" && month === thisMonth && previousTotal) {
    const comparable = previous.filter(entry => +entry.date.slice(8) <= stats.dayCount).reduce((sum, entry) => sum + entry.cents, 0);
    if (comparable) {
      const change = Math.round(Math.abs(stats.total - comparable) / comparable * 100);
      detail = change ? change + (stats.total > comparable ? "% more than " : "% less than ") + "this time last month"
        : "About the same as this time last month";
    }
  }
  const categories = stats.categories.slice(0, 5);
  if (stats.categories.length > 5) {
    categories.push(["Remaining", stats.categories.slice(5).reduce((sum, entry) => sum + entry[1], 0)]);
  }
  let angle = 0;
  const stops = categories.map(([, cents], index) => {
    const start = angle;
    angle += cents / stats.total * 360;
    return chartColors[index] + " " + start + "deg " + Math.min(360, angle) + "deg";
  });
  const categoryChart = stats.total
    ? '<div class="donut" style="--donut:conic-gradient(' + stops.join(",") + ')" aria-hidden="true"><div class="donut-center"><strong>' +
      stats.categories.length + '</strong><span>' + (stats.categories.length === 1 ? "Category" : "Categories") +
      '</span></div></div><ul class="categories">' + categories.map(([category, cents], index) =>
        '<li><span class="category-symbol" aria-hidden="true">' + categoryArt(category) +
        '<span class="category-dot" style="--category-color:' + chartColors[index] + '"></span></span><span title="' +
        escape(category) + '">' + escape(category) + '</span><strong>' + money(cents) + '</strong></li>'
      ).join("") + '</ul>'
    : '<p class="chart-empty">Categories will appear here after an import.</p>';
  const trend = stats.total
    ? '<canvas id="spending-chart" role="img" aria-label="Daily expenses for ' + months(month) + '"></canvas><div id="chart-tooltip" class="chart-tooltip" hidden></div>' +
        '<details class="visually-hidden"><summary>Read daily totals</summary><ul>' + stats.values.map((cents, index) =>
          '<li>' + (index + 1) + ' ' + months(month, shortMonth) + ': ' + money(cents) + '</li>').join("") + '</ul></details>'
    : '<p class="chart-empty">Import your purchases to see your spending trend.</p>';
  return '<section class="metrics" aria-label="Monthly totals">' +
    metric("Total spent", stats.total, detail, "banknote", true, true) +
    metric("Purchases", stats.spending.length, "Across " + plural(stats.merchants, "merchant"), "receipt") +
    metric("Daily average", stats.dailyAverage, "Across " + plural(stats.dayCount, "day"), "chart", false, true) +
    '</section><div class="charts"><section class="panel chart-panel"><div class="panel-heading"><div><h2>Spending activity</h2><p>Daily expenses in ' +
    months(month, shortMonth) + '</p></div><span class="chart-key"><span></span>Spent</span></div><div class="chart-frame">' +
    trend + '</div></section><section class="panel chart-panel"><div class="panel-heading"><div><h2>By category</h2></div></div><div class="category-inner">' +
    categoryChart + '</div></section></div>';
}

function setUpChart(stats) {
  const canvas = $("#spending-chart");
  const tip = $("#chart-tooltip");
  const parent = canvas.parentElement;
  let points = [];
  let active = -1;
  const values = stats.values;
  const highest = Math.max(...values) / 100;
  const increment = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 10000, 50000, 100000]
    .find(value => value * 4 >= highest) || Math.ceil(highest / 4);
  const maximum = increment * 4;
  const prefix = "RM ";
  const compactNumber = new Intl.NumberFormat("en-MY", { notation: "compact", maximumFractionDigits: 1 });

  function draw() {
    const width = parent.clientWidth, height = parent.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    context.font = "11px Geist, system-ui, sans-serif";
    context.textBaseline = "middle";
    const left = Math.ceil(context.measureText(prefix + compactNumber.format(maximum)).width) + 10;
    const right = width - 11;
    const top = 10, bottom = height - 23;
    const plotHeight = bottom - top;
    for (let line = 0; line <= 4; line++) {
      const y = top + (line / 4) * plotHeight;
      context.fillStyle = "#51648a";
      context.textAlign = "left";
      context.fillText(prefix + compactNumber.format(maximum - line * increment), 0, y);
      context.strokeStyle = "#e5edf9";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
    }
    points = values.map((cents, index) => ({
      x: values.length < 2 ? (left + right) / 2 : left + index / (values.length - 1) * (right - left),
      y: bottom - (cents / 100) / maximum * plotHeight
    }));
    const divisions = Math.min(values.length, width > 480 ? 7 : 5);
    for (let label = 0; label < divisions; label++) {
      const index = divisions === 1 ? 0 : Math.round(label * (values.length - 1) / (divisions - 1));
      context.fillStyle = "#51648a";
      context.textAlign = "center";
      context.fillText(String(index + 1), points[index].x, bottom + 14);
    }
    const trace = () => {
      context.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1], next = points[index];
        const middle = (previous.x + next.x) / 2;
        context.bezierCurveTo(middle, previous.y, middle, next.y, next.x, next.y);
      }
    };
    if (points.length > 1) {
      context.beginPath();
      trace();
      context.lineTo(points.at(-1).x, bottom);
      context.lineTo(points[0].x, bottom);
      context.closePath();
      const shade = context.createLinearGradient(0, top, 0, bottom);
      shade.addColorStop(0, "#d7e6ff");
      shade.addColorStop(1, "#f5f9ff");
      context.fillStyle = shade;
      context.fill();
      context.beginPath();
      trace();
      context.lineWidth = 2.2;
      context.lineJoin = "round";
      context.strokeStyle = "#2759d1";
      context.stroke();
    }
    if (active >= 0 || points.length === 1) {
      const { x, y } = points[Math.max(0, active)];
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x, bottom);
      context.strokeStyle = "#90aefa";
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fillStyle = "#214fc6";
      context.fill();
    }
  }

  canvas.addEventListener("pointermove", event => {
    if (!points.length) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    let best = 0;
    points.forEach((point, index) => { if (Math.abs(point.x - x) < Math.abs(points[best].x - x)) best = index; });
    active = best;
    const point = points[best];
    tip.textContent = (best + 1) + " " + months(month, shortMonth).slice(0, 3) + " · " + money(values[best]);
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(point.x, parent.clientWidth - half)) + "px";
    tip.style.top = Math.max(0, point.y - 37) + "px";
    draw();
  });
  canvas.addEventListener("pointerleave", () => { active = -1; tip.hidden = true; draw(); });
  chartObserver = new ResizeObserver(draw);
  chartObserver.observe(parent);
  draw();
}

function emptyTransactions(filtered = false) {
  const title = filtered ? "No matching transactions" : "No transactions this month";
  const info = filtered ? "Try another search or category." : "Import a Spendee export or bank statement to get started.";
  return '<div class="empty"><span class="metric-icon">' + icon(filtered ? "search" : "receipt") +
    '</span><h3>' + title + '</h3><p>' + info + '</p>' +
    (filtered ? "" : '<button class="button button-primary" type="button" data-action="import">' + icon("upload") +
      'Import transactions</button>') + '</div>';
}

function table(entries) {
  const rows = entries.map(entry => {
    const text = entry.type === "expense" ? "−" + money(entry.cents) : entry.type === "income" ? "+" + money(entry.cents) : money(entry.cents);
    return '<tr><td><span class="transaction-merchant"><span class="transaction-icon">' + categoryArt(entry.category) + '</span>' +
      escape(entry.merchant) + '</span></td><td class="date-cell"><time datetime="' + entry.date + '">' + formatDate(entry.date) +
      '</time></td><td class="account-cell">' + escape(entry.account) + '</td><td><button type="button" class="category-chip" data-edit="' +
      escape(entry.id) + '" aria-label="Edit ' + escape(entry.merchant) + ' category, ' + escape(entry.category) +
      '">' + escape(entry.category) + '</button></td><td class="amount-cell' + (entry.type === "income" ? ' amount-income' : '') + '">' +
      text + '</td></tr>';
  });
  return '<div class="table-wrap"><table><caption class="visually-hidden">Transactions for ' + months(month) +
    '</caption><thead><tr><th scope="col">Merchant</th><th scope="col">Date</th><th scope="col" class="account-head">Account</th>' +
    '<th scope="col">Category</th><th scope="col">Amount</th></tr></thead><tbody>' + rows.join("") + '</tbody></table></div>';
}

function filteredTable(monthly) {
  const query = Ledger.normalize(search);
  const filtered = monthly.filter(entry => (!categoryFilter || entry.category === categoryFilter) && (!query ||
    Ledger.normalize(entry.merchant + " " + entry.account + " " + entry.category).includes(query)));
  if (!filtered.length) return emptyTransactions(Boolean(query || categoryFilter));
  const limit = 40 * pageCount;
  return table(filtered.slice(0, limit)) + (filtered.length > limit
    ? '<div class="table-actions"><button class="button button-text" type="button" data-action="show-more">Show more transactions</button></div>' : "");
}

function transactionsPanel(monthly, full) {
  const categories = [...new Set(monthly.map(entry => entry.category))].sort((a, b) => a.localeCompare(b));
  if (categoryFilter && !categories.includes(categoryFilter)) categoryFilter = "";
  const toolbar = full ? '<div class="filters"><label class="search-field">' + icon("search") +
    '<input class="field-input" type="search" id="search" aria-label="Search transactions" placeholder="Search merchant or account" autocomplete="off"></label>' +
    '<select class="select-field" id="category-filter" aria-label="Filter by category"><option value="">All categories</option>' +
    categories.map(category => '<option value="' + escape(category) + '">' + escape(category) + '</option>').join("") + '</select></div>' : "";
  return '<section class="panel transactions-panel"><div class="panel-heading"><div><h2>' +
    (full ? "All transactions" : "Recent transactions") + '</h2></div>' +
    (full ? '<span class="chart-key">' + plural(monthly.length, "transaction") + '</span>' :
      '<a class="button button-text" href="#transactions">View all</a>') + '</div>' + toolbar + '<div id="transaction-list">' +
    (full ? filteredTable(monthly) : monthly.length ? table(monthly.slice(0, 5)) : emptyTransactions()) + '</div></section>';
}

function renderImports() {
  return '<section class="import-summary" aria-label="Supported exports"><article class="panel import-card">' +
    '<span class="import-icon">' + icon("file") + '</span><h2>Spendee CSV</h2>' +
    '<p>In Spendee, open More, choose Export, then select CSV. Wallets and categories come with your transactions.</p>' +
    '<button class="button button-outline" type="button" data-action="import" data-source="spendee">' + icon("upload") + 'Import Spendee CSV</button></article>' +
    '<article class="panel import-card"><span class="import-icon">' + icon("bank") + '</span><h2>Bank statement CSV</h2>' +
    '<p>Import a CSV with dates, descriptions and amounts. Separate debit and credit columns work too.</p>' +
    '<a class="button button-outline" href="sample-statement.csv" download>' + icon("file") + 'Download sample CSV</a></article></section>' +
    '<section class="panel import-history"><div class="panel-heading"><div><h2>Import history</h2></div></div>' +
    (state.history.length ? '<ul>' + state.history.map(batch =>
      '<li class="history-row"><div><span class="import-icon">' + icon("file") + '</span><div><strong>' + escape(batch.name) +
      '</strong><small>' + escape(batch.source) + ' · ' + formatDate(batch.date) + '</small></div></div><span>' +
      plural(batch.count, "transaction") + '</span></li>').join("") + '</ul>' : '<p>Your completed imports will appear here.</p>') + '</section>';
}

function startImport(source = "auto") {
  importDraft = { source, account: "", name: "", table: null, result: null, error: "" };
  renderImportStart();
  $("#import-dialog").showModal();
}

function sourceName() {
  if (importDraft.source === "spendee") return "Spendee";
  if (importDraft.source === "bank") return "Bank statement";
  const columns = importDraft.table?.columns;
  return columns && columns.account >= 0 && (columns.category >= 0 || columns.type >= 0) ? "Spendee" : "Bank statement";
}

function renderImportStart() {
  $("#import-title").textContent = "Import transactions";
  $("#import-description").textContent = "Choose a Spendee or bank statement CSV.";
  $("#import-body").innerHTML = '<div class="form-grid"><label class="form-field">Source<select class="select-field" id="import-source">' +
    '<option value="auto">Detect automatically</option><option value="spendee">Spendee</option><option value="bank">Bank statement</option></select></label>' +
    '<div class="drop-zone" id="drop-zone">' + icon("file") + '<strong>Drop your CSV here</strong><p>CSV, TSV or TXT · Up to 5 MB</p>' +
    '<button type="button" class="button button-outline" data-action="choose-file">Choose file</button><input id="import-file" type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" hidden></div>' +
    '<div id="import-error" class="error-text" role="status"' + (importDraft.error ? '' : ' hidden') + '>' +
    escape(importDraft.error) + '</div></div>';
  $("#import-source").value = importDraft.source;
  $("#import-footer").innerHTML = '<a href="sample-statement.csv" download class="button button-text">Download sample CSV</a>' +
    '<button type="button" class="button button-outline" data-close="import-dialog">Cancel</button>';
}

function updateImportError(message) {
  importDraft.error = message;
  const error = $("#import-error");
  error.textContent = message;
  error.hidden = !message;
}

async function selectFile(file) {
  if (!file || !$("#import-dialog").open) return;
  if (file.size > 5 * 1024 * 1024) {
    updateImportError("This file is larger than 5 MB. Export a shorter date range and try again.");
    return;
  }
  importDraft.source = $("#import-source").value;
  updateImportError("");
  const token = ++readingFile;
  try {
    const buffer = await file.arrayBuffer();
    if (token !== readingFile || !$("#import-dialog").open) return;
    let contents;
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xff && bytes[1] === 0xfe) contents = new TextDecoder("utf-16le").decode(buffer);
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) contents = new TextDecoder("utf-16be").decode(buffer);
    else {
      try { contents = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
      catch { contents = new TextDecoder("windows-1252").decode(buffer); }
    }
    const imported = Ledger.readTable(contents);
    importDraft.name = file.name.slice(0, 180);
    importDraft.table = imported;
    importDraft.order = "dmy";
    importDraft.sign = "negative";
    importDraft.columns = { ...imported.columns };
    importDraft.account = "";
    renderImportPreview();
  } catch (error) {
    if (token === readingFile && $("#import-dialog").open) updateImportError(error.message || "This file couldn’t be opened.");
  }
}

function mappingField(field, label) {
  const table = importDraft.table;
  const options = table.header.map((name, index) => '<option value="' + index + '"' +
    (importDraft.columns[field] === index ? ' selected' : '') + '>' + escape(name || "Column " + (index + 1)) + '</option>');
  return '<label class="form-field">' + label + '<select class="select-field" data-column="' + field +
    '"><option value="-1">Select a column</option>' + options.join("") + '</select></label>';
}

function renderImportPreview() {
  $("#import-title").textContent = "Review import";
  $("#import-description").textContent = importDraft.name;
  const needsMapping = importDraft.columns.date < 0 || !["amount", "debit", "credit"].some(field => importDraft.columns[field] >= 0);
  const bank = sourceName() === "Bank statement";
  $("#import-body").innerHTML = '<div class="form-grid"><div class="form-pair">' +
    '<label class="form-field">' + (bank ? "Account name" : "Override wallet names") +
    '<input id="import-account" class="field-input" type="text" maxlength="50" placeholder="' +
    (bank ? 'e.g. Maybank' : 'Use wallets in the CSV') + '" value="' + escape(importDraft.account) + '"></label>' +
    '<label class="form-field">Date format<select class="select-field" id="import-date-order"><option value="dmy">DD/MM/YYYY</option>' +
    '<option value="mdy">MM/DD/YYYY</option></select></label></div>' +
    '<details id="column-settings"' + (needsMapping ? ' open' : '') + '><summary class="form-field form-summary">Match CSV columns</summary>' +
    '<div class="form-grid mapping-grid"><div class="form-pair">' + mappingField("date", "Date") + mappingField("merchant", "Description") +
    '</div><div class="form-pair">' + mappingField("amount", "Amount") + mappingField("type", "Transaction type") +
    '</div><div class="form-pair">' + mappingField("debit", "Debit") + mappingField("credit", "Credit") + '</div></div></details>' +
    '<label class="form-field" id="sign-field">Amounts without a debit/credit label<select class="select-field" id="import-sign">' +
    '<option value="negative">Negative amounts are expenses</option><option value="positive">Positive amounts are expenses</option>' +
    '</select></label><div id="import-preview-result" class="form-grid" aria-live="polite"></div>' +
    '<div id="import-error" class="error-text" role="status" hidden></div></div>';
  $("#import-date-order").value = importDraft.order;
  $("#import-sign").value = importDraft.sign;
  $("#import-footer").innerHTML = '<button type="button" class="button button-text" data-action="back-to-file">Choose another file</button>' +
    '<button type="button" class="button button-primary" data-action="confirm-import" id="confirm-import">Import</button>';
  showImportResult();
}

function calculateImport() {
  return Ledger.importEntries(importDraft.table, {
    columns: importDraft.columns, order: importDraft.order, sign: importDraft.sign, account: importDraft.account,
    fallbackAccount: sourceName(), source: sourceName()
  }, state.entries, state.rules);
}

function showImportResult() {
  const columns = importDraft.columns;
  const ready = columns.date >= 0 && ["amount", "debit", "credit"].some(field => columns[field] >= 0);
  $("#sign-field").hidden = columns.amount < 0 || (columns.debit >= 0 && columns.credit >= 0);
  const result = $("#import-preview-result");
  const confirm = $("#confirm-import");
  confirm.disabled = !ready;
  if (!ready) {
    result.innerHTML = '<p class="preview-summary">Select the date column and an amount, debit or credit column.</p>';
    return;
  }
  const preview = calculateImport();
  importDraft.result = preview;
  const { entries, issues } = preview;
  const warnings = [];
  if (issues.duplicates) warnings.push(plural(issues.duplicates, "duplicate") + " skipped");
  if (issues.foreign) warnings.push(plural(issues.foreign, "non-MYR row") + " skipped");
  if (issues.invalid) warnings.push(plural(issues.invalid, "unreadable or zero-value row") + " skipped");
  const expenses = entries.filter(entry => entry.type === "expense").reduce((sum, entry) => sum + entry.cents, 0);
  result.innerHTML = '<p class="preview-summary"><strong>' + plural(entries.length, "new transaction") + '</strong>' +
    (entries.length ? ' · ' + money(expenses) + ' in expenses' : '') + (warnings.length ? '<br>' + warnings.join(' · ') : '') + '</p>' +
    (entries.length ? '<div class="preview-table"><table><thead><tr><th>Date</th><th>Merchant</th><th>Type</th><th>Amount</th></tr></thead><tbody>' +
      entries.slice(0, 4).map(entry => '<tr><td>' + formatDate(entry.date) + '</td><td>' + escape(entry.merchant) +
        '</td><td>' + (entry.type === "expense" ? "Expense" : entry.type === "income" ? "Income" : "Transfer") + '</td><td>' +
        money(entry.cents) + '</td></tr>').join("") + '</tbody></table></div>' : "");
  confirm.disabled = !entries.length;
  confirm.textContent = entries.length ? "Import " + plural(entries.length, "transaction") : "Import";
}

function commitImport() {
  if (!refreshState()) {
    updateImportError("The browser’s saved ledger couldn’t be read. The import was not saved.");
    return;
  }
  const { entries } = calculateImport();
  if (!entries.length) {
    showImportResult();
    return;
  }
  const next = {
    ...state, started: true,
    entries: [...state.entries, ...entries.map(entry => ({ ...entry, id: makeId() }))],
    history: [{ name: importDraft.name, source: sourceName(), date: Ledger.localToday(), count: entries.length }, ...state.history]
  };
  if (!saveState(next)) {
    updateImportError("The browser couldn’t save this import. Free up browser storage and try again.");
    return;
  }
  mode = "real";
  month = entries.map(entry => entry.date.slice(0, 7)).sort().at(-1);
  $("#import-dialog").close();
  if (page === "imports") location.hash = "overview";
  else render();
  showToast(plural(entries.length, "transaction") + " imported.");
}

function makeId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const words = crypto.getRandomValues(new Uint32Array(4));
  return Array.from(words, num => num.toString(36)).join("-");
}

function openEdit(id) {
  const entry = currentEntries().find(transaction => transaction.id === id);
  if (!entry) return;
  editing = id;
  $("#edit-description").textContent = entry.merchant + " · " + money(entry.cents);
  const categories = [...new Set([...Ledger.categories, ...currentEntries().map(item => item.category)])];
  $("#edit-body").innerHTML = '<div class="form-grid"><label class="form-field">Category<select class="select-field" id="edit-category">' +
    categories.map(category => '<option value="' + escape(category) + '">' + escape(category) + '</option>').join("") +
    '</select></label>' + (mode === "real"
      ? '<label class="check-field"><input id="remember-category" type="checkbox" checked>Remember this category for future purchases from this merchant</label>'
      : '<p class="form-hint">This change applies to sample data.</p>') + '</div>';
  $("#edit-category").value = entry.category;
  $("#edit-category-art").innerHTML = categoryArt(entry.category);
  $("#edit-dialog").showModal();
}

$("#edit-form").addEventListener("submit", event => {
  event.preventDefault();
  if (mode === "real" && !refreshState()) {
    $("#edit-description").textContent = "The saved ledger couldn’t be read. Try again.";
    return;
  }
  const entry = currentEntries().find(transaction => transaction.id === editing);
  if (!entry) return $("#edit-dialog").close();
  const category = $("#edit-category").value;
  const type = category === "Transfers" ? "transfer" : category === "Income" ? "income" : "expense";
  const updated = { ...entry, originalType: entry.originalType || entry.type, type, category };
  const nextEntries = currentEntries().map(transaction => transaction.id === editing ? updated : transaction);
  if (mode === "sample") sample = nextEntries;
  else {
    const rules = { ...state.rules };
    if ($("#remember-category").checked && !["Unnamed transaction", "Other"].includes(entry.merchant) && type === "expense") {
      rules[Ledger.normalize(entry.merchant)] = category;
    }
    if (!saveState({ ...state, entries: nextEntries, rules })) {
      $("#edit-description").textContent = "This change couldn’t be saved in your browser. Try again.";
      return;
    }
  }
  $("#edit-dialog").close();
  render();
  const focusTarget = [...document.querySelectorAll("[data-edit]")].find(target => target.dataset.edit === editing);
  focusTarget?.focus();
  showToast("Category updated.");
});

function updateFilteredTable() {
  const entries = currentEntries().filter(entry => entry.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
  $("#transaction-list").innerHTML = filteredTable(entries);
}

document.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  const edit = event.target.closest("[data-edit]");
  if (edit) return openEdit(edit.dataset.edit);
  const close = event.target.closest("[data-close]");
  if (close) return document.getElementById(close.dataset.close).close();
  const button = event.target.closest("[data-action]");
  switch (button?.dataset.action) {
    case "import": startImport(button.dataset.source); break;
    case "use-ledger":
      if (!refreshState() || !saveState({ ...state, started: true })) {
        showToast("Your browser couldn’t save the ledger setting.");
        break;
      }
      mode = "real";
      month = thisMonth;
      render();
      showToast("Your ledger is ready for an import.");
      break;
    case "choose-file": $("#import-file").click(); break;
    case "back-to-file": renderImportStart(); break;
    case "confirm-import": commitImport(); break;
    case "show-more": pageCount++; updateFilteredTable(); break;
  }
});

document.addEventListener("change", event => {
  const target = event.target;
  if (target.id === "month") {
    month = target.value;
    search = "";
    categoryFilter = "";
    pageCount = 1;
    render();
  }
  if (target.id === "category-filter") {
    categoryFilter = target.value;
    pageCount = 1;
    updateFilteredTable();
  }
  if (target.id === "edit-category") $("#edit-category-art").innerHTML = categoryArt(target.value);
  if (target.id === "import-file") selectFile(target.files[0]);
  if (target.id === "import-date-order") {
    importDraft.order = target.value;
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

document.addEventListener("input", event => {
  if (event.target.id === "search") {
    search = event.target.value;
    pageCount = 1;
    updateFilteredTable();
  }
  if (event.target.id === "import-account") {
    importDraft.account = event.target.value.trim();
    showImportResult();
  }
});

for (const name of ["dragover", "dragleave", "drop"]) {
  $("#import-dialog").addEventListener(name, event => {
    const zone = event.target.closest("#drop-zone");
    if (!zone) return;
    event.preventDefault();
    zone.classList.toggle("dragover", name === "dragover");
    if (name === "drop") selectFile(event.dataTransfer.files[0]);
  });
}
$("#import-dialog").addEventListener("close", () => { readingFile++; });
window.addEventListener("hashchange", navigate);
window.addEventListener("storage", event => {
  if (event.key !== storageKey || !refreshState()) return;
  mode = state.started ? "real" : mode;
  render();
  if ($("#import-dialog").open && $("#import-preview-result")) showImportResult();
});
navigate();
