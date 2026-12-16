import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string;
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
export function Turnstile({ onToken }: { onToken: (token: string) => void }) {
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
      })
      .catch(error);
    return () => {
      disposed = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [onToken]);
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
