const cookieName = "__Host-duitledger-telegram";
const maxFileSize = 20 * 1024 * 1024;
const tokenPattern = /^\d{5,20}:[A-Za-z0-9_-]{20,100}$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

class InboxError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function unbase64url(value) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), character => character.charCodeAt(0));
}

const randomId = length => base64url(crypto.getRandomValues(new Uint8Array(length)));

async function cryptKey(secret) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function seal(kind, value, key) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({
    name: "AES-GCM", iv: nonce, additionalData: textEncoder.encode(kind)
  }, key, textEncoder.encode(JSON.stringify(value)));
  return base64url(nonce) + "." + base64url(new Uint8Array(encrypted));
}

async function unseal(kind, value, key) {
  if (typeof value !== "string" || value.length > 3000) return null;
  try {
    const [nonce, cipher, trailing] = value.split(".");
    if (!nonce || !cipher || trailing !== undefined) return null;
    const decoded = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: unbase64url(nonce), additionalData: textEncoder.encode(kind)
    }, key, unbase64url(cipher));
    return JSON.parse(textDecoder.decode(decoded));
  } catch {
    return null;
  }
}

function cookie(value, maxAge = 10368000) {
  return cookieName + "=" + value + "; Path=/; Max-Age=" + maxAge + "; Secure; HttpOnly; SameSite=Lax";
}

function readCookie(request) {
  return request.headers.get("Cookie")?.split(";").map(entry => entry.trim())
    .find(entry => entry.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
}

function json(data, status = 200, setCookie) {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (setCookie) headers["Set-Cookie"] = setCookie;
  return new Response(JSON.stringify(data), { status, headers });
}

function statusOf(session) {
  return session ? {
    connected: true, paired: Boolean(session.sender), bot: session.bot, connection: session.connection,
    pairingLink: session.sender ? null : "https://t.me/" + session.bot + "?start=" + session.challenge
  } : { connected: false, paired: false };
}

async function telegram(token, method, body = {}) {
  let response;
  try {
    response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000), redirect: "error"
    });
    const data = await response.json();
    if (response.ok && data.ok) return data.result;
  } catch {
    // Provider errors are mapped below without putting URLs or credentials in the response.
  }
  if (response?.status === 401 || response?.status === 404) {
    throw new InboxError("Telegram couldn’t authenticate this bot token. Check it in BotFather.", 422);
  }
  if (response?.status === 409) {
    throw new InboxError("This bot is receiving messages somewhere else. Use a dedicated DuitLedger bot.", 409);
  }
  throw new InboxError("Telegram couldn’t complete the request. Try again in a moment.", 502);
}

