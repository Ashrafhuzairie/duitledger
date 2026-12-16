import { createClient } from "@supabase/supabase-js";

import { clearSession, storageKey } from "./session";
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: { storage: sessionStorage, storageKey },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
        }),
    },
  },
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
    redirect: "error",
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

// Hide the ledger immediately, including when the network is offline.
export async function endSession(idle = false) {
  document.getElementById("root")!.hidden = true;
  const leave = () => {
    clearSession();
    location.replace(idle ? "/login?timeout=1" : "/login");
  };
  const timer = window.setTimeout(leave, 4000);
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Remote revocation is best effort. Always clear this browser session.
  } finally {
    clearTimeout(timer);
    leave();
  }
}
