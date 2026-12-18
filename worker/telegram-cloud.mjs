import { body, HttpError, json, sb } from "./supabase.mjs";

const maxFileSize = 20 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const base64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const bytes = value => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), x => x.charCodeAt(0));

const validKey = env => /^[a-f0-9]{64}$/i.test(env.TELEGRAM_ENCRYPTION_KEY || "");

function secret(env) {
  if (!validKey(env)) {
    throw new HttpError("Telegram encryption setup is incomplete.", 503);
  }
  return env.TELEGRAM_ENCRYPTION_KEY;
}

async function key(env, usage) {
  const raw = await crypto.subtle.digest("SHA-256", encoder.encode(usage + ":" + secret(env)));
  if (usage === "encrypt") return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

async function signature(env, value) {
  return base64(new Uint8Array(await crypto.subtle.sign("HMAC", await key(env, "sign"), encoder.encode(value))));
}

async function hash(value) {
  return base64(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

function sameText(first, second) {
  if (typeof first !== "string" || first.length !== second.length) return false;
  let difference = 0;
  for (let i = 0; i < second.length; i++) difference |= first.charCodeAt(i) ^ second.charCodeAt(i);
  return difference === 0;
}

async function seal(env, id, token) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const result = await crypto.subtle.encrypt({
    name: "AES-GCM", iv: nonce, additionalData: encoder.encode(id)
  }, await key(env, "encrypt"), encoder.encode(token));
  return base64(nonce) + "." + base64(new Uint8Array(result));
}

async function unseal(env, connection) {
  const [nonce, token] = connection.encrypted_token.split(".");
  const result = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: bytes(nonce), additionalData: encoder.encode(connection.id)
  }, await key(env, "encrypt"), bytes(token));
  return decoder.decode(result);
}

async function tg(token, method, data = {}) {
  let response;
  try {
    response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      signal: AbortSignal.timeout(12000), redirect: "manual"
    });
    const result = await response.json();
    if (response.ok && result.ok) return result.result;
  } catch {
    // Provider errors and token-bearing URLs stay out of the user response.
  }
  throw new HttpError(response?.status === 401 ? "Check the bot token from BotFather." : "Telegram couldn’t complete the request. Try again.", response?.status === 401 ? 422 : 502);
}

async function db(env, table, query = "", options = {}) {
  const result = await sb(env, "/rest/v1/" + table + query, { ...options, admin: true });
  if (!result.response.ok) throw new HttpError(result.response.status === 409 ?
    "This bot is already linked. Create a dedicated bot for this account." : "Telegram Inbox storage is temporarily unavailable.",
    result.response.status === 409 ? 409 : 502);
  return result.payload;
}

const by = (field, value) => field + "=eq." + encodeURIComponent(value);
const lookup = async (env, field, value) => (await db(env, "telegram_connections", "?" + by(field, value)))?.[0];
const pairingCode = (env, id, expires) => signature(env, "pair:" + id + ":" + new Date(expires).getTime());
const webhookSecret = (env, id) => signature(env, "webhook:" + id);

function callback(request, id) {
  const origin = new URL(request.url).origin;
  if (!origin.startsWith("https://")) throw new HttpError("Deploy the Worker at an HTTPS address to connect Telegram.", 409);
  return origin + "/hooks/telegram/" + id;
}

async function view(env, connection) {
  if (!connection) return { connected: false, paired: false, files: [] };
  const paired = Boolean(connection.telegram_user_id);
  const files = paired ? await db(env, "telegram_documents", "?" + by("connection_id", connection.id) +
    "&select=id,file_name,file_size,received_at&order=received_at.desc&limit=100") : [];
  const canPair = connection.webhook_ready && !paired && Date.parse(connection.pairing_expires_at) > Date.now();
  return {
    connected: true, connectionId: connection.id, paired, ready: connection.webhook_ready, bot: connection.bot_username,
    pairingLink: canPair ? "https://t.me/" + connection.bot_username + "?start=" +
      await pairingCode(env, connection.id, connection.pairing_expires_at) : null,
    files: files.map(row => ({ id: row.id, ticket: row.id, name: row.file_name,
      size: row.file_size, received: Date.parse(row.received_at) / 1000 }))
  };
}

async function subscribe(request, env, connection, token) {
  await tg(token, "setWebhook", {
    url: callback(request, connection.id), secret_token: await webhookSecret(env, connection.id),
    allowed_updates: ["message"], max_connections: 5
  });
  await db(env, "telegram_connections", "?" + by("id", connection.id), {
    method: "PATCH", data: { webhook_ready: true }
  });
  return view(env, { ...connection, webhook_ready: true });
}

