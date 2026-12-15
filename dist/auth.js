"use strict";

const signUp = location.pathname === "/signup";
const form = document.getElementById("auth-form");
const message = document.getElementById("auth-message");
const button = document.getElementById("auth-submit");

function feedback(text) {
  message.textContent = text;
  message.hidden = !text;
}
if (signUp) {
  document.title = "Create an account · DuitLedger";
  document.getElementById("auth-title").textContent = "Create an account";
  button.textContent = "Create account";
  form.elements.password.autocomplete = "new-password";
  form.elements.password.minLength = 8;
  document.getElementById("switch-prompt").innerHTML = 'Already have an account? <a href="/login" class="telegram-link">Sign in</a>';
}
if (new URLSearchParams(location.search).get("confirmation") === "invalid") {
  feedback("This confirmation link is invalid or expired. Use your latest signup email.");
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  feedback("");
  try {
    const response = await fetch(signUp ? "/api/auth/signup" : "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.elements.email.value, password: form.elements.password.value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Try again.");
    form.reset();
    if (data.checkEmail) feedback("Check your email for a confirmation link.");
    else location.assign("/");
  } catch (error) {
    feedback(error.message || "Sign-in is temporarily unavailable.");
  } finally {
    button.disabled = false;
  }
});
