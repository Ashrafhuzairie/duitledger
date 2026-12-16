import assert from "node:assert/strict";
import test from "node:test";
import { authError } from "../src/utils/authError.ts";

test("Turnstile failures give verification guidance on all auth forms", () => {
  for (const mode of ["login", "signup", "reset"]) {
    for (const error of [
      { status: 400, code: "captcha_failed" },
      {
        status: 400,
        message:
          "captcha protection: request disallowed (invalid-input-secret)",
      },
    ]) {
      const text = authError(error, mode);
      assert.match(text, /Turnstile/);
      assert.doesNotMatch(text, /email|secret/i);
    }
  }
});

test("only unconfirmed sign-ins suggest email confirmation", () => {
  assert.match(
    authError({ code: "email_not_confirmed" }, "login"),
    /Confirm your email/,
  );
  assert.match(
    authError({ code: "invalid_credentials" }, "login"),
    /Forgot password/,
  );
  for (const status of [400, 401, 403, 429, 500, 0]) {
    assert.doesNotMatch(authError({ status }, "login"), /confirm/i);
  }
});