// Enforce the limit even when upstream omits Content-Length. Never forward
// an arbitrary document body to the browser as an inline PDF.
export async function checkedPdf(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    if (Number(response.headers.get("Content-Length")) > maxFileSize)
      throw new HttpError("The statement exceeds 20 MB.", 413);
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxFileSize) throw new HttpError("The statement exceeds 20 MB.", 413);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const file = new Blob(chunks,{type:"application/pdf"});
  if (await file.slice(0,5).text() !== "%PDF-") throw new HttpError("Choose a PDF statement.",422);
  return file;
}

export async function telegramRoute(request, env, user, action) {
  if (!["GET", "POST"].includes(request.method) || (request.method === "GET" && action !== "status")) {
    throw new HttpError("Method not allowed.", 405);
  }
  if (env.DUITLEDGER_ORIGIN && new URL(request.url).origin !== env.DUITLEDGER_ORIGIN)
    throw new HttpError("Use the configured DuitLedger site for Telegram.", 403);
  const setup = [];
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) setup.push("storage");
  if (!validKey(env)) setup.push(env.TELEGRAM_ENCRYPTION_KEY ? "format" : "encryption");
  if (setup.length) {
    if (action === "status") return json({ unavailable: true, setup, files: [] });
    throw new HttpError("Telegram Inbox is not configured yet.", 503);
  }
  const connection = await lookup(env, "user_id", user.id);
  if (action === "status" || action === "sync") return json(await view(env, connection));
  if (action === "connect") {
    if (connection) throw new HttpError("Disconnect the existing bot first.", 409);
    const { token } = await body(request);
    if (typeof token !== "string" || !/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(token)) {
      throw new HttpError("Paste the token for a dedicated Telegram bot.");
    }
    const bot = await tg(token, "getMe");
    const webhook = await tg(token, "getWebhookInfo");
    if (!bot?.is_bot || !Number.isSafeInteger(bot.id) || !/^[A-Za-z0-9_]{5,32}$/.test(bot.username)) {
      throw new HttpError("Use a bot token from BotFather.");
    }
    if (webhook?.url) throw new HttpError("This bot already has a webhook. Create a dedicated bot for DuitLedger.", 409);
    const id = crypto.randomUUID();
    callback(request, id);
    const expires = new Date(Date.now() + 30 * 60000).toISOString();
    const [created] = await db(env, "telegram_connections", "", {
      method: "POST", prefer: "return=representation", data: {
        id, user_id: user.id, bot_id: bot.id, bot_username: bot.username,
        encrypted_token: await seal(env, id, token),
        pairing_expires_at: expires, pairing_hash: await hash(await pairingCode(env, id, expires))
      }
    });
    return json(await subscribe(request, env, created, token));
  }
  if (action === "disconnect") {
    if (!connection) return json(await view(env, null));
    const target = await body(request);
    if (target?.connectionId !== connection.id) {
      throw new HttpError("The bot connection changed. Refresh Imports and check the bot before disconnecting.", 409);
    }
    // A revoked bot token or rotated encryption key must not lock the account.
    let cleanupPending = false;
    try {
      const token = await unseal(env, connection);
      const webhook = await tg(token, "getWebhookInfo");
      if (webhook?.url === callback(request, connection.id)) {
        await tg(token, "deleteWebhook");
      }
    } catch {
      cleanupPending = true;
    }
    await db(env, "telegram_connections", "?" + by("id", connection.id) + "&" + by("user_id", user.id), {
      method: "DELETE"
    });
    const current = await lookup(env, "user_id", user.id);
    if (current?.id === connection.id) throw new HttpError("The bot is still connected. Try disconnecting again.", 503);
    return json({ ...await view(env, current), cleanupPending });
  }
  if (!connection) throw new HttpError("Connect a Telegram bot first.", 409);
  if (action === "retry") return json(await subscribe(request, env, connection, await unseal(env, connection)));
  if (action === "renew") {
    if (connection.telegram_user_id) return json(await view(env, connection));
    const expires = new Date(Date.now() + 30 * 60000).toISOString();
    await db(env, "telegram_connections", "?" + by("id", connection.id) + "&telegram_user_id=is.null", {
      method: "PATCH", data: { pairing_expires_at: expires, pairing_hash: await hash(await pairingCode(env, connection.id, expires)) }
    });
    return json(await view(env, await lookup(env, "id", connection.id)));
  }
  if (action === "file" || action === "remove") {
    const { ticket } = await body(request);
    if (typeof ticket !== "string" || !uuid.test(ticket) || !connection.telegram_user_id) {
      throw new HttpError("Statement not found.", 404);
    }
    const filter = "?" + by("id", ticket) + "&" + by("connection_id", connection.id);
    if (action === "remove") {
      const deleted = await db(env, "telegram_documents", filter + "&select=id", {
        method: "DELETE", prefer: "return=representation"
      });
      if (!deleted?.length) throw new HttpError("Statement not found. Refresh your inbox.", 404);
      return json({ removed: ticket });
    }
    const [row] = await db(env, "telegram_documents", filter);
    if (!row) throw new HttpError("Statement not found.", 404);
    const token = await unseal(env, connection);
    const file = await tg(token, "getFile", { file_id: row.file_id });
    if (file.file_size > maxFileSize || typeof file.file_path !== "string" || !file.file_path.split("/").every(part =>
      part && part !== "." && part !== ".." && /^[A-Za-z0-9_.-]+$/.test(part))) {
      throw new HttpError("This PDF is unavailable or exceeds 20 MB.", 422);
    }
    const response = await fetch("https://api.telegram.org/file/bot" + token + "/" + file.file_path, {
      signal: AbortSignal.timeout(20000), redirect: "manual"
    });
    if (!response.ok || !response.body) throw new HttpError("The statement couldn’t be downloaded. Try again.", 502);
    const pdf = await checkedPdf(response);
    return new Response(pdf, {
      headers: { "Content-Disposition": "attachment; filename=statement.pdf", "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
    });
  }
  throw new HttpError("Not found.", 404);
}

