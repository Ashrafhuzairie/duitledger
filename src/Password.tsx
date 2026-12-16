import { useState, type FormEvent } from "react";
import { supabase, endSession } from "./utils/supabase";

export function Strength({ value }: { value: string }) {
  const length = Array.from(value).length;
  const weak =
    new Set(value.toLowerCase()).size < 5 ||
    /^(password|qwerty|123456|duitledger)/i.test(value);
  const level = !length ? 0 : length < 12 || weak ? 1 : length < 16 ? 2 : 3;
  return (
    <div className="strength">
      <div aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <i key={i} className={level >= i ? "filled" : ""} />
        ))}
      </div>
      <p className="form-hint" aria-live="polite">
        {
          [
            "Use a unique password with 12 or more characters.",
            length < 12
              ? "Use at least 12 characters."
              : "Try a less predictable passphrase.",
            "Good length. Try 16 characters for more protection.",
            "Long passphrase. Keep it unique to DuitLedger.",
          ][level]
        }
      </p>
    </div>
  );
}
export function PasswordForm({ recovery = false }: { recovery?: boolean }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [done, setDone] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (value !== data.get("repeat"))
      return setMessage("The new passwords do not match.");
    if (Array.from(value).length < 12)
      return setMessage("Use at least 12 characters.");
    if (value === data.get("current"))
      return setMessage("Choose a different password.");
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.updateUser({
        password: value,
        ...(recovery ? {} : { current_password: String(data.get("current")) }),
      });
      if (error) throw error;
      setDone(true);
      setValue("");
    } catch {
      setMessage(
        recovery
          ? "Password update failed. Try another password or request a fresh reset link."
          : "Check your current password and try a unique new password. Sign in again if needed.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (done)
    return (
      <div className="form-grid">
        <p role="status">Your password has changed.</p>
        <button
          className="button button-primary"
          onClick={() => void endSession()}
        >
          Sign out and log in again
        </button>
      </div>
    );
  return (
    <form className="form-grid" method="post" onSubmit={submit}>
      {!recovery && (
        <label className="form-field">
          Current password
          <input
            className="field-input"
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
      )}
      <label className="form-field">
        New password
        <input
          className="field-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          name="new"
          type="password"
          minLength={12}
          maxLength={1024}
          autoComplete="new-password"
          required
        />
      </label>
      <Strength value={value} />
      <label className="form-field">
        Confirm new password
        <input
          className="field-input"
          name="repeat"
          type="password"
          autoComplete="new-password"
          required
        />
      </label>
      {message && (
        <p role="alert" className="error-text">
          {message}
        </p>
      )}
      <button className="button button-primary" disabled={busy}>
        {busy ? "Updating…" : "Update password"}
      </button>
    </form>
  );
}
