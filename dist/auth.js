"use strict";

// Discard any token fragment from a default Supabase email redirect.
// The Worker accepts only its secure, HTTP-only session cookies.
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
const signUp = location.pathname === "/signup";
const form = document.getElementById("auth-form");
const message = document.getElementById("auth-message");
const button = document.getElementById("auth-submit");
const title = document.getElementById("auth-title");
const subtitle = document.getElementById("auth-subtitle");
const switchPrompt = document.getElementById("switch-prompt");
const reveal = document.getElementById("reveal-password");
const password = form.elements.password;

function feedback(text) {
  message.textContent = text;
  message.hidden = !text;
}

if (signUp) {
  document.title = "Create account · DuitLedger";
  title.textContent = "Create account";
  subtitle.textContent = "Sign up with your email to start your ledger.";
  button.textContent = "Create account";
  password.autocomplete = "new-password";
  password.minLength = 8;
  password.setAttribute("aria-describedby", "password-help");
  document.getElementById("password-help").hidden = false;
  switchPrompt.innerHTML = 'Already have an account? <a href="/login">Sign in</a>';
}
if (new URLSearchParams(location.search).get("confirmation") === "invalid") {
  feedback("This confirmation link is invalid or expired. Use your latest signup email.");
}
reveal.addEventListener("click", () => {
  const show = password.type === "password";
  password.type = show ? "text" : "password";
  reveal.setAttribute("aria-label", show ? "Hide password" : "Show password");
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  const email = form.elements.email.value.trim();
  button.disabled = true;
  button.textContent = signUp ? "Creating account…" : "Signing in…";
  feedback("");
  try {
    const response = await fetch(signUp ? "/api/auth/signup" : "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: password.value })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || typeof data?.checkEmail !== "boolean") {
      throw new Error(data?.error || "Sign-in is temporarily unavailable. Try again.");
    }
    form.reset();
    if (data.checkEmail) {
      form.hidden = true;
      title.textContent = "Check your email";
      title.tabIndex = -1;
      title.focus();
      subtitle.textContent = "Open the confirmation link sent to " + email + " to verify your account. Then return here to sign in.";
      switchPrompt.innerHTML = '<a class="button button-primary" href="/login">Return to sign in</a>';
    } else {
      location.replace("/");
    }
  } catch (error) {
    feedback(error.message || "Sign-in is temporarily unavailable.");
  } finally {
    button.textContent = signUp ? "Create account" : "Sign in";
    button.disabled = false;
  }
});
