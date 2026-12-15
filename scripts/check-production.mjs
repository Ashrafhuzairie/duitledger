import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const file = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const origin = JSON.parse(await file("wrangler.jsonc")).vars.DUITLEDGER_ORIGIN;
const assets = new Map(await Promise.all(["auth.js", "app.js", "ledger.js"].map(async name =>
  ["/" + name, await file("dist/" + name)]
)));

async function request(path, status) {
  const response = await fetch(new URL(path, origin), {
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000)
  });
  assert.equal(response.status, status, path + " returned HTTP " + response.status + ", expected " + status);
  return response;
}

async function check() {
  const home = await request("/", 303);
  assert.equal(new URL(home.headers.get("location"), origin).href, origin + "/login");
  for (const route of ["/login", "/signup"]) {
    const response = await request(route, 200);
    const html = await response.text();
    assert.ok(html.includes('name="duitledger-auth-version" content="2"'),
      "Cloudflare is serving an older account page at " + route);
    assert.ok(response.headers.get("X-DuitLedger-Version"),
      "Missing Cloudflare Worker version on " + route);
    assert.ok(html.includes('id="auth-form"'), "Missing sign-in form on " + route);
  }
  const ledger = await request("/api/ledger", 401);
  assert.ok((await ledger.json()).error, "A signed-out ledger request should return an error");
  for (const [path, expected] of assets) {
    const actual = await (await request(path, 200)).text();
    assert.ok(actual === expected, "Published asset differs from this commit at " + path);
  }
}

for (let attempt = 1; ; attempt++) {
  try {
    await check();
    console.log("Verified sign-in, signup, private ledger access and published assets on " + origin);
    break;
  } catch (error) {
    if (attempt >= 8) throw error;
    console.warn(error.message + ". Retrying after Cloudflare propagation.");
    await delay(5000);
  }
}
