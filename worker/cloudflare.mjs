import { annualRates } from "./rates.mjs";
import {
  HttpError,
  body,
  currentSession,
  json,
  requireSameOrigin,
  sb,
} from "./supabase.mjs";
import { telegramRoute, telegramWebhook } from "./telegram-cloud.mjs";

const empty = { started: false, entries: [], history: [], rules: {} };
const ruleObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const validDate = (date) =>
  typeof date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  new Date(date).toJSON()?.slice(0, 10) === date;

function checkLedger(value) {
  return (
    typeof value?.started === "boolean" &&
    Array.isArray(value.entries) &&
    Array.isArray(value.history) &&
    ruleObject(value.rules) &&
    value.entries.every(
      (item) =>
        typeof item?.id === "string" &&
        validDate(item.date) &&
        Number.isSafeInteger(item.cents) &&
        item.cents > 0 &&
        ["expense", "income", "transfer"].includes(item.type) &&
        typeof item.merchant === "string" &&
        typeof item.category === "string" &&
        typeof item.account === "string",
    ) &&
    value.history.every(
      (batch) =>
        typeof batch?.name === "string" &&
        typeof batch.source === "string" &&
        validDate(batch.date) &&
        Number.isSafeInteger(batch.count),
    ) &&
    Object.values(value.rules).every((rule) => typeof rule === "string")
  );
}

async function ledger(request, env, session) {
  if (request.method === "GET") {
    const { response, payload } = await sb(
      env,
      "/rest/v1/ledgers?select=data,revision&limit=1&user_id=eq." +
        encodeURIComponent(session.user.id),
      { access: session.access },
    );
    if (
      !response.ok ||
      !Array.isArray(payload) ||
      payload.length > 1 ||
      (payload.length && !checkLedger(payload[0]?.data))
    ) {
      throw new HttpError("Your ledger couldn’t be loaded.", 502);
    }
    return json({
      data: payload[0]?.data || empty,
      revision: payload[0]?.revision ?? 0,
      accountId: session.user.id,
      email: session.user.email,
    });
  }
  if (request.method !== "PUT") throw new HttpError("Method not allowed.", 405);
  const input = await body(request, 4800000);
  const { revision, data } = input || {};
  if (!Number.isInteger(revision) || revision < 0 || !checkLedger(data))
    throw new HttpError("Invalid ledger data.");
  const result = await sb(env, "/rest/v1/rpc/save_own_ledger", {
    method: "POST",
    access: session.access,
    data: { expected_revision: revision, next_data: data },
  });
  if (result.response.status === 409 || result.payload?.code === "PT409") {
    throw new HttpError(
      "Your ledger changed in another tab or device. Reload it and try again.",
      409,
    );
  }
  if (!result.response.ok || !Number.isInteger(result.payload?.[0]?.revision)) {
    throw new HttpError("Your ledger couldn’t be saved.", 502);
  }
  return json({ revision: result.payload[0].revision });
}

function redirect(path) {
  return new Response(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "no-store" },
  });
}

async function asset(request, env, pathname) {
  const url = new URL(request.url);
  url.pathname = pathname;
  url.search = "";
  const original = await env.ASSETS.fetch(
    new Request(url, { method: request.method }),
  );
  const response = new Response(original.body, original);
  if (pathname.endsWith(".html")) {
    response.headers.set("Cache-Control", "no-store");
    if (env.WORKER_VERSION?.id)
      response.headers.set("X-DuitLedger-Version", env.WORKER_VERSION.id);
  }
  return response;
}

