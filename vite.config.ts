import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const { vars } = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  if (!!env.VITE_SUPABASE_URL !== !!env.VITE_SUPABASE_PUBLISHABLE_KEY)
    throw new Error(
      "Set both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY together.",
    );
  const url = new URL(env.VITE_SUPABASE_URL || vars.SUPABASE_URL);
  const key =
    env.VITE_SUPABASE_PUBLISHABLE_KEY || vars.SUPABASE_PUBLIC_CLIENT_KEY;
  if (url.protocol !== "https:" || !key.startsWith("sb_publishable_"))
    throw new Error("Use a Supabase HTTPS URL and publishable key.");
  // Use the public DuitLedger widget for production builds of this project only.
  const siteKey =
    env.VITE_TURNSTILE_SITE_KEY?.trim() ||
    (mode === "production" && url.origin === vars.SUPABASE_URL
      ? "0x4AAAAAAGx1wWZ_Xwr6elvc"
      : "");
  const turnstile = siteKey ? " https://challenges.cloudflare.com" : "";
  return {
    define: {
      "import.meta.env.VITE_TURNSTILE_SITE_KEY": JSON.stringify(siteKey),
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(url.origin),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(key),
    },
    plugins: [
      react(),
      {
        name: "production-csp",
        apply: "build",
        transformIndexHtml() {
          return [
            {
              tag: "meta",
              injectTo: "head-prepend",
              attrs: {
                "http-equiv": "Content-Security-Policy",
                content:
                  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' " +
                  url.origin +
                  turnstile +
                  "; script-src 'self'" +
                  turnstile +
                  "; frame-src " +
                  (turnstile || "'none'") +
                  "; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'self'; manifest-src 'self'",
              },
            },
          ];
        },
      },
    ],
    server: { proxy: { "/api": "http://localhost:8787" } },
  };
});
