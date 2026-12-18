import { accountFetch } from "./utils/supabase";
("use strict");

export function mountInbox(root, imported, onReview) {
  const base = "/api/telegram/";
  const esc = (text) =>
    String(text ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  let active;
  const listeners = new AbortController();

  async function request(route, body) {
    const response = await accountFetch(
      base + route,
      body === undefined ? "GET" : "POST",
      body,
    );
    if (response.ok && route === "file") return response.arrayBuffer();
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        data.error || "Telegram inbox couldn’t complete this request.",
      );
    return data;
  }

  function pendingFiles(view) {
    return (view.state?.files || []).filter(
      (file) => !view.imported.has(file.id),
    );
  }

  function render(view) {
    const { root, state, message, working } = view;
    const alert = message
      ? '<p class="telegram-feedback" role="status">' + esc(message) + "</p>"
      : "";
    let body;
    if (view.confirmDisconnect && state?.connected) {
      body =
        '<p class="form-hint">Disconnect <strong>@' +
        esc(state.bot) +
        "</strong>? This removes queued PDFs from this inbox. Imported transactions stay in your ledger. You can then connect another bot.</p>" +
        '<div class="telegram-actions"><button class="button button-primary" type="button" data-telegram="confirm"' +
        (working ? " disabled>Disconnecting…" : ">Confirm disconnect") +
        '</button><button class="button button-outline" type="button" data-telegram="cancel"' +
        (working ? " disabled" : "") +
        ">Cancel</button></div>";
    } else if (!state) {
      body = working
        ? '<p class="form-hint" role="status">Checking your Telegram connection…</p>'
        : '<button type="button" class="button button-outline" data-telegram="status">Try again</button>';
    } else if (state.unavailable) {
      body =
        '<p class="form-hint">Telegram is unavailable. You can still import statements directly.</p>' +
        '<div class="telegram-actions"><button type="button" class="button button-outline" data-telegram="status"' +
        (working ? " disabled>Checking…" : ">Try again") +
        "</button></div>";
    } else if (!state.connected) {
      body =
        '<p class="form-hint">Create a dedicated bot with <a class="telegram-link" href="https://t.me/botfather" target="_blank" rel="noopener noreferrer">@BotFather</a>' +
        " using <strong>/newbot</strong>, then paste its token here. Telegram receives files you send to your bot. Keep PDF passwords in DuitLedger.</p>" +
        '<form class="telegram-connection"><label class="form-field">Bot token<input class="field-input" name="bot-token" type="password" autocomplete="off" spellcheck="false" required></label>' +
        '<button class="button button-primary" type="submit"' +
        (working ? " disabled" : "") +
        ">Connect bot</button></form>";
    } else if (!state.ready) {
      body =
        '<p class="form-hint">The bot was saved. Retry the Telegram webhook to finish connecting it.</p>' +
        '<button type="button" class="button button-outline" data-telegram="retry"' +
        (working ? " disabled" : "") +
        ">Retry connection</button>";
    } else if (!state.paired && !state.pairingLink) {
      body =
        '<p class="form-hint">Your pairing link has expired.</p><button type="button" class="button button-outline" data-telegram="renew"' +
        (working ? " disabled" : "") +
        ">Create new pairing link</button>";
    } else if (!state.paired) {
      body =
        '<p class="form-hint">Open <strong>@' +
        esc(state.bot) +
        "</strong> in Telegram and tap <strong>Start</strong>. Wait for “Linked to DuitLedger” before finishing pairing.</p>" +
        '<div class="telegram-actions"><a class="button button-primary" href="' +
        esc(state.pairingLink) +
        '" target="_blank" rel="noopener noreferrer">Open Telegram</a>' +
        '<button type="button" class="button button-outline" data-telegram="sync"' +
        (working ? " disabled" : "") +
        ">Finish pairing</button></div>" +
        '<div class="telegram-actions"><button class="button button-outline" type="button" data-telegram="copy"' +
        (working ? " disabled" : "") +
        ">Copy pairing command</button></div>" +
        '<p class="form-hint">Still pending? Paste the full command into your private chat with @' +
        esc(state.bot) +
        '. Keep it private.</p><div data-copy-result role="status" class="telegram-feedback"></div>';
    } else {
      const pending = pendingFiles(view);
      const list = pending
        .map(
          (file) =>
            "<li><span>" +
            esc(file.name) +
            "<br><small>" +
            esc(
              new Intl.DateTimeFormat("en-MY", {
                dateStyle: "medium",
                timeStyle: "medium",
                timeZone: "Asia/Kuala_Lumpur",
              }).format(new Date(file.received * 1000)),
            ) +
            `</small></span><button type="button" class="button button-outline" data-telegram="remove" data-ticket="${esc(file.ticket)}" ${working ? "disabled" : ""}>Remove</button></li>`,
        )
        .join("");
      body =
        '<p class="form-hint">Send statement PDFs as documents to <a class="telegram-link" href="https://t.me/' +
        esc(state.bot) +
        '" target="_blank" rel="noopener noreferrer">@' +
        esc(state.bot) +
        "</a>. DuitLedger queues them for review as they arrive.</p>" +
        (list
          ? '<ul class="telegram-files" aria-label="Statements from Telegram">' +
            list +
            "</ul>"
          : '<p class="form-hint">No new Telegram PDFs.</p>') +
        '<div class="telegram-actions"><button type="button" class="button button-outline" data-telegram="sync"' +
        (working ? " disabled" : "") +
        ">Refresh inbox</button>" +
        (pending.length
          ? '<button type="button" class="button button-primary" data-telegram="review"' +
            (working ? " disabled" : "") +
            ">Review " +
            Math.min(pending.length, 20) +
            " " +
            (pending.length === 1 ? "statement" : "statements") +
            "</button>"
          : "") +
        "</div>";
    }
    root.innerHTML =
      '<div class="panel-heading"><h2 id="telegram-inbox-title">Telegram Inbox</h2>' +
      (state?.connected && !view.confirmDisconnect
        ? '<button class="button button-text" type="button" data-telegram="disconnect"' +
          (working ? " disabled" : "") +
          ">Disconnect</button>"
        : "") +
      "</div>" +
      body +
      alert;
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

  async function refresh(view, announce = false) {
    view.state = await request("status");
    if (announce && view.state.unavailable) {
      view.message = "Telegram is still unavailable. Please try again later.";
    } else if (announce && view.state.pairingLink && !view.state.paired) {
      view.message =
        "No confirmation yet. Use Copy pairing command and send it to the bot, then try Finish pairing again.";
    }
  }

  function mount(root, imported, onReview) {
    if (active?.root === root) return;
    const view = {
      root,
      state: null,
      message: "",
      working: false,
      imported: new Set(imported),
    };
    active = view;

    const check = () =>
      change(view, () => refresh(view, !!view.state?.unavailable));

    root.addEventListener(
      "submit",
      (event) => {
        if (!event.target.matches(".telegram-connection")) return;
        event.preventDefault();
        const tokenInput = event.target.elements["bot-token"];
        const token = tokenInput.value.trim();
        tokenInput.value = "";
        change(view, async () => {
          try {
            view.state = await request("connect", { token });
          } catch (error) {
            await refresh(view).catch(() => {});
            throw error;
          }
        });
      },
      { signal: listeners.signal },
    );

    root.addEventListener(
      "click",
      (event) => {
        const action =
          event.target.closest("[data-telegram]")?.dataset.telegram;
        if (action === "copy" && view.state?.pairingLink) {
          const code = new URL(view.state.pairingLink).searchParams.get(
            "start",
          );
          const result = root.querySelector("[data-copy-result]");
          if (!/^[A-Za-z0-9_-]{43}$/.test(code ?? "")) {
            result.textContent = "Refresh Imports to get a valid command.";
            return;
          }
          const command = "/start " + code;
          const manual = () => {
            if (!result.isConnected) return;
            result.textContent =
              "Copy the entire command and send it to your bot.";
            const input = document.createElement("input");
            input.className = "field-input";
            input.readOnly = true;
            input.setAttribute("aria-label", "Private pairing command");
            input.value = command;
            result.append(input);
            input.focus();
            input.select();
          };
          if (!navigator.clipboard?.writeText) manual();
          else
            navigator.clipboard.writeText(command).then(() => {
              result.textContent =
                "Copied. Send it to your bot, then wait for “Linked to DuitLedger”.";
            }, manual);
        }
        if (action === "remove" && !view.working) {
          const ticket = event.target.closest("[data-ticket]").dataset.ticket;
          const file = pendingFiles(view).find((f) => f.ticket === ticket);
          if (
            !file ||
            !window.confirm(
              "Remove “" +
                file.name +
                "” from DuitLedger’s Telegram Inbox? The Telegram message and saved transactions will stay. Send the PDF again to add it back.",
            )
          )
            return;
          change(view, async () => {
            const result = await request("remove", { ticket });
            if (result.removed !== ticket)
              throw new Error("Could not confirm removal. Refresh your inbox.");
            view.state.files = view.state.files.filter(
              (f) => f.ticket !== ticket,
            );
            view.message = file.name + " removed from Telegram Inbox.";
          });
          return;
        }
        if (action === "status") check();
        if (action === "sync") change(view, () => refresh(view, true));
        if (action === "retry" || action === "renew")
          change(view, async () => {
            view.state = await request(action, {});
          });
        if (action === "disconnect" || action === "cancel") {
          view.confirmDisconnect = action === "disconnect";
          view.message = "";
          render(view);
          root
            .querySelector(
              view.confirmDisconnect
                ? '[data-telegram="cancel"]'
                : '[data-telegram="disconnect"]',
            )
            ?.focus();
        }
        if (action === "confirm" && view.confirmDisconnect)
          change(view, async () => {
            try {
              view.state = await request("disconnect", {
                connectionId: view.state.connectionId,
              });
              if (view.state.connected)
                view.message = "A different bot is now connected.";
              else
                view.message = view.state.cleanupPending
                  ? "Disconnected from DuitLedger. Telegram could not confirm webhook removal. Stop sending files to the old bot. You can connect a new bot."
                  : "Bot disconnected. You can now connect a new bot.";
            } catch (error) {
              await refresh(view).catch(() => {});
              throw error;
            } finally {
              view.confirmDisconnect = false;
            }
          });
        if (action === "review" && view.state?.paired) {
          const files = pendingFiles(view).slice(0, 20);
          if (files.length)
            onReview(
              files.map((file) => ({
                name: file.name,
                size: file.size || 0,
                telegramId: file.id,
                arrayBuffer: () => request("file", { ticket: file.ticket }),
              })),
            );
        }
      },
      { signal: listeners.signal },
    );

    check();
  }

  mount(root, imported, onReview);
  return () => {
    listeners.abort();
    active = null;
  };
}
