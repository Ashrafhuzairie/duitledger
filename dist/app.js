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

function categoryKey(category) {
  const normalized = Ledger.normalize(category);
  const key = categoryAliases.get(normalized) || normalized;
  return categoryArtwork.includes(key) ? key : "other";
}

const categoryTone = category => "var(--tone-" + categoryKey(category) + ")";

function categoryArt(category) {
  const key = categoryKey(category);
  const index = categoryArtwork.indexOf(key);
  const x = (index % 4) * 100 / 3;
  const y = Math.floor(index / 4) * 100 / 3;
  return '<span aria-hidden="true" class="category-art" style="--tile-x:' + x + '%;--tile-y:' + y +
    '%;--art-hue:var(--hue-' + key + ')"></span>';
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

const today = Ledger.localToday();
const thisMonth = today.slice(0, 7);
const pageDetails = {
  overview: ["Overview", "Monthly spending across your accounts"],
  transactions: ["Transactions", "Find purchases and update their categories"],
  imports: ["Imports", "Bring your statements into one ledger"],
  account: ["Account", "Manage your DuitLedger session"]
};
const originalSample = Ledger.sampleEntries(today);

let state = blankState();
let revision = 0;
let accountEmail = "";
let accountId = "";
let ledgerReady = false;
let writing = false;
let sample = originalSample.map(entry => ({ ...entry }));
let mode = state.started ? "real" : "sample";
let page = "";
let month = thisMonth;
let search = "";
let categoryFilter = "";
let pageCount = 1;
let chartObserver;
let redrawChart;
let importDraft;
let importBatch = [];
let importSource = "auto";
let cancelUnlock;
let editing;
let toastTimer;
let readingFile = 0;

function blankState() {
  return { started: false, entries: [], history: [], rules: {} };
}

async function accountFetch(path, method, data) {
  const headers = {};
  if (accountId) headers["X-DuitLedger-Account"] = accountId;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(path, { method, headers, cache: "no-store", body: JSON.stringify(data) });
  if (response.status === 401) location.replace("/login");
  if (response.status === 412) location.reload();
  return response;
}

async function api(path, method = "GET", data) {
  const response = await accountFetch(path, method, data);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Try again in a moment.");
  return result;
}

async function refreshState() {
  const saved = await api("/api/ledger");
  state = saved.data;
  revision = saved.revision;
  accountEmail = saved.email;
  accountId = saved.accountId;
}

async function saveState(next) {
  const result = await api("/api/ledger", "PUT", { revision, data: next });
  state = next;
  revision = result.revision;
}

async function initializeLedger() {
  $("#demo-notice").hidden = true;
  $("#page-content").textContent = "Loading your ledger…";
  try {
    await refreshState();
    mode = state.started ? "real" : "sample";
    ledgerReady = true;
    navigate();
  } catch (error) {
    $("#page-content").innerHTML = '<div class="panel empty"><p role="alert">' +
      escape(error.message) + '</p><button class="button button-outline" type="button" data-action="retry-ledger">Try again</button></div>';
  }
}

function currentEntries() {
  return mode === "sample" ? sample : state.entries;
}

function renderAccount() {
  return '<section class="panel account-panel"><h2>Signed in</h2><p class="form-hint">' + escape(accountEmail || "Email account") +
    '</p><button class="button button-outline" type="button" data-action="sign-out">Sign out</button></section>';
}

function showToast(text) {
  window.clearTimeout(toastTimer);
  $("#toast").textContent = text;
  toastTimer = window.setTimeout(() => { $("#toast").textContent = ""; }, 3800);
}

function navigate() {
  if (!ledgerReady) return;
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
  redrawChart = null;
  const [title, description] = pageDetails[page];
  document.title = title + " · DuitLedger";
  $("#page-title").textContent = title;
  $("#page-description").textContent = description;
  for (const link of document.querySelectorAll("[data-page]")) {
    if (link.dataset.page === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("#demo-notice").hidden = mode !== "sample" || page === "account";
  $("#month-control").hidden = page === "imports" || page === "account";
  $(".import-primary").hidden = page === "account";
  if (page === "account") {
    $("#page-content").innerHTML = renderAccount();
    return;
  }
  const entries = currentEntries();
  const options = [...new Set([thisMonth, ...entries.map(entry => entry.date.slice(0, 7))])].sort().reverse();
  if (!options.includes(month)) month = options[0];
  $("#month").innerHTML = options.map(value => '<option value="' + value + '">' + months(value) + '</option>').join("");
  $("#month").value = month;
  if (page === "imports") {
    $("#page-content").innerHTML = renderImports();
    TelegramInbox.mount($("#telegram-inbox"), state.history.map(batch => batch.telegramId).filter(Boolean), files => {
      startImport();
      selectFiles(files);
    });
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
  const stops = categories.map(([category, cents]) => {
    const start = angle;
    angle += cents / stats.total * 360;
    return categoryTone(category) + " " + start + "deg " + Math.min(360, angle) + "deg";
  });
  const categoryChart = stats.total
    ? '<div class="donut" style="--donut:conic-gradient(' + stops.join(",") + ')" aria-hidden="true"><div class="donut-center"><strong>' +
      stats.categories.length + '</strong><span>' + (stats.categories.length === 1 ? "Category" : "Categories") +
      '</span></div></div><ul class="categories">' + categories.map(([category, cents]) =>
        '<li style="--category-tone:' + categoryTone(category) + '"><span class="category-symbol" aria-hidden="true">' +
        categoryArt(category) + '<span class="category-dot"></span></span><span title="' +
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
    const theme = getComputedStyle(document.documentElement);
    const color = property => theme.getPropertyValue(property).trim();
    context.scale(scale, scale);
    context.font = "11px Geist, system-ui, sans-serif";
    context.textBaseline = "middle";
    const left = Math.ceil(context.measureText(prefix + compactNumber.format(maximum)).width) + 10;
    const right = width - 11;
    const top = 10, bottom = height - 23;
    const plotHeight = bottom - top;
    for (let line = 0; line <= 4; line++) {
      const y = top + (line / 4) * plotHeight;
      context.fillStyle = color("--muted");
      context.textAlign = "left";
      context.fillText(prefix + compactNumber.format(maximum - line * increment), 0, y);
      context.strokeStyle = color("--line");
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
      context.fillStyle = color("--muted");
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
      shade.addColorStop(0, color("--chart-fill"));
      shade.addColorStop(1, color("--chart-fade"));
      context.fillStyle = shade;
      context.fill();
      context.beginPath();
      trace();
      context.lineWidth = 2.2;
      context.lineJoin = "round";
      context.strokeStyle = color("--accent");
      context.stroke();
    }
    if (active >= 0 || points.length === 1) {
      const { x, y } = points[Math.max(0, active)];
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x, bottom);
      context.strokeStyle = color("--chart-guide");
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fillStyle = color("--accent");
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
  redrawChart = draw;
  draw();
}

function emptyTransactions(filtered = false) {
  const title = filtered ? "No matching transactions" : "No transactions this month";
  const info = filtered ? "Try another search or category." : "Import your bank, credit card or e-wallet statements to get started.";
  return '<div class="empty"><span class="metric-icon">' + icon(filtered ? "search" : "receipt") +
    '</span><h3>' + title + '</h3><p>' + info + '</p>' +
    (filtered ? "" : '<button class="button button-primary" type="button" data-action="import">' + icon("upload") +
      'Import statements</button>') + '</div>';
}

function table(entries) {
  const rows = entries.map(entry => {
    const text = entry.type === "expense" ? "−" + money(entry.cents) : entry.type === "income" ? "+" + money(entry.cents) : money(entry.cents);
    return '<tr style="--category-tone:' + categoryTone(entry.category) +
      '"><td><span class="transaction-merchant"><span class="transaction-icon">' + categoryArt(entry.category) + '</span>' +
      '<span class="transaction-description"><span>' + escape(entry.merchant) + '</span><small class="transaction-meta">' +
      formatDate(entry.date) + ' · ' + escape(entry.account) +
      '</small></span></span></td><td class="date-cell"><time datetime="' + entry.date + '">' + formatDate(entry.date) +
      '</time></td><td class="account-cell">' + escape(entry.account) + '</td><td><button type="button" class="category-chip" data-edit="' +
      escape(entry.id) + '" aria-label="Edit ' + escape(entry.merchant) + ' category, ' + escape(entry.category) +
      '">' + escape(entry.category) + '</button></td><td class="amount-cell' + (entry.type === "income" ? ' amount-income' : '') + '">' +
      text + '</td></tr>';
  });
  return '<div class="table-wrap"><table><caption class="visually-hidden">Transactions for ' + months(month) +
    '</caption><thead><tr><th scope="col">Merchant</th><th scope="col" class="date-head">Date</th><th scope="col" class="account-head">Account</th>' +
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
  return '<section class="import-summary" aria-label="Statement imports"><article class="panel import-card">' +
    '<span class="import-icon">' + icon("bank") + '</span><h2>Month-end statements</h2>' +
    '<p>Add bank, credit-card and Touch ’n Go files together. Review the categories and transfers before saving the batch.</p>' +
    '<button class="button button-outline" type="button" data-action="import">' + icon("upload") + 'Import statements</button></article>' +
    '<article class="panel import-card"><span class="import-icon">' + icon("file") + '</span><h2>Spendee and other exports</h2>' +
    '<p>PDF statements with selectable text, CSV and Excel files are supported. In Spendee, use More, then Export to download a CSV.</p>' +
    '<a class="button button-outline" href="sample-statement.csv" download>' + icon("file") + 'Download sample CSV</a></article></section>' +
    '<section id="telegram-inbox" class="panel telegram-inbox" aria-labelledby="telegram-inbox-title"></section>' +
    '<section class="panel import-history"><div class="panel-heading"><div><h2>Import history</h2></div></div>' +
    (state.history.length ? '<ul>' + state.history.map(batch =>
      '<li class="history-row"><div><span class="import-icon">' + icon("file") + '</span><div><strong>' + escape(batch.name) +
      '</strong><small>' + escape(batch.source) + ' · ' + formatDate(batch.date) + '</small></div></div><span>' +
      plural(batch.count, "transaction") + '</span></li>').join("") + '</ul>' : '<p>Your completed imports will appear here.</p>') + '</section>';
}

function startImport(source = "auto") {
  importDraft = null;
  importBatch = [];
  importSource = source;
  renderImportStart();
  $("#import-dialog").showModal();
}

const statementInput = '<input id="import-file" type="file" accept=".pdf,.csv,.tsv,.txt,.xlsx,.xls,application/pdf,text/csv" multiple hidden>';

function sourceOptions(value) {
  return Object.entries(Statements.sourceLabels).map(([key, label]) =>
    '<option value="' + key + '"' + (key === value ? ' selected' : '') + '>' + label + '</option>').join("");
}

function renderImportStart() {
  $("#import-title").textContent = "Import statements";
  $("#import-description").textContent = "Add a month of bank, credit-card and Touch ’n Go statements.";
  $("#import-body").innerHTML = '<div class="form-grid"><label class="form-field">Statement type<select class="select-field" id="import-source">' +
    sourceOptions(importSource) + '</select></label><div class="drop-zone" id="drop-zone">' + icon("file") +
    '<strong>Drop your statements here</strong><p>PDF, CSV and Excel · Up to 20 MB each</p>' +
    '<button type="button" class="button button-outline" data-action="choose-file">Choose files</button>' + statementInput +
    '</div><div id="import-error" class="error-text" role="status" hidden></div></div>';
  $("#import-footer").innerHTML = '<a href="sample-statement.csv" download class="button button-text">Download sample CSV</a>' +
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
  $("#import-body").innerHTML = '<form id="statement-password-form" class="form-grid">' +
    '<label class="form-field">PDF password<input class="field-input" id="statement-password" type="password" autocomplete="off" required></label>' +
    '<p class="form-hint">The password is used in this browser to open this file.</p>' +
    (incorrect ? '<p class="error-text" role="status">That password didn’t unlock the PDF. Check it and try again.</p>' : '') + '</form>';
  $("#import-footer").innerHTML = '<button type="button" class="button button-outline" id="skip-locked-file">Skip file</button>' +
    '<button class="button button-primary" type="submit" form="statement-password-form">Unlock PDF</button>';
  $("#statement-password").focus();
  return new Promise(resolve => {
    const finish = password => {
      cancelUnlock = null;
      $("#statement-password").value = "";
      resolve(password);
    };
    cancelUnlock = () => finish(null);
    $("#statement-password-form").addEventListener("submit", event => {
      event.preventDefault();
      finish($("#statement-password").value);
    }, { once: true });
    $("#skip-locked-file").addEventListener("click", () => finish(null), { once: true });
  });
}

async function selectFiles(files) {
  const list = Array.from(files || []);
  if (!list.length || !$("#import-dialog").open) return;
  if (list.length + importBatch.length > 20) {
    updateImportError("Import up to 20 statements at a time.");
    return;
  }
  const token = ++readingFile;
  const firstNew = importBatch.length;
  const source = $("#import-source")?.value || "auto";
  for (const file of list) {
    const name = file.name.slice(0, 180) || "Untitled statement";
    $("#import-title").textContent = "Reading statements";
    $("#import-description").textContent = name;
    $("#import-body").innerHTML = '<p class="preview-summary" role="status">Reading file ' +
      (importBatch.length - firstNew + 1) + ' of ' + list.length + ' in your browser…</p>';
    $("#import-footer").innerHTML = '<button type="button" class="button button-outline" data-close="import-dialog">Cancel</button>';
    const draft = { name, source, account: "", order: "dmy", sign: "", month: "", telegramId: file.telegramId };
    try {
      const result = await Statements.read(file, incorrect => {
        if (token !== readingFile) return Promise.resolve(null);
        return askStatementPassword(name, incorrect);
      });
      if (token !== readingFile || !$("#import-dialog").open) return;
      Object.assign(draft, result);
      draft.detectedAccount = result.account;
      draft.account = "";
      draft.month = draft.pdf?.statementMonth || "";
      if (draft.pdf) draft.table = Statements.pdfTable(draft.pdf, draft.month);
      draft.columns = { ...draft.table.columns };
    } catch (error) {
      if (token !== readingFile || !$("#import-dialog").open) return;
      draft.error = error?.message === "Loading aborted" ? "This password-protected PDF was skipped." :
        error?.message || "This statement could not be read.";
    }
    importBatch.push(draft);
  }
  importDraft = importBatch.slice(firstNew).find(item => item.table) || importBatch[firstNew];
  renderImportPreview();
}

function mappingField(field, label) {
  const table = importDraft.table;
  const options = table.header.map((name, index) => '<option value="' + index + '"' +
    (importDraft.columns[field] === index ? ' selected' : '') + '>' + escape(name || "Column " + (index + 1)) + '</option>');
  return '<label class="form-field">' + label + '<select class="select-field" data-column="' + field +
    '"><option value="-1">Select a column</option>' + options.join("") + '</select></label>';
}

function importReady(item) {
  if (!item.table || (item.pdf?.needsMonth && !item.month)) return false;
  return item.columns.date >= 0 && ["amount", "debit", "credit"].some(field => item.columns[field] >= 0);
}

function renderImportPreview() {
  $("#import-title").textContent = "Review statements";
  $("#import-description").textContent = plural(importBatch.length, "file") + " in this batch";
  const fileList = importBatch.map((item, index) => '<option value="' + index + '"' +
    (item === importDraft ? ' selected' : '') + '>' + escape(item.name) + (item.error ? ' · unavailable' : '') + '</option>').join("");
  const statementPicker = '<label class="form-field">Statement<select class="select-field" id="review-file">' +
    fileList + '</select></label>';
  let fields = "";
  if (!importDraft.error) {
    const { pdf } = importDraft;
    fields += '<div class="form-pair"><label class="form-field">Statement type<select class="select-field" id="review-source">' +
      sourceOptions(importDraft.source) + '</select></label><label class="form-field">Account label' +
      '<input id="import-account" class="field-input" type="text" maxlength="50" placeholder="' +
      escape(statementAccount(importDraft) || (selectedSource(importDraft) === "spendee" ? "Use wallets in the file" : "e.g. Maybank savings")) +
      '" value="' + escape(importDraft.account) + '"></label></div>';
    if (pdf?.needsMonth) {
      fields += '<label class="form-field">Statement month<input class="field-input" id="statement-month" type="month" value="' +
        escape(importDraft.month) + '"><span class="form-hint">Some dates in this PDF omit the year.</span></label>';
    }
    if (!pdf) {
      fields += '<details id="column-settings"' + (importReady(importDraft) ? "" : " open") +
        '><summary class="form-field form-summary">Match columns and dates</summary>' +
        '<div class="form-grid mapping-grid"><div class="form-pair">' + mappingField("date", "Date") + mappingField("merchant", "Description") +
        '</div><div class="form-pair">' + mappingField("amount", "Amount") + mappingField("type", "Transaction type") +
        '</div><div class="form-pair">' + mappingField("debit", "Debit") + mappingField("credit", "Credit") + '</div>' +
        '<label class="form-field">Date format<select class="select-field" id="import-date-order"><option value="dmy">DD/MM/YYYY</option>' +
        '<option value="mdy">MM/DD/YYYY</option></select></label></div></details>';
    }
    fields += '<label class="form-field" id="sign-field">Amounts without a debit or credit label<select class="select-field" id="import-sign">' +
      '<option value="negative">Negative amounts are expenses</option><option value="positive">Positive amounts are expenses</option>' +
      '</select></label>';
  }
  $("#import-body").innerHTML = '<div class="form-grid"><div id="import-batch-summary" class="import-batch-summary" aria-live="polite"></div>' +
    statementPicker + fields + '<div id="import-preview-result" class="form-grid" aria-live="polite"></div>' +
    '<div id="import-error" class="error-text" role="status" hidden></div></div>';
  $("#import-footer").innerHTML = statementInput + '<button type="button" class="button button-text" data-action="choose-file">Add files</button>' +
    '<button type="button" class="button button-outline" data-action="remove-file">Remove file</button>' +
    '<button type="button" class="button button-primary" data-action="confirm-import" id="confirm-import">Import</button>';
  if ($("#import-date-order")) $("#import-date-order").value = importDraft.order;
  if ($("#import-sign")) $("#import-sign").value = defaultSign(importDraft);
  showImportResult();
}

function defaultSign(item) {
  return item.sign || (selectedSource(item) === "card" ? "positive" : "negative");
}

function calculateBatch() {
  const seen = [...state.entries];
  const imports = [];
  const entries = [];
  for (const item of importBatch) {
    if (!importReady(item)) continue;
    const source = sourceName(item);
    const options = {
      columns: item.columns, order: item.order, sign: defaultSign(item),
      account: item.account || (item.table.columns.account < 0 ? statementAccount(item) : ""),
      fallbackAccount: statementAccount(item) || (source === "Bank account" ? "Bank statement" : source), source
    };
    const { entries: extracted, issues } = Ledger.importEntries(item.table, options, seen, state.rules);
    issues.invalid += item.pdf?.unreadable || 0;
    imports.push({ item, issues, start: entries.length, count: extracted.length });
    for (const entry of extracted) {
      entries.push(entry);
      seen.push(entry);
    }
  }
  const matched = Ledger.matchWalletFunding(entries, state.entries);
  return { entries: matched, imports };
}

function showImportResult() {
  if (!importDraft) return;
  const sign = $("#sign-field");
  if (sign) {
    const { columns, pdf } = importDraft;
    sign.hidden = columns.amount < 0 || (columns.debit >= 0 && columns.credit >= 0) ||
      (pdf && pdf.rows.every(row => row.type || /\b(?:CR|DR)$/i.test(row.amount)));
  }
  const result = $("#import-preview-result");
  const confirm = $("#confirm-import");
  const batch = calculateBatch();
  const current = batch.imports.find(record => record.item === importDraft);
  const total = batch.entries.length;
  const skipped = importBatch.length - batch.imports.length;
  const uncategorized = batch.entries.filter(entry => entry.type === "expense" && entry.category === "Other").length;
  const transfers = batch.entries.filter(entry => entry.type === "transfer").length;
  $("#import-batch-summary").innerHTML = '<strong>' + plural(total, "transaction") + ' ready</strong><span>' +
    [transfers ? plural(transfers, "transfer") : "", uncategorized ? plural(uncategorized, "uncategorised purchase") : "",
      skipped ? plural(skipped, "file") + " skipped until ready" : ""].filter(Boolean).join(" · ") +
    '</span>';
  confirm.disabled = !total;
  confirm.textContent = total ? "Import " + plural(total, "transaction") : "Import";
  if (!current) {
    const missing = importDraft.error || (importDraft.pdf?.needsMonth && !importDraft.month
      ? "Choose the statement month for dates printed without a year."
      : "Select the date column and an amount, debit or credit column.");
    result.innerHTML = '<p class="error-text">' + escape(missing) + '</p>';
    return;
  }
  const entries = batch.entries.slice(current.start, current.start + current.count);
  const issues = current.issues;
  const warnings = [];
  if (issues.duplicates) warnings.push(plural(issues.duplicates, "duplicate") + " skipped");
  if (issues.foreign) warnings.push(plural(issues.foreign, "non-MYR row") + " skipped");
  if (issues.invalid) warnings.push(plural(issues.invalid, "unreadable or zero-value row") + " skipped");
  const expenses = entries.filter(entry => entry.type === "expense").reduce((sum, entry) => sum + entry.cents, 0);
  result.innerHTML = '<p class="preview-summary"><strong>' + plural(entries.length, "new transaction") + '</strong>' +
    (entries.length ? ' · ' + money(expenses) + ' in expenses' : '') + (warnings.length ? '<br>' + warnings.join(' · ') : '') + '</p>' +
    (entries.length ? '<div class="preview-table"><table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Amount</th></tr></thead><tbody>' +
      entries.slice(0, 6).map(entry => '<tr><td>' + formatDate(entry.date) + '</td><td>' + escape(entry.merchant) +
        '</td><td><span class="preview-category">' + categoryArt(entry.category) + escape(entry.category) + '</span></td><td>' +
        money(entry.cents) + '</td></tr>').join("") + '</tbody></table></div>' : "") +
    (entries.length > 6 ? '<p class="form-hint">Showing the first six transactions in this file.</p>' : "");
}

async function commitImport() {
  if (!ledgerReady || writing) return;
  const button = $("#confirm-import");
  const dialog = $("#import-dialog");
  writing = true;
  if (button) button.disabled = true;
  $("#import-body").inert = true;
  try {
    await refreshState();
    if (!dialog.open) return;
    const { entries, imports } = calculateBatch();
    if (!entries.length) {
      showImportResult();
      return;
    }
    await saveState({
      ...state, started: true,
      entries: [...state.entries, ...entries.map(entry => ({ ...entry, id: makeId() }))],
      history: [
        ...imports.filter(record => record.count).map(record => ({
          name: record.item.name, source: sourceName(record.item), date: Ledger.localToday(),
          count: record.count, telegramId: record.item.telegramId
        })),
        ...state.history
      ]
    });
    mode = "real";
    month = entries.map(entry => entry.date.slice(0, 7)).sort().at(-1);
    dialog.close();
    if (page === "imports") location.hash = "overview";
    else render();
    showToast(plural(entries.length, "transaction") + " imported.");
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

$("#edit-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (writing) return;
  const id = editing;
  const category = $("#edit-category").value;
  const remember = $("#remember-category")?.checked;
  const button = event.target.querySelector('button[type="submit"]');
  writing = true;
  button.disabled = true;
  try {
    if (mode === "real") await refreshState();
    const entry = currentEntries().find(transaction => transaction.id === id);
    if (!entry || !$("#edit-dialog").open) return $("#edit-dialog").close();
    const type = category === "Transfers" ? "transfer" : category === "Income" ? "income" : "expense";
    const updated = { ...entry, originalType: entry.originalType || entry.type, type, category };
    const nextEntries = currentEntries().map(transaction => transaction.id === id ? updated : transaction);
    if (mode === "sample") sample = nextEntries;
    else {
      const rules = { ...state.rules };
      if (remember && !["Unnamed transaction", "Other"].includes(entry.merchant) && type === "expense") {
        rules[Ledger.merchantKey(entry.merchant)] = category;
      }
      await saveState({ ...state, entries: nextEntries, rules });
    }
    $("#edit-dialog").close();
    render();
    [...document.querySelectorAll("[data-edit]")].find(target => target.dataset.edit === id)?.focus();
    showToast("Category updated.");
  } catch (error) {
    $("#edit-description").textContent = error.message;
  } finally {
    writing = false;
    button.disabled = false;
  }
});

function updateFilteredTable() {
  const entries = currentEntries().filter(entry => entry.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
  $("#transaction-list").innerHTML = filteredTable(entries);
}

document.addEventListener("click", async event => {
  if (!(event.target instanceof Element)) return;
  const edit = event.target.closest("[data-edit]");
  if (edit) return openEdit(edit.dataset.edit);
  const close = event.target.closest("[data-close]");
  if (close) return writing ? undefined : document.getElementById(close.dataset.close).close();
  const button = event.target.closest("[data-action]");
  switch (button?.dataset.action) {
    case "retry-ledger": initializeLedger(); break;
    case "sign-out":
      button.disabled = true;
      try {
        await api("/api/auth/logout", "POST", {});
        sessionUpdates?.postMessage("logout");
        location.replace("/login");
      } catch (error) {
        showToast(error.message);
        button.disabled = false;
      }
      break;
    case "import": if (ledgerReady) startImport(button.dataset.source); break;
    case "use-ledger":
      if (writing) break;
      writing = true;
      button.disabled = true;
      try {
        await refreshState();
        await saveState({ ...state, started: true });
      } catch (error) {
        showToast(error.message);
        break;
      } finally {
        writing = false;
        button.disabled = false;
      }
      mode = "real";
      month = thisMonth;
      render();
      showToast("Your ledger is ready for an import.");
      break;
    case "choose-file": if (!writing) $("#import-file").click(); break;
    case "remove-file":
      if (writing) break;
      importBatch = importBatch.filter(item => item !== importDraft);
      importDraft = importBatch[0];
      if (importDraft) renderImportPreview();
      else renderImportStart();
      break;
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
  if (target.id === "statement-month") {
    importDraft.month = target.value;
    importDraft.table = Statements.pdfTable(importDraft.pdf, importDraft.month);
    showImportResult();
  }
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
    if (name === "drop") selectFiles(event.dataTransfer.files);
  });
}
$("#import-dialog").addEventListener("close", () => { readingFile++; cancelUnlock?.(); });
document.addEventListener("duitledger:themechange", () => redrawChart?.());
window.addEventListener("hashchange", navigate);
for (const selector of ["#import-dialog", "#edit-dialog"]) {
  $(selector).addEventListener("cancel", event => { if (writing) event.preventDefault(); });
}
const sessionUpdates = typeof BroadcastChannel === "function" ? new BroadcastChannel("duitledger-session") : null;
sessionUpdates?.addEventListener("message", () => location.reload());
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
initializeLedger();
