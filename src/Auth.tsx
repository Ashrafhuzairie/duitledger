import { useState, useEffect, type FormEvent } from "react";
import { supabase } from "./utils/supabase";
export default function Auth({ notice }: { notice: string }) {
  const signup = location.pathname.replace(/\/$/, "") === "/signup";
  const title = signup ? "Create account" : "Sign in";
  const [visible, reveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    document.title = title + " · DuitLedger";
    const mask = () => reveal(false);
    window.addEventListener("blur", mask);
    return () => window.removeEventListener("blur", mask);
  }, [title]);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => reveal(false), 10000);
    return () => clearTimeout(timer);
  }, [visible]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const credentials = {
      email: String(fields.get("email")).trim(),
      password: String(fields.get("password")),
    };
    reveal(false);
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = signup
        ? await supabase.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: location.origin + "/login" },
          })
        : await supabase.auth.signInWithPassword(credentials);
      if (error) throw error;
      if (!data.session) {
        form.reset();
        setSent(true);
        setMessage(
          "Check your email for a confirmation link before signing in.",
        );
      }
    } catch (err) {
      setMessage(
        err instanceof Error && "status" in err && err.status === 429
          ? "Too many attempts. Please wait a few minutes."
          : err instanceof Error &&
              "status" in err &&
              Number(err.status) >= 400 &&
              Number(err.status) < 500
            ? signup
              ? "Check your email and password. If you already have an account, sign in."
              : "Check your email, password and email confirmation."
            : "Unable to reach Supabase. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="app-wash" aria-hidden="true"></div>
      <main className="auth-shell">
        <div className="auth-window">
          <section className="auth-intro" aria-label="DuitLedger">
            <div className="brand">
              <span className="brand-mark" aria-hidden="true">
                <span></span>
                <span></span>
                <span></span>
              </span>
              <span>
                Duit<span className="brand-accent">Ledger</span>
              </span>
            </div>
            <img src="/wallet.svg" alt="" width="360" height="280" />
            <div className="auth-copy">
              <h2>
                Your spending,
                <br />
                in one place.
              </h2>
              <p>
                Import bank, card and Touch ’n Go statements. See where your
                ringgit goes.
              </p>
            </div>
          </section>
          <section className="auth-panel" aria-labelledby="auth-title">
            <header>
              <h1 id="auth-title">
                {signup ? "Create your account" : "Welcome back"}
              </h1>
              <p className="form-hint" id="auth-subtitle">
                {signup
                  ? "Start with an empty, private ledger."
                  : "Sign in to your DuitLedger account."}
              </p>
            </header>
            <form
              className="form-grid"
              id="auth-form"
              method="post"
              onSubmit={submit}
            >
              <label className="form-field">
                Email address
                <input
                  className="field-input"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  maxLength={254}
                />
              </label>
              <div className="form-field">
                <label htmlFor="password">Password</label>
                <div className="password-box">
                  <input
                    id="password"
                    className="field-input"
                    type={visible ? "text" : "password"}
                    minLength={signup ? 12 : undefined}
                    name="password"
                    autoComplete={signup ? "new-password" : "current-password"}
                    required
                    maxLength={1024}
                  />
                  <button
                    type="button"
                    id="reveal-password"
                    aria-controls="password"
                    onClick={() => reveal(!visible)}
                    aria-label={visible ? "Hide password" : "Show password"}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M2 12Q6 5 12 5T22 12Q18 19 12 19T2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      {!visible && <path id="eye-line" d="M4 4L20 20" />}
                    </svg>
                  </button>
                </div>
                <p className="form-hint" id="password-help" hidden={!signup}>
                  Use a unique password with at least 12 characters.
                </p>
              </div>
              <p
                id="auth-message"
                className={sent ? "form-hint" : "error-text"}
                role="alert"
                hidden={!message}
              >
                {message}
              </p>
              <button
                className="button button-primary"
                type="submit"
                id="auth-submit"
                disabled={busy || sent}
              >
                {busy ? "Please wait…" : title}
              </button>
            </form>
            <p id="switch-prompt">
              {signup ? (
                <>
                  Already have an account? <a href="/login">Sign in</a>
                </>
              ) : (
                <>
                  New to DuitLedger? <a href="/signup">Sign up</a>
                </>
              )}
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
