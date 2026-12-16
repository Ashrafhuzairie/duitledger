import {
  PrivacyConsent,
  noticeVersion,
  type NoticeLanguage,
} from "./PrivacyConsent";
import { Guide } from "./Guide";
import { authError } from "./utils/authError";
import { ThemePicker } from "./Theme";
import { Strength } from "./Password";
import { Turnstile, siteKey } from "./Turnstile";
import { useState, useEffect, type FormEvent } from "react";
import { supabase } from "./utils/supabase";
export default function Auth({ notice }: { notice: string }) {
  const signup = location.pathname.replace(/\/$/, "") === "/signup";
  const forgot = location.pathname === "/forgot-password";
  const [captchaToken, setToken] = useState("");
  const [attempt, retry] = useState(0);
  const [password, setPassword] = useState("");
  const title = forgot
    ? "Send reset link"
    : signup
      ? "Create account"
      : "Sign in";
  const [visible, reveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  const [language, setLanguage] = useState<NoticeLanguage>("EN");
  const [accepted, setAccepted] = useState(false);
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
    if (busy || sent) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const credentials = {
      email: String(fields.get("email")).trim(),
      password: String(fields.get("password")),
    };
    if (signup && (!accepted || !fields.has("pdpa")))
      return setMessage(
        language === "BM"
          ? "Persetujuan diperlukan untuk mendaftar."
          : "Consent is required to create an account.",
      );
    if (siteKey && !captchaToken)
      return setMessage("Complete verification first.");
    if (signup && Array.from(credentials.password).length < 12)
      return setMessage("Use at least 12 characters.");
    reveal(false);
    setBusy(true);
    setMessage("");
    try {
      const captcha = captchaToken ? { captchaToken } : {};
      if (forgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(
          credentials.email,
          { redirectTo: location.origin + "/reset-password", ...captcha },
        );
        if (error) throw error;
        setSent(true);
        setMessage(
          "If an account exists, check your inbox for a password reset link.",
        );
        return;
      }
      const { data, error } = signup
        ? await supabase.auth.signUp({
            ...credentials,
            options: {
              ...captcha,
              data: {
                registration_consent: {
                  accepted,
                  version: noticeVersion,
                  language,
                },
              },
              emailRedirectTo: location.origin + "/login",
            },
          })
        : await supabase.auth.signInWithPassword({
            ...credentials,
            options: captcha,
          });
      if (error) throw error;
      if (!data.session && !signup) {
        setMessage("Unable to start a session. Please sign in again.");
      } else if (!data.session) {
        form.reset();
        setPassword("");
        setSent(true);
        setMessage(
          "Check your email for a confirmation link before signing in.",
        );
      }
    } catch (err) {
      setMessage(
        authError(err, forgot ? "reset" : signup ? "signup" : "login"),
      );
    } finally {
      setBusy(false);
      setToken("");
      retry((i) => i + 1);
    }
  }
  return (
    <>
      <div className="app-wash" aria-hidden="true"></div>
      <main className="auth-shell">
        <div className="auth-window">
          <section className="auth-intro" aria-label="DuitLedger">
            <div className="auth-brand-row">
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
              <ThemePicker />
            </div>
            <img src="/wallet.svg" alt="" width="360" height="280" />
            <div className="auth-copy">
              <h2>
                Your money,
                <br />
                in one place.
              </h2>
              <p>
                Import bank, card and Touch ’n Go statements. Track income and
                expenses in ringgit.
              </p>
            </div>
          </section>
          <section className="auth-panel" aria-labelledby="auth-title">
            <header>
              <h1 id="auth-title">
                {forgot
                  ? "Reset password"
                  : signup
                    ? "Create your account"
                    : "Welcome back"}
              </h1>
              <p className="form-hint" id="auth-subtitle">
                {forgot
                  ? "Enter your account email to receive a reset link."
                  : signup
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
              {!forgot && (
                <div className="form-field">
                  <label htmlFor="password">Password</label>
                  <div className="password-box">
                    <input
                      id="password"
                      onChange={(e) => {
                        if (signup) setPassword(e.target.value);
                      }}
                      className="field-input"
                      type={visible ? "text" : "password"}
                      minLength={signup ? 12 : undefined}
                      name="password"
                      autoComplete={
                        signup ? "new-password" : "current-password"
                      }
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
                  {signup ? (
                    <Strength value={password} />
                  ) : (
                    <a className="security-link" href="/forgot-password">
                      Forgot password?
                    </a>
                  )}
                </div>
              )}
              {signup && !sent && (
                <PrivacyConsent
                  language={language}
                  accepted={accepted}
                  busy={busy}
                  onLanguage={setLanguage}
                  onAccept={setAccepted}
                />
              )}
              {!sent && (
                <Turnstile
                  action={
                    forgot ? "password_reset" : signup ? "signup" : "login"
                  }
                  attempt={attempt}
                  onToken={setToken}
                />
              )}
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
                disabled={
                  busy ||
                  sent ||
                  (signup && !accepted) ||
                  (!!siteKey && !captchaToken)
                }
              >
                {busy ? "Please wait…" : title}
              </button>
            </form>
            <p id="switch-prompt">
              {forgot ? (
                <a href="/login">Back to sign in</a>
              ) : signup ? (
                <>
                  Already have an account? <a href="/login">Sign in</a>
                </>
              ) : (
                <>
                  New to DuitLedger? <a href="/signup">Sign up</a>
                </>
              )}
            </p>
            <Guide signedOut />
          </section>
        </div>
      </main>
    </>
  );
}
