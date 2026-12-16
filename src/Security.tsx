import { useState, useEffect, type FormEvent, type ReactNode } from "react";
import { supabase, endSession } from "./utils/supabase";
import { PasswordForm } from "./Password";

type Factor = { id: string; friendly_name?: string };
type Setup = { id: string; qr: string; secret: string };
function useFactors() {
  const [factors, set] = useState<Factor[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.auth.mfa
      .listFactors()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) fail(true);
        else set(data.totp);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  return { factors, failed };
}
function Verify({ factors, after }: { factors: Factor[]; after: () => void }) {
  const [id, choose] = useState(factors[0]?.id);
  const [error, show] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code"));
    setBusy(true);
    show("");
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: id,
        code,
      });
      if (error) throw error;
      after();
    } catch {
      form.reset();
      show(
        "Couldn’t verify this code. Check the selected authenticator and try a fresh code.",
      );
      setBusy(false);
    }
  }
  return (
    <form method="post" className="form-grid" onSubmit={submit}>
      {factors.length > 1 && (
        <label className="form-field">
          Authenticator
          <select
            className="select-field"
            value={id}
            onChange={(e) => choose(e.target.value)}
          >
            {factors.map((f, i) => (
              <option key={f.id} value={f.id}>
                {f.friendly_name || "Authenticator " + (i + 1)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="form-field">
        Six-digit code
        <input
          autoComplete="one-time-code"
          name="code"
          inputMode="numeric"
          className="field-input code-input"
          pattern="[0-9]{6}"
          maxLength={6}
          placeholder="000000"
          required
        />
      </label>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <button className="button button-primary" disabled={busy}>
        {busy ? "Verifying…" : "Verify code"}
      </button>
    </form>
  );
}
export function SecurityShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-shell">
      <section className="panel security-shell">
        <span className="security-tag">DuitLedger</span>
        <h1>{title}</h1>
        {children}
        <button
          className="button button-outline"
          onClick={() => void endSession()}
        >
          Sign out
        </button>
      </section>
    </main>
  );
}
export function Challenge({ complete }: { complete: () => void }) {
  const { factors, failed } = useFactors();
  return (
    <SecurityShell title="Verify your sign-in">
      {failed || factors?.length === 0 ? (
        <>
          <p role="alert">No available authenticator could be loaded.</p>
          <button
            className="button button-primary"
            onClick={() => location.reload()}
          >
            Try again
          </button>
        </>
      ) : factors ? (
        <>
          <p className="form-hint">
            Open your authenticator app and enter the code for DuitLedger.
          </p>
          <Verify factors={factors} after={complete} />
          <p className="form-hint">
            Lost your phone? Use a previously linked backup authenticator. Email
            resets keep two-factor authentication enabled.
          </p>
        </>
      ) : (
        <p>Checking authenticators…</p>
      )}
    </SecurityShell>
  );
}
function Authenticators() {
  const { factors, failed } = useFactors();
  const [setup, setSetup] = useState<Setup>();
  const [message, show] = useState(""),
    [busy, setBusy] = useState(false);
  const [removing, remove] = useState<string>();
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    show("");
    try {
      await operation();
    } catch {
      show("Couldn’t update authenticators. Sign in again and retry.");
    } finally {
      setBusy(false);
    }
  }
  async function enroll() {
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      issuer: "DuitLedger",
      friendlyName: "Authenticator " + crypto.randomUUID().slice(0, 6),
    });
    if (error) throw error;
    const svg = data.totp.qr_code;
    const qr = svg.includes("<svg")
      ? "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(svg.slice(svg.indexOf(",") + 1))
      : svg;
    setSetup({ id: data.id, secret: data.totp.secret, qr });
  }
  async function unlink(id: string) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) throw error;
    if (setup) {
      setSetup(undefined);
      return;
    }
    await supabase.auth.refreshSession();
    location.reload();
  }
  if (failed)
    return (
      <p role="alert">Unable to load authenticators. Reload to try again.</p>
    );
  if (!factors) return <p>Checking authenticators…</p>;
  return (
    <>
      <div className="security-head">
        <h2>Two-factor authentication</h2>
        <span className="security-tag">{factors.length ? "On" : "Off"}</span>
      </div>
      {setup ? (
        <div className="setup-flow">
          <p>
            Scan this QR code in your authenticator app. Keep the setup key
            private.
          </p>
          <img
            className="setup-qr"
            src={setup.qr}
            alt="Authenticator setup QR code"
          />
          <details>
            <summary>Enter the setup key manually</summary>
            <code>{setup.secret}</code>
          </details>
          <Verify factors={[setup]} after={() => location.reload()} />
          <button
            disabled={busy}
            className="button button-outline"
            onClick={() => run(() => unlink(setup.id))}
          >
            Cancel setup
          </button>
        </div>
      ) : (
        <>
          <p className="form-hint">
            {!factors.length
              ? "Add a six-digit code to your password when you sign in. Use Google Authenticator, Microsoft Authenticator or another TOTP app."
              : factors.length === 1
                ? "Add a backup authenticator on a separate device. A password reset cannot replace a lost authenticator."
                : "Keep your backup authenticator on a separate device. Either linked app can verify your sign-in."}
          </p>
          {factors.map((f, i) => (
            <div className="security-device" key={f.id}>
              <strong>{f.friendly_name || "Authenticator " + (i + 1)}</strong>
              {removing === f.id ? (
                <>
                  <p>
                    {factors.length === 1
                      ? "Removing your last authenticator turns off two-factor authentication."
                      : "Remove this authenticator from your account?"}
                  </p>
                  <button
                    className="button button-outline"
                    disabled={busy}
                    onClick={() => run(() => unlink(f.id))}
                  >
                    Confirm removal
                  </button>
                  <button
                    className="button button-text"
                    onClick={() => remove(undefined)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  className="button button-text"
                  onClick={() => remove(f.id)}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          {factors.length < 2 && (
            <button
              className="button button-primary"
              disabled={busy}
              onClick={() => run(enroll)}
            >
              {busy
                ? "Preparing…"
                : factors.length
                  ? "Add backup authenticator"
                  : "Set up authenticator"}
            </button>
          )}
        </>
      )}
      {message && (
        <p role="alert" className="error-text">
          {message}
        </p>
      )}
    </>
  );
}

export function Security({ email }: { email?: string }) {
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, show] = useState("");
  async function all() {
    setBusy(true);
    show("");
    try {
      const { error } = await supabase.auth.signOut({ scope: "global" });
      if (error) throw error;
      location.replace("/login");
    } catch {
      setBusy(false);
      show("Couldn’t sign out all devices. Please try again.");
    }
  }
  return (
    <div className="security-grid">
      <section className="panel security-card security-main">
        <Authenticators />
      </section>
      <section className="panel security-card">
        <h2>Password</h2>
        <p className="form-hint">
          Signed in as <strong>{email}</strong>
        </p>
        <details>
          <summary>Change password</summary>
          <PasswordForm />
        </details>
      </section>
      <section className="panel security-card">
        <div className="security-head">
          <h2>Sessions</h2>
          <span className="security-tag">15 min</span>
        </div>
        <p className="form-hint">
          This tab signs out after 15 minutes of inactivity. Save imports before
          stepping away.
        </p>
        <button
          className="button button-outline"
          data-action="sign-out"
          onClick={() => void endSession()}
        >
          Sign out
        </button>
        {confirm ? (
          <>
            <p>
              End all sessions, including this tab? Unsaved reviews will be
              lost.
            </p>
            <button
              disabled={busy}
              className="button button-primary"
              onClick={all}
            >
              Confirm sign out everywhere
            </button>
            <button
              className="button button-text"
              onClick={() => setConfirm(false)}
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            className="button button-text"
            onClick={() => setConfirm(true)}
          >
            Sign out all devices
          </button>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
