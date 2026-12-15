"use strict";

const TelegramInbox = (() => {
  const cacheKey = "duitledger.telegram.inbox.v1";
  const base = "/api/telegram/";
  const esc = text => String(text ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  let active;

  async function request(route, body) {
    const response = await fetch(base + route, body === undefined ? { cache: "no-store" } : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    if (response.ok && route === "file") return response.arrayBuffer();
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Telegram inbox couldn’t complete this request.");
    return data;
  }

  function loadFiles(connection) {
    try {
      const saved = JSON.parse(localStorage.getItem(cacheKey) || "{}");
      return saved?.connection === connection && Array.isArray(saved.files) ? saved.files : [];
    } catch {
      return [];
    }
  }

  function persistFiles(connection, files) {
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ connection, files }));
    } catch {
      throw new Error("DuitLedger couldn’t save the inbox in this browser. Free up browser storage and try Refresh again.");
    }
  }

  function render(view) {
    const { root, state, message, working, imported } = view;
    const alert = message ? '<p class="telegram-feedback" role="status">' + esc(message) + '</p>' : "";
    let body;
    if (!state) {
      body = working ? '<p class="form-hint" role="status">Checking your Telegram connection…</p>' :
        '<button type="button" class="button button-outline" data-telegram="status">Try again</button>';
    } else if (!state.connected) {
      body = '<p class="form-hint">Create a dedicated bot with <a class="telegram-link" href="https://t.me/botfather" target="_blank" rel="noopener noreferrer">@BotFather</a>' +
        ' using <strong>/newbot</strong>, then paste its token here.</p>' +
        '<form class="telegram-connection"><label class="form-field">Bot token<input class="field-input" name="bot-token" type="password" autocomplete="off" spellcheck="false" required></label>' +
        '<button class="button button-primary" type="submit"' + (working ? ' disabled' : '') + '>Connect bot</button></form>';
    } else if (!state.paired) {
      body = '<p class="form-hint">Open <strong>@' + esc(state.bot) + '</strong> in Telegram and tap <strong>Start</strong>. Then return here to finish pairing.</p>' +
        '<div class="telegram-actions"><a class="button button-primary" href="' + esc(state.pairingLink) +
        '" target="_blank" rel="noopener noreferrer">Open Telegram</a>' +
        '<button type="button" class="button button-outline" data-telegram="sync"' + (working ? ' disabled' : '') + '>Finish pairing</button></div>';
    } else {
      const pending = loadFiles(state.connection).filter(file => !imported.has(file.id));
      const list = pending.map(file => '<li><span>' + esc(file.name) + '</span><small>' +
        esc(new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeZone: "Asia/Kuala_Lumpur" })
          .format(new Date(file.received * 1000))) + '</small></li>').join("");
      body = '<p class="form-hint">Send statement PDFs as documents to <a class="telegram-link" href="https://t.me/' +
        esc(state.bot) + '" target="_blank" rel="noopener noreferrer">@' + esc(state.bot) +
        '</a>. Open this inbox the same day so DuitLedger can collect them.</p>' +
        (list ? '<ul class="telegram-files" aria-label="Statements from Telegram">' + list + '</ul>' :
          '<p class="form-hint">No new Telegram PDFs.</p>') +
        '<div class="telegram-actions"><button type="button" class="button button-outline" data-telegram="sync"' +
        (working ? ' disabled' : '') + '>Refresh inbox</button>' +
        (pending.length ? '<button type="button" class="button button-primary" data-telegram="review"' +
          (working ? ' disabled' : '') + '>Review ' + Math.min(pending.length, 20) + ' ' +
          (pending.length === 1 ? 'statement' : 'statements') + '</button>' : '') + '</div>';
    }
    root.innerHTML = '<div class="panel-heading"><h2 id="telegram-inbox-title">Telegram Inbox</h2>' +
      (state?.connected ? '<button class="button button-text" type="button" data-telegram="disconnect"' +
        (working ? ' disabled' : '') + '>Disconnect</button>' : '') + '</div>' + body + alert;
  }

  async function change(view, operation) {
    if (view.working) return;
    view.working = true;
    view.message = "";
    render(view);
    try {
      await operation();
    } catch (error) {
      view.message = error.message;
    } finally {
      view.working = false;
      if (active === view && view.root.isConnected) render(view);
    }
  }

  async function pull(view, announce = true) {
    const update = await request("sync", {});
    const { checkpoint, files, unsupported, more, ...status } = update;
    if (checkpoint) {
      const saved = new Map(loadFiles(status.connection).map(file => [file.id, file]));
      for (const file of files) saved.set(file.id, file);
      const cutoff = Math.floor(Date.now() / 1000) - 90 * 24 * 60 * 60;
      const available = [...saved.values()].filter(file => file.received >= cutoff)
        .sort((a, b) => b.received - a.received).slice(0, 100);
      persistFiles(status.connection, available);
      view.state = await request("checkpoint", { checkpoint });
    } else {
      view.state = status;
    }
    if (announce && !view.state.paired) {
      view.message = "Pairing is pending. Tap Start in the linked bot, then try again.";
    } else if (unsupported || more || (announce && files.length)) {
      view.message = [
        files.length ? files.length + (files.length === 1 ? " PDF is ready." : " PDFs are ready.") : "",
        unsupported ? unsupported + " file(s) skipped. Send PDF documents up to 20 MB." : "",
        more ? "Refresh again to collect more messages." : ""
      ].filter(Boolean).join(" ");
    }
  }

  function mount(root, imported, onReview) {
    if (active?.root === root) return;
    const view = { root, state: null, message: "", working: false, imported: new Set(imported) };
    active = view;

    const check = () => change(view, async () => {
      view.state = await request("status");
      if (view.state.paired) await pull(view, false);
    });

    root.addEventListener("submit", event => {
      if (!event.target.matches(".telegram-connection")) return;
      event.preventDefault();
      const tokenInput = event.target.elements["bot-token"];
      const token = tokenInput.value.trim();
      tokenInput.value = "";
      change(view, async () => {
        view.state = await request("connect", { token });
      });
    });

    root.addEventListener("click", event => {
      const action = event.target.closest("[data-telegram]")?.dataset.telegram;
      if (action === "status") check();
      if (action === "sync") change(view, () => pull(view));
      if (action === "disconnect") change(view, async () => {
        view.state = await request("disconnect", {});
        localStorage.removeItem(cacheKey);
      });
      if (action === "review" && view.state?.paired) {
        const files = loadFiles(view.state.connection).filter(file => !view.imported.has(file.id)).slice(0, 20);
        if (files.length) onReview(files.map(file => ({
          name: file.name, size: file.size || 0, telegramId: file.id,
          arrayBuffer: () => request("file", { ticket: file.ticket })
        })));
      }
    });

    check();
  }

  return { mount };
})();
