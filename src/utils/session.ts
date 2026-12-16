// The deadline must survive reloads and background tab timer throttling.
const timeout = 15 * 60 * 1000;
const deadlineKey = "duitledger.idleDeadline";
const tabKey = "duitledger.tab";
const project = new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split(
  ".",
)[0];
const oldKey = "sb-" + project + "-auth-token";
// The SDK uses its storage key for cross-tab broadcasts. Keep each tab isolated.
const tab = sessionStorage.getItem(tabKey) ?? crypto.randomUUID();
sessionStorage.setItem(tabKey, tab);
export const storageKey = oldKey + "-" + tab;
sessionStorage.removeItem(oldKey);

export function clearSession() {
  for (const suffix of ["", "-user", "-code-verifier"])
    sessionStorage.removeItem(storageKey + suffix);
  sessionStorage.removeItem(deadlineKey);
  sessionStorage.removeItem("duitledger.reset");
}

function expired() {
  const deadline = Number(sessionStorage.getItem(deadlineKey));
  return !Number.isFinite(deadline) || Date.now() >= deadline;
}
if (expired()) clearSession();

export function watchActivity(onExpire: () => void) {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let timer: number;
  function cleanup() {
    listeners.abort();
    window.clearTimeout(timer);
  }
  function check(event?: Event) {
    if (expired()) {
      cleanup();
      onExpire();
      return;
    }
    if (
      event?.isTrusted &&
      ["keydown", "pointerdown", "wheel", "touchstart", "input"].includes(
        event.type,
      )
    ) {
      sessionStorage.setItem(deadlineKey, String(Date.now() + timeout));
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(
      check,
      Math.max(1, Number(sessionStorage.getItem(deadlineKey)) - Date.now()),
    );
  }
  if (!sessionStorage.getItem(deadlineKey))
    sessionStorage.setItem(deadlineKey, String(Date.now() + timeout));
  for (const type of [
    "keydown",
    "pointerdown",
    "wheel",
    "touchstart",
    "input",
    "focus",
    "pageshow",
    "visibilitychange",
  ]) {
    window.addEventListener(type, check, options);
  }
  check();
  return cleanup;
}
