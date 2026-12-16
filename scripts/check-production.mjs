import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const file = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const origin = JSON.parse(await file("wrangler.jsonc")).vars.DUITLEDGER_ORIGIN;
const assets = new Map(
  await Promise.all(
    (await readdir(new URL("../dist/assets/", import.meta.url)))
      .filter((name) => /\.(js|css)$/.test(name))
      .map(async (name) => [
        "/assets/" + name,
        await file("dist/assets/" + name),
      ]),
  ),
);
const entry = (await file("dist/index.html")).match(
  /src="(\/assets\/index-[^"]+.js)"/,
)?.[1];
assert.ok(
  entry && assets.has(entry),
  "Build the app before checking the deployment",
);

async function request(path, status) {
  const response = await fetch(new URL(path, origin), {
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(
    response.status,
    status,
    path + " returned HTTP " + response.status + ", expected " + status,
  );
  return response;
}

async function check() {
  for (const route of [
    "/",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/auth/confirm",
  ]) {
    const response = await request(route, 200);
    assert.match(
      response.headers.get("Content-Security-Policy") ?? "",
      /frame-ancestors 'none'/,
    );
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
    assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
    assert.match(
      response.headers.get("Strict-Transport-Security") ?? "",
      /max-age=[1-9]/,
    );
    const html = await response.text();
    assert.ok(
      html.includes(entry),
      "Cloudflare is serving a different build at " + route,
    );
    assert.ok(
      response.headers.get("X-DuitLedger-Version"),
      "Missing Cloudflare Worker version on " + route,
    );
  }
  const ledger = await request("/api/ledger", 401);
  assert.match(ledger.headers.get("Cache-Control") ?? "", /no-store/);
  const sheetWorker = await request("/spreadsheet/read-worker.js", 200);
  assert.match(
    sheetWorker.headers.get("Content-Security-Policy") ?? "",
    /connect-src 'none'/,
  );
  assert.ok(
    (await ledger.json()).error,
    "A signed-out ledger request should return an error",
  );
  for (const [path, expected] of assets) {
    const actual = await (await request(path, 200)).text();
    assert.ok(
      actual === expected,
      "Published asset differs from this commit at " + path,
    );
  }
}

for (let attempt = 1; ; attempt++) {
  try {
    await check();
    console.log(
      "Verified security headers, account routes, anonymous ledger protection and published assets on " +
        origin,
    );
    break;
  } catch (error) {
    if (attempt >= 8) throw error;
    console.warn(error.message + ". Retrying after Cloudflare propagation.");
    await delay(5000);
  }
}
