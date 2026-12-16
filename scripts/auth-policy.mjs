// Run locally with a Supabase Management API token. Never expose the token to Vite.
import { readFile } from "node:fs/promises";
const { vars } = JSON.parse(
  await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
);
const project = new URL(vars.SUPABASE_URL).hostname.split(".")[0];
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token)
  throw new Error("Set SUPABASE_ACCESS_TOKEN in your private terminal first.");
const url = "https://api.supabase.com/v1/projects/" + project + "/config/auth";
async function authConfig(body) {
  const response = await fetch(url, {
    method: body ? "PATCH" : "GET",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      "Supabase Auth configuration request failed (HTTP " +
        response.status +
        "). Check permissions and plan support.",
    );
  return response.json();
}
const baseline = await authConfig();
const required = {
  password_min_length: Math.max(baseline.password_min_length || 0, 12),
  security_update_password_require_current_password: true,
  mfa_totp_verify_enabled: true,
  mfa_totp_enroll_enabled: true,
  mfa_max_enrolled_factors: Math.max(2, baseline.mfa_max_enrolled_factors || 0),
};
if (process.argv.includes("--apply")) {
  await authConfig(required);
  if (process.argv.includes("--hibp") && !baseline.password_hibp_enabled)
    await authConfig({ password_hibp_enabled: true });
}
const result = await authConfig();
console.log("Supabase project", project);
for (const key of [
  ...Object.keys(required),
  "password_hibp_enabled",
  "security_captcha_enabled",
  "security_captcha_provider",
]) {
  console.log(key, result[key]);
}
if (
  Object.entries(required).some(([k, v]) => result[k] !== v) ||
  (process.argv.includes("--hibp") && !result.password_hibp_enabled)
)
  process.exitCode = 1;
