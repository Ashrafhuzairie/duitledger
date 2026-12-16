export function authError(error: unknown, mode: "login" | "signup" | "reset") {
  const { status, code, message } = (error ?? {}) as {
    status?: number;
    code?: string;
    message?: string;
  };
  if (status === 429) return "Too many attempts. Please wait a few minutes.";
  if (
    code === "captcha_failed" ||
    /captcha protection|invalid-input-secret/i.test(message ?? "")
  )
    return "Security verification failed. Try again once. If this continues, contact the site owner about Turnstile.";
  if (mode === "login" && code === "email_not_confirmed")
    return "Confirm your email before signing in. Check your inbox and spam folder for the signup email.";
  if (mode === "login" && code === "invalid_credentials")
    return "Incorrect email or password. Try again or use Forgot password.";
  if (!status)
    return "Unable to reach the sign-in service. Check your connection and try again.";
  if (status >= 500)
    return "The sign-in service is temporarily unavailable. Please try again later.";
  if (mode === "reset")
    return "Could not send the link. Please try again later.";
  if (mode === "signup")
    return "Check your email and password. If you already have an account, sign in.";
  return "Unable to sign in. Please try again later.";
}