async function route(request, env) {
  const { pathname, origin } = new URL(request.url);
  // Local runs and preview Workers need their own explicit Supabase key.
  if (
    !env.SUPABASE_PUBLISHABLE_KEY &&
    origin === env.DUITLEDGER_ORIGIN &&
    env.SUPABASE_PUBLIC_CLIENT_KEY?.startsWith("sb_publishable_")
  ) {
    env = { ...env, SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLIC_CLIENT_KEY };
  }
  try {
    if (pathname.startsWith("/hooks/telegram/"))
      return await telegramWebhook(request, env, pathname.slice(16));
    if (pathname.startsWith("/api/auth/"))
      return json({ error: "Reload DuitLedger to sign in." }, 410);
    if (pathname.startsWith("/api/")) {
      if (request.method !== "GET") requireSameOrigin(request);
      const session = await currentSession(request, env);
      if (!session) return json({ error: "Sign in to open your ledger." }, 401);
      // An older tab may still hold a different user's import after an account switch.
      const expected = request.headers.get("X-DuitLedger-Account");
      const initialLoad =
        request.method === "GET" &&
        pathname === "/api/ledger" &&
        expected === null;
      if (!initialLoad && expected !== session.user.id) {
        return json({ error: "Account changed. Reload DuitLedger." }, 412);
      }
      const state = await sb(env, "/rest/v1/rpc/duitledger_security_state", {
        access: session.access,
        method: "POST",
        data: {},
      });
      if (!state.response.ok)
        return json({ error: "Unable to verify your session." }, 503);
      if (state.payload === "challenge")
        return json({ error: "Verify your authenticator code first." }, 403);
      if (!["verified", "password"].includes(state.payload))
        return json({ error: "Sign in again." }, 401);
      if (request.method === "GET" && pathname.startsWith("/api/rates/"))
        return annualRates(pathname.slice(11));
      let result;
      if (pathname === "/api/ledger")
        result = await ledger(request, env, session);
      else if (pathname.startsWith("/api/telegram/")) {
        if (
          env.TELEGRAM_LIMIT &&
          !(await env.TELEGRAM_LIMIT.limit({ key: session.user.id })).success
        ) {
          const limited = json(
            { error: "Too many Telegram requests. Try again in a minute." },
            429,
          );
          limited.headers.set("Retry-After", "60");
          return limited;
        }
        result = await telegramRoute(
          request,
          env,
          session.user,
          pathname.slice(14),
        );
      } else result = json({ error: "Not found." }, 404);
      return result;
    }
    if (!["GET", "HEAD"].includes(request.method))
      return json({ error: "Method not allowed." }, 405);
    if (pathname === "/login/" || pathname === "/signup/")
      return redirect(pathname.slice(0, -1));
    if (
      [
        "/",
        "/index.html",
        "/login",
        "/signup",
        "/auth.html",
        "/auth/confirm",
        "/forgot-password",
        "/reset-password",
      ].includes(pathname)
    ) {
      return await asset(request, env, "/index.html");
    }
    return await asset(request, env, pathname);
  } catch (error) {
    return error instanceof HttpError
      ? json({ error: error.message }, error.status)
      : json(
          { error: "DuitLedger couldn’t complete this request. Try again." },
          500,
        );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const response = await route(request, env);
    const h = response.headers;
    h.set("X-Content-Type-Options", "nosniff");
    h.set("X-Frame-Options", "DENY");
    h.set("Referrer-Policy", "no-referrer");
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    h.set(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()",
    );
    if (url.protocol === "https:")
      h.set("Strict-Transport-Security", "max-age=31536000");
    // The built HTML also restricts script sources and the exact Supabase host.
    h.set(
      "Content-Security-Policy",
      "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-src https://challenges.cloudflare.com",
    );
    if (url.pathname === "/spreadsheet/read-worker.js")
      h.set(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'",
      );
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/hooks/") ||
      h.get("Cache-Control") === "no-store"
    ) {
      h.set("Cache-Control", "private, no-store");
    }
    if (request.headers.get("Cookie")?.includes("__Host-duitledger-")) {
      for (const name of ["access", "refresh"])
        h.append(
          "Set-Cookie",
          "__Host-duitledger-" +
            name +
            "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict",
        );
      h.set("Cache-Control", "private, no-store");
    }
    return response;
  },
};
