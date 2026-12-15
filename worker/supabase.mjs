export class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function json(payload, status = 200) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export async function body(request, maxBytes = 8192) {
  const reader = request.body?.getReader();
  if (!reader || !request.headers.get("Content-Type")?.startsWith("application/json")) {
    throw new HttpError("Expected JSON.");
  }
  const decoder = new TextDecoder();
  let count = 0;
  let text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    count += value.byteLength;
    if (count > maxBytes) {
      await reader.cancel();
      throw new HttpError("This request exceeds the size limit.", 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode()); }
  catch { throw new HttpError("Invalid JSON."); }
}

export async function sb(env, path, { method = "GET", data, access, admin = false, prefer } = {}) {
  const key = admin ? env.SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_PUBLISHABLE_KEY;
  if (!env.SUPABASE_URL || !key) throw new HttpError("Supabase setup is incomplete.", 503);
  const root = new URL(env.SUPABASE_URL);
  if (root.protocol !== "https:" && root.hostname !== "localhost" && root.hostname !== "127.0.0.1") {
    throw new HttpError("Supabase requires an HTTPS project URL.", 503);
  }
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (access) headers.Authorization = "Bearer " + access;
  // Legacy service_role keys are JWTs. New secret keys authenticate via apikey.
  if (admin && key.split(".").length === 3) headers.Authorization = "Bearer " + key;
  if (prefer) headers.Prefer = prefer;

  let response;
  try {
    response = await fetch(new URL(path, root), {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(15000), redirect: "manual"
    });
  } catch (error) {
    // Never log credentials, URLs, request bodies or provider error messages.
    const reason = ["TypeError", "TimeoutError", "AbortError"].includes(error?.name) ? error.name : "NetworkError";
    console.error("Supabase request failed", { reason, version: env.WORKER_VERSION?.id });
    throw new HttpError("Supabase is temporarily unreachable.", 502);
  }
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  return { response, payload };
}

const accessCookie = "__Host-duitledger-access";
const refreshCookie = "__Host-duitledger-refresh";

function getCookie(request, name) {
  return request.headers.get("Cookie")?.split(";").map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(name + "="))?.slice(name.length + 1);
}

function setCookie(response, name, value, maxAge) {
  response.headers.append("Set-Cookie", name + "=" + value + "; Path=/; Max-Age=" + maxAge + "; Secure; HttpOnly; SameSite=Lax");
}

export function setSession(response, tokens) {
  if (tokens?.access_token && tokens.refresh_token) {
    setCookie(response, accessCookie, tokens.access_token, Math.min(tokens.expires_in || 3600, 3600));
    setCookie(response, refreshCookie, tokens.refresh_token, 60 * 60 * 24 * 30);
  }
  return response;
}

export async function currentSession(request, env) {
  const authorization = request.headers.get("Authorization");
  const access = authorization === null ? getCookie(request, accessCookie) :
    /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];
  if (access) {
    const { response, payload } = await sb(env, "/auth/v1/user", { access });
    if (response.ok && payload?.id) return { access, user: payload };
    if (response.status >= 500) throw new HttpError("Sign-in service is temporarily unavailable.", 502);
  }
  if (authorization !== null) return null;
  const refresh = getCookie(request, refreshCookie);
  if (!refresh) return null;
  const { response, payload } = await sb(env, "/auth/v1/token?grant_type=refresh_token", {
    method: "POST", data: { refresh_token: refresh }
  });
  if (!response.ok || !payload?.user?.id || !payload.access_token) return null;
  return { access: payload.access_token, user: payload.user, tokens: payload };
}

export function requireSameOrigin(request) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    throw new HttpError("Open this action from DuitLedger.", 403);
  }
}

export async function authenticate(request, env, route) {
  if (request.method !== "POST") throw new HttpError("Method not allowed.", 405);
  requireSameOrigin(request);
  if (route === "logout") {
    const access = getCookie(request, accessCookie);
    if (access) await sb(env, "/auth/v1/logout?scope=local", { method: "POST", access }).catch(() => {});
    const result = json({ signedOut: true });
    setCookie(result, accessCookie, "", 0);
    setCookie(result, refreshCookie, "", 0);
    return result;
  }

  const input = await body(request);
  const email = typeof input?.email === "string" ? input.email.trim() : "";
  const password = typeof input?.password === "string" ? input.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length > 1024 ||
      (route === "signup" ? password.length < 8 : !password)) {
    throw new HttpError("Enter an email address and a valid password.");
  }
  const endpoint = route === "signup" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
  const { response, payload } = await sb(env, endpoint, { method: "POST", data: { email, password } });
  if (!response.ok) {
    const message = response.status === 429 ? "Too many attempts. Try again in a few minutes." :
      response.status >= 500 ? "The sign-in service is temporarily unavailable." :
        route === "signup" ? "Signup could not be completed. Check the email address and password." :
          payload?.error_code === "email_not_confirmed" ? "Confirm your email before signing in." : "Check your email and password.";
    throw new HttpError(message, response.status === 429 ? 429 : response.status >= 500 ? 502 : 401);
  }
  return setSession(json({ checkEmail: !payload?.access_token }), payload);
}

export async function confirmEmail(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token_hash");
  if (request.method !== "GET" || !token || token.length > 512 || url.searchParams.get("type") !== "email") {
    return new Response(null, { status: 303, headers: { Location: "/login?confirmation=invalid", "Referrer-Policy": "no-referrer" } });
  }
  const { response, payload } = await sb(env, "/auth/v1/verify", {
    method: "POST", data: { token_hash: token, type: "email" }
  });
  const result = new Response(null, {
    status: 303,
    headers: { Location: response.ok && payload?.access_token ? "/" : "/login?confirmation=invalid", "Referrer-Policy": "no-referrer" }
  });
  return setSession(result, response.ok ? payload : null);
}