export async function telegramWebhook(request, env, id) {
  if (request.method !== "POST" || !uuid.test(id) ||
      !sameText(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), await webhookSecret(env, id))) {
    throw new HttpError("Not found.", 404);
  }
  const connection = await lookup(env, "id", id);
  if (!connection) throw new HttpError("Not found.", 404);
  const { message } = await body(request, 65536);
  const sender = message?.from;
  if (!sender || sender.is_bot || message.chat?.type !== "private" ||
      !Number.isSafeInteger(sender.id) || sender.id !== message.chat.id) return json({ ok: true });

  const reply = text => json({ method: "sendMessage", chat_id: sender.id, text });
  const start = message.text?.trim().match(/^\/start(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/i);
  if (start?.[1] && start[1].toLowerCase() !== connection.bot_username.toLowerCase()) return json({ok:true});
  const linkedText = "Linked to DuitLedger. Send your statement PDFs here.";
  if (!connection.telegram_user_id) {
    if (!start) return json({ ok: true });
    const code = start[2];
    if (!(Date.parse(connection.pairing_expires_at) > Date.now())) {
      return reply("This link expired. In DuitLedger, go to Imports → Telegram Inbox and create a new pairing link.");
    }
    if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code) || !sameText(await hash(code), connection.pairing_hash)) {
      return reply("Pairing needs a valid code. In DuitLedger, go to Imports → Telegram Inbox, tap Copy pairing command and send the entire command here.");
    }
    const linked = await db(env, "telegram_connections", "?" + by("id", id) + "&telegram_user_id=is.null&" + by("pairing_hash",connection.pairing_hash) + "&pairing_expires_at=gt.now", {
      method: "PATCH", prefer: "return=representation", data: { telegram_user_id: sender.id }
    });
    return linked?.length ? reply(linkedText) : reply("Pairing changed. Refresh Telegram Inbox in DuitLedger to check the latest status.");
  }
  if (Number(connection.telegram_user_id) !== sender.id) return json({ ok: true });
  if (start) return reply(linkedText);
  const file = message.document;
  if (!file || !Number.isSafeInteger(message.message_id)) return json({ ok: true });
  if (typeof file.file_name !== "string" || !/\.pdf$/i.test(file.file_name) ||
      typeof file.file_id !== "string" || file.file_id.length > 600 ||
      (file.file_size != null && (!Number.isSafeInteger(file.file_size) || file.file_size > maxFileSize))) {
    return json({ method: "sendMessage", chat_id: sender.id, text: "Send a PDF as a document, up to 20 MB." });
  }
  const added = await db(env, "telegram_documents", "?on_conflict=connection_id,message_id", {
    method: "POST", prefer: "resolution=ignore-duplicates,return=representation", data: {
      connection_id: id, message_id: message.message_id, file_id: file.file_id,
      file_name: file.file_name.slice(0, 180), file_size: file.file_size ?? null
    }
  });
  return added?.length ? json({ method: "sendMessage", chat_id: sender.id,
    text: "Statement received. Review it in DuitLedger: " + new URL(request.url).origin + "/#imports" }) : json({ ok: true });
}