async function postBody(request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) {
    throw new InboxError("Use a JSON request.");
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 8192) {
      await reader.cancel();
      throw new InboxError("The request is too large.", 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  try { return JSON.parse(text || "{}") || {}; }
  catch { throw new InboxError("The request couldn’t be read."); }
}

async function connect(owner, token, key) {
  if (typeof token !== "string" || !tokenPattern.test(token)) throw new InboxError("Paste the bot token from BotFather.");
  const bot = await telegram(token, "getMe");
  if (!bot?.is_bot || !/^[A-Za-z0-9_]{5,32}$/.test(bot.username || "")) throw new InboxError("Use a Telegram bot token.");
  const webhook = await telegram(token, "getWebhookInfo");
  if (webhook?.url) throw new InboxError("This bot already has a webhook. Create a dedicated bot for DuitLedger.", 409);
  const session = {
    owner, token, bot: bot.username, connection: randomId(12), cursor: 0,
    challenge: randomId(21), sender: null
  };
  return json(statusOf(session), 200, cookie(await seal("session", session, key)));
}

async function sync(session, key) {
  const payload = await telegram(session.token, "getUpdates", {
    offset: session.cursor, timeout: 0, limit: 100, allowed_updates: ["message"]
  });
  const next = { ...session };
  const files = [];
  let unsupported = 0;
  const updates = Array.isArray(payload) ? payload : [];
  for (const update of updates) {
    if (!Number.isSafeInteger(update.update_id)) continue;
    next.cursor = Math.max(next.cursor, update.update_id + 1);
    const message = update.message;
    const sender = message?.from;
    if (message?.chat?.type !== "private" || !sender || sender.is_bot ||
        !Number.isSafeInteger(sender.id) || sender.id !== message.chat.id) continue;
    if (!next.sender && message.text === "/start " + next.challenge) {
      next.sender = sender.id;
      next.challenge = null;
      continue;
    }
    if (sender.id !== next.sender || !message.document) continue;
    const file = message.document;
    if (!Number.isSafeInteger(message.message_id) || typeof file.file_id !== "string" || file.file_id.length > 600 ||
        typeof file.file_name !== "string" || !/\.pdf$/i.test(file.file_name) ||
        (file.file_size != null && (!Number.isSafeInteger(file.file_size) || file.file_size > maxFileSize))) {
      unsupported++;
      continue;
    }
    const id = next.connection + "-" + message.message_id;
    const received = Number.isSafeInteger(message.date) ? message.date : Math.floor(Date.now() / 1000);
    files.push({
      id, name: file.file_name.slice(0, 180), size: file.file_size ?? null, received,
      ticket: await seal("file", { owner: next.owner, connection: next.connection, file: file.file_id }, key)
    });
  }
  return json({
    ...statusOf(next), files, unsupported, more: updates.length === 100,
    checkpoint: next.cursor === session.cursor ? null : await seal("session", next, key)
  });
}

async function readFile(session, ticket, key) {
  if (!session.sender) throw new InboxError("Pair your Telegram account first.", 403);
  const item = await unseal("file", ticket, key);
  if (item?.owner !== session.owner || item.connection !== session.connection ||
      typeof item.file !== "string") throw new InboxError("This file doesn’t belong to the current inbox.", 403);
  const file = await telegram(session.token, "getFile", { file_id: item.file });
  const path = file?.file_path;
  if (typeof path !== "string" || !path.split("/").every(part =>
    part && part !== "." && part !== ".." && /^[A-Za-z0-9_.-]+$/.test(part))) {
    throw new InboxError("Telegram didn’t return a download for this file.", 502);
  }
  if (file.file_size > maxFileSize) throw new InboxError("This statement exceeds 20 MB.", 413);
  let result;
  try {
    result = await fetch("https://api.telegram.org/file/bot" + session.token + "/" + path, {
      signal: AbortSignal.timeout(20000), redirect: "error"
    });
  } catch {
    throw new InboxError("Telegram couldn’t download this statement. Try Refresh again.", 502);
  }
  if (!result.ok || !result.body) throw new InboxError("Telegram couldn’t download this statement.", 502);
  if (Number(result.headers.get("Content-Length")) > maxFileSize) throw new InboxError("This statement exceeds 20 MB.", 413);
  return new Response(result.body, {
    headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

export async function telegramInbox(request, env, route) {
  const owner = request.headers.get("oai-authenticated-user-id");
  if (!owner) return json({ error: "Sign in to open your Telegram inbox." }, 401);
  if (request.method !== "GET" && (
    request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin
  )) return json({ error: "This request must come from DuitLedger." }, 403);

  if (!env.DUIT_TELEGRAM_KEY) return json({ error: "Telegram connection setup is temporarily unavailable." }, 503);
  try {
    const key = await cryptKey(env.DUIT_TELEGRAM_KEY);
    const saved = await unseal("session", readCookie(request), key);
    const session = saved?.owner === owner ? saved : null;
    if (request.method === "GET") return route === "status" ? json(statusOf(session)) : json({ error: "Route not found." }, 404);
    const body = await postBody(request);
    if (route === "connect") {
      if (session) throw new InboxError("Disconnect the current bot before connecting another one.", 409);
      return await connect(owner, body.token, key);
    }
    if (route === "disconnect") return json(statusOf(null), 200, cookie("", 0));
    if (!session) throw new InboxError("Connect a Telegram bot first.", 409);
    if (route === "sync") return await sync(session, key);
    if (route === "checkpoint") {
      const next = await unseal("session", body.checkpoint, key);
      if (next?.owner !== owner || next.connection !== session.connection || next.token !== session.token ||
          next.cursor < session.cursor || (session.sender && next.sender !== session.sender)) {
        throw new InboxError("The inbox changed in another tab. Refresh and try again.", 409);
      }
      return json(statusOf(next), 200, cookie(body.checkpoint));
    }
    if (route === "file") return await readFile(session, body.ticket, key);
    return json({ error: "Route not found." }, 404);
  } catch (error) {
    return error instanceof InboxError ? json({ error: error.message }, error.status) :
      json({ error: "The Telegram inbox couldn’t complete the request. Try again." }, 500);
  }
}
