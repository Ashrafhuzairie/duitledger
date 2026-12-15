import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { storage: sessionStorage } },
);

export async function accountFetch(
  path: string,
  method: string,
  data?: unknown,
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Sign in again to use Telegram.");
  return fetch(path, {
    method,
    credentials: "omit",
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "X-DuitLedger-Account": session.user.id,
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: JSON.stringify(data),
  });
}
