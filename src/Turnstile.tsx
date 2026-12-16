import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Widget;
  }
}
export const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim();
let loading: Promise<Widget> | undefined;
function load() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return (loading ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject();
    script.onerror = () => reject();
    document.head.append(script);
  }));
}
export function Turnstile({
  action,
  attempt,
  onToken,
}: {
  action: "login" | "signup" | "password_reset";
  attempt: number;
  onToken: (token: string) => void;
}) {
  const active = useRef<{ widget: Widget; id: string } | null>(null);
  useEffect(() => {
    const current = active.current;
    if (current) {
      try {
        current.widget.reset(current.id);
      } catch {
        fail(true);
      }
    }
  }, [attempt]);
  const ref = useRef<HTMLDivElement>(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!siteKey) return;
    let disposed = false,
      id: string | undefined;
    const reset = () => {
      if (!disposed) onToken("");
    };
    const error = () => {
      if (!disposed) {
        reset();
        fail(true);
      }
    };
    load()
      .then((widget) => {
        if (!ref.current || disposed) return;
        id = widget.render(ref.current, {
          sitekey: siteKey,
          action,
          "response-field": false,
          size: "flexible",
          callback: (token: string) => {
            if (!disposed) {
              fail(false);
              onToken(token);
            }
          },
          "expired-callback": reset,
          "error-callback": error,
          "timeout-callback": reset,
        });
        active.current = { widget, id };
      })
      .catch(error);
    return () => {
      disposed = true;
      active.current = null;
      if (id) window.turnstile?.remove(id);
    };
  }, [action, onToken]);
  return siteKey ? (
    <div>
      <div ref={ref} />
      {failed && (
        <p className="error-text" role="alert">
          Verification failed. Reload this page to try again.
        </p>
      )}
    </div>
  ) : null;
}
