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

// Only the current Supabase SDK session can authorize a Worker request.
export async function currentSession(request, env) {
  const access = /^Bearer ([^\s]+)$/i.exec(request.headers.get("Authorization") || "")?.[1];
  if (!access || access.length > 8192) return null;
  const { response, payload } = await sb(env, "/auth/v1/user", { access });
  if (response.ok && payload?.id) return { access, user: payload };
  if (response.status >= 500) throw new HttpError("Sign-in service is temporarily unavailable.", 502);
  return null;
}

export function requireSameOrigin(request) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    throw new HttpError("Open this action from DuitLedger.", 403);
  }
}
