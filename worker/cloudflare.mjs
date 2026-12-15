import {
  HttpError, authenticate, body, confirmEmail, currentSession, json, requireSameOrigin, sb, setSession
} from "./supabase.mjs";
import { telegramRoute, telegramWebhook } from "./telegram-cloud.mjs";

const empty = { started: false, entries: [], history: [], rules: {} };
const ruleObject = value => value && typeof value === "object" && !Array.isArray(value);
const validDate = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  new Date(date).toJSON()?.slice(0, 10) === date;

function checkLedger(value) {
  return typeof value?.started === "boolean" && Array.isArray(value.entries) && Array.isArray(value.history) &&
    ruleObject(value.rules) && value.entries.every(item =>
      typeof item?.id === "string" && validDate(item.date) && Number.isSafeInteger(item.cents) &&
      item.cents > 0 && ["expense", "income", "transfer"].includes(item.type) &&
      typeof item.merchant === "string" && typeof item.category === "string" && typeof item.account === "string"
    ) && value.history.every(batch =>
      typeof batch?.name === "string" && typeof batch.source === "string" &&
      validDate(batch.date) && Number.isSafeInteger(batch.count)
    ) && Object.values(value.rules).every(rule => typeof rule === "string");
}

async function ledger(request, env, session) {
  if (request.method === "GET") {
    const { response, payload } = await sb(env, "/rest/v1/ledgers?select=data,revision&limit=1", { access: session.access });
    if (!response.ok || !Array.isArray(payload) || payload.length > 1 ||
        (payload.length && !checkLedger(payload[0]?.data))) {
      throw new HttpError("Your ledger couldn’t be loaded.", 502);
    }
    return json({ data: payload[0]?.data || empty, revision: payload[0]?.revision ?? 0, accountId: session.user.id, email: session.user.email });
  }
  if (request.method !== "PUT") throw new HttpError("Method not allowed.", 405);
  const input = await body(request, 4800000);
  const { revision, data } = input || {};
  if (!Number.isInteger(revision) || revision < 0 || !checkLedger(data)) throw new HttpError("Invalid ledger data.");
  const result = await sb(env, "/rest/v1/rpc/save_own_ledger", {
    method: "POST", access: session.access, data: { expected_revision: revision, next_data: data }
  });
  if (result.response.status === 409 || result.payload?.code === "PT409") {
    throw new HttpError("Your ledger changed in another tab or device. Reload it and try again.", 409);
  }
  if (!result.response.ok || !Number.isInteger(result.payload?.[0]?.revision)) {
    throw new HttpError("Your ledger couldn’t be saved.", 502);
  }
  return json({ revision: result.payload[0].revision });
}

function redirect(path) {
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
}

async function asset(request, env, pathname) {
  const url = new URL(request.url);
  url.pathname = pathname;
  url.search = "";
  const original = await env.ASSETS.fetch(new Request(url, { method: request.method }));
  const response = new Response(original.body, original);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (pathname.endsWith(".html")) {
    response.headers.set("Cache-Control", "no-store");
    if (env.WORKER_VERSION?.id) response.headers.set("X-DuitLedger-Version", env.WORKER_VERSION.id);
  }
  return response;
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    // Local runs and preview Workers need their own explicit Supabase key.
    if (!env.SUPABASE_PUBLISHABLE_KEY && origin === env.DUITLEDGER_ORIGIN &&
        env.SUPABASE_PUBLIC_CLIENT_KEY?.startsWith("sb_publishable_")) {
      env = { ...env, SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLIC_CLIENT_KEY };
    }
    try {
      if (pathname.startsWith("/hooks/telegram/")) return await telegramWebhook(request, env, pathname.slice(16));
      if (pathname === "/auth/confirm") return await confirmEmail(request, env);
      if (["/api/auth/login", "/api/auth/signup", "/api/auth/logout"].includes(pathname)) {
        return await authenticate(request, env, pathname.split("/").at(-1));
      }
      if (pathname.startsWith("/api/")) {
        if (request.method !== "GET") requireSameOrigin(request);
        const session = await currentSession(request, env);
        if (!session) return json({ error: "Sign in to open your ledger." }, 401);
        // An older tab may still hold a different user's import after an account switch.
        const expected = request.headers.get("X-DuitLedger-Account");
        const initialLoad = request.method === "GET" && pathname === "/api/ledger" && expected === null;
        if (!initialLoad && expected !== session.user.id) {
          return setSession(json({ error: "Account changed. Reload DuitLedger." }, 412), session.tokens);
        }
        let result;
        if (pathname === "/api/ledger") result = await ledger(request, env, session);
        else if (pathname.startsWith("/api/telegram/")) {
          result = await telegramRoute(request, env, session.user, pathname.slice(14));
        } else result = json({ error: "Not found." }, 404);
        return setSession(result, session.tokens);
      }
      if (!["GET", "HEAD"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
      if (pathname === "/login/" || pathname === "/signup/") return redirect(pathname.slice(0, -1));
      if (["/login", "/signup", "/auth.html"].includes(pathname)) return await asset(request, env, "/auth.html");
      if (pathname === "/" || pathname === "/index.html") {
        const session = await currentSession(request, env);
        if (!session) return redirect("/login");
        return setSession(await asset(request, env, "/index.html"), session.tokens);
      }
      return await asset(request, env, pathname);
    } catch (error) {
      return error instanceof HttpError ? json({ error: error.message }, error.status) :
        json({ error: "DuitLedger couldn’t complete this request. Try again." }, 500);
    }
  }
};
