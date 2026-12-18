import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/cloudflare.mjs";

const site = "https://duitledger.test";
const alice = "6beb5ae6-a1c8-40e5-9c19-e93f974ada1e";
const bob = "ec1ef4bd-f153-40c3-b2f9-6f67611ebe92";
const botToken = ["123456789", "test".repeat(8)].join(":");
const encryptedKey = "ab".repeat(32);
const empty = { started: false, entries: [], history: [], rules: {} };

test("SDK session, private ledger, and paired Telegram delivery", async t => {
  let connection;
  let telegramURL;
  let webhookSecret;
  let revoked = false;
  let denyDelete = false;

  const ledgers = new Map();
  const documents = [];
  const env = {
    SUPABASE_URL: "https://supabase.test", SUPABASE_PUBLISHABLE_KEY: "test-public",
    SUPABASE_SERVICE_ROLE_KEY: "test-secret", TELEGRAM_ENCRYPTION_KEY: encryptedKey,
    ASSETS: { fetch: async request => new Response("asset " + new URL(request.url).pathname) }
  };
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    const data = options.body ? JSON.parse(options.body) : null;
    if (url.host === "api.telegram.org") {
      const method = url.pathname.split("/").pop();
      if (revoked) return Response.json({ok:false}, {status:401});
      if (method === "deleteWebhook") {
        telegramURL = "";
        return Response.json({ok:true, result:true});
      }
      if (method === "getMe" && !url.pathname.includes(botToken)) return Response.json({ok:true, result:{id:987654321, is_bot:true, username:"ReplacementBot"}});
      if (method === "getMe") return Response.json({ ok: true, result: { id: 123456789, is_bot: true, username: "DuitLedgerTestBot" } });
      if (method === "getWebhookInfo") return Response.json({ ok: true, result: { url: telegramURL || "" } });
      if (method === "setWebhook") {
        telegramURL = data.url;
        webhookSecret = data.secret_token;
        return Response.json({ ok: true, result: true });
      }
      if (method === "getFile" && data.file_id === "file-1") return Response.json({ ok: true, result: { file_path: "documents/file_1.pdf", file_size: 18 } });
      if (url.pathname.startsWith("/file/")) return new Response("%PDF-mock");
      throw new Error("Unexpected Telegram path");
    }
    assert.equal(url.host, "supabase.test");

    if(url.pathname==="/rest/v1/rpc/duitledger_security_state")return Response.json("password");
    if (url.pathname === "/auth/v1/user") return Response.json({
      id: options.headers.Authorization.slice(7), email: "alice@example.test"
    });
    if (url.pathname === "/rest/v1/ledgers") {
      const record = ledgers.get(options.headers.Authorization.slice(7));
      return Response.json(record ? [record] : []);
    }
    if (url.pathname === "/rest/v1/rpc/save_own_ledger") {
      const id = options.headers.Authorization.slice(7);
      const revision = ledgers.get(id)?.revision ?? 0;
      if (data.expected_revision !== revision) return Response.json({ code: "PT409" }, { status: 409 });
      ledgers.set(id, { revision: revision + 1, data: data.next_data });
      return Response.json([{ revision: revision + 1 }]);
    }
    assert.equal(options.headers.apikey, "test-secret");
    if (url.pathname === "/rest/v1/telegram_connections") {
      if (options.method === "POST") {
        connection = { ...data, telegram_user_id: null, webhook_ready: false };
        return Response.json([connection]);
      }
      if (options.method === "DELETE") {
        assert.equal(url.searchParams.get("user_id"), "eq." + alice);
        assert.equal(url.searchParams.get("id"), "eq." + connection.id);
        if (!denyDelete) {
          connection = undefined;
          documents.length = 0;
        }
        return new Response(null, {status:204});
      }
      if (options.method === "PATCH") return Response.json([Object.assign(connection, data)]);
      const visible = connection && (url.searchParams.get("id") === "eq." + connection.id ||
        url.searchParams.get("user_id") === "eq." + connection.user_id);
      return Response.json(visible ? [connection] : []);
    }
    if (url.pathname === "/rest/v1/telegram_documents") {
      if (options.method === "POST") {
        if (documents.some(document => document.message_id === data.message_id)) return Response.json([]);
        const row = { id: crypto.randomUUID(), received_at: new Date().toISOString(), ...data };
        documents.push(row);
        return Response.json([row]);
      }
      const rows = documents.filter(doc => url.searchParams.get("connection_id") === "eq." + doc.connection_id &&
        (!url.searchParams.has("id") || url.searchParams.get("id") === "eq." + doc.id));
      if (options.method === "DELETE") {
        assert.equal(url.searchParams.get("connection_id"), "eq." + connection.id);
        assert.ok(url.searchParams.has("id"));
        for (const row of rows) documents.splice(documents.indexOf(row), 1);
      }
      return Response.json(rows);
    }
    throw new Error("Unexpected Supabase path " + url.pathname);
  });

  function request(path, { method = "GET", data, auth, extra = {} } = {}) {
    const headers = new Headers(extra);
    if (auth) {
      headers.set("Authorization","Bearer "+auth);
      if (!headers.has("X-DuitLedger-Account")) headers.set("X-DuitLedger-Account", auth);
    }
    if (data !== undefined) headers.set("Content-Type", "application/json");
    if (method !== "GET" && !headers.has("Origin")) headers.set("Origin", site);
    return worker.fetch(new Request(site + path, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data)
    }), env);
  }

  for (const path of ["/", "/login", "/auth/confirm"]) assert.equal(await (await request(path)).text(), "asset /index.html");
  assert.equal(await (await request("/signup")).text(), "asset /index.html");
  assert.equal((await request("/api/ledger")).status, 401);
  assert.equal((await request("/api/telegram/connect", { method: "POST",auth:alice, data:{},extra:{Origin:"https://other.test"} })).status,403);
  assert.equal(await (await request("/", { auth: alice })).text(), "asset /index.html");
  const write = { method: "PUT", auth: alice, data: { revision: 0, data: { ...empty, started: true } } };
  assert.equal((await request("/api/ledger", { ...write, auth: bob, extra: { "X-DuitLedger-Account": alice } })).status, 412);
  assert.equal((await request("/api/ledger", write)).status, 200);
  assert.equal((await request("/api/ledger", write)).status, 409);
  assert.equal((await (await request("/api/ledger", { auth: bob })).json()).data.started, false);

  const bot = await (await request("/api/telegram/connect", { method: "POST", auth: alice, data: { token: botToken } })).json();
  assert.equal(bot.ready, true);
  assert.equal(bot.paired, false);
  assert.ok(!JSON.stringify(connection).includes(botToken));
  const path = new URL(telegramURL).pathname;
  const hook = data => request(path, { method: "POST", data, extra: { "X-Telegram-Bot-Api-Secret-Token": webhookSecret } });
  assert.equal((await request(path, { method: "POST", data: {} })).status, 404);
  const owner = 507;
  const message = { from: { id: owner }, chat: { id: owner, type: "private" }, message_id: 76 };
  const start = new URL(bot.pairingLink).searchParams.get("start");
  const sendStart = async text => (await hook({ message: { ...message, text } })).json();
  for (const text of ["/start", "/start invalid", "/start " + "a".repeat(43)]) {
    assert.match((await sendStart(text)).text, /Copy pairing command/);
    assert.equal(connection.telegram_user_id, null);
  }
  const expires = connection.pairing_expires_at;
  connection.pairing_expires_at = new Date(0).toISOString();
  assert.match((await sendStart("/start " + start)).text, /expired/);
  connection.pairing_expires_at = expires;
  assert.equal((await sendStart("/start@OtherBot " + start)).ok,true);
  assert.equal(connection.telegram_user_id, null);
  assert.match((await sendStart(" /start@DuitLedgerTestBot  " + start + " ")).text, /Linked/);
  assert.equal(connection.telegram_user_id, owner);
  assert.match((await sendStart("/start")).text, /Linked/);
  assert.equal((await (await request("/api/telegram/status", {auth:alice})).json()).paired,true);
  const document = { file_id: "file-1", file_name: "CIMB.pdf", file_size: 18 };
  await hook({ message: { ...message, from: { id: 999 }, document } });
  assert.equal(documents.length, 0);
  await hook({ message: { ...message, document } });
  await hook({ message: { ...message, document } });
  assert.equal(documents.length, 1);
  const file = { method: "POST", data: { ticket: documents[0].id } };
  assert.equal((await request("/api/telegram/file", { ...file, auth: bob })).status, 409);
  assert.equal(await (await request("/api/telegram/file", { ...file, auth: alice })).text(), "%PDF-mock");
  await hook({ message: { ...message, message_id: 77, document } });
  assert.equal(documents.length, 2);
  const second = documents[1].id;
  const remove = (auth, ticket = file.data.ticket) => request("/api/telegram/remove", {method:"POST", auth, data:{ticket}});
  assert.equal((await remove(bob)).status, 409);
  assert.equal((await remove(alice, "invalid")).status, 404);
  assert.equal(documents.length, 2);
  assert.deepEqual(await (await remove(alice)).json(), {removed:file.data.ticket});
  assert.equal((await remove(alice)).status, 404);
  assert.equal((await request("/api/telegram/file", {...file,auth:alice})).status, 404);
  const remaining = await (await request("/api/telegram/status", {auth:alice})).json();
  assert.deepEqual(remaining.files.map(f=>f.id),[second]);
  const disconnect = connectionId => request("/api/telegram/disconnect", {method:"POST", auth:alice, data:{connectionId}});
  const connect = token => request("/api/telegram/connect", {method:"POST", auth:alice, data:{token}});
  assert.equal((await disconnect("wrong-id")).status,409);
  assert.ok(telegramURL);
  denyDelete = true;
  assert.equal((await disconnect(bot.connectionId)).status,503);
  assert.equal(telegramURL,"");
  denyDelete = false;
  assert.equal((await (await disconnect(bot.connectionId)).json()).connected,false);
  assert.equal(documents.length,0);
  assert.equal((await hook({message})).status,404);
  assert.equal((await (await disconnect(bot.connectionId)).json()).connected,false);
  const pending = await (await connect(botToken)).json();
  revoked = true;
  const detached = await (await disconnect(pending.connectionId)).json();
  assert.equal(detached.cleanupPending,true);
  assert.equal(detached.connected,false);
  revoked = false;
  telegramURL = ""; // Different bot with its own webhook configuration.
  const replacement = await (await connect("987654321:" + "fake".repeat(8))).json();
  assert.equal(replacement.bot,"ReplacementBot");
  assert.equal(replacement.ready,true);
  assert.equal((await disconnect(pending.connectionId)).status,409);
  assert.equal(connection.id,replacement.connectionId);
  assert.equal((await (await request("/api/ledger", {auth:alice})).json()).data.started,true);
  env.TELEGRAM_ENCRYPTION_KEY = "cd".repeat(32);
  assert.equal((await (await disconnect(replacement.connectionId)).json()).cleanupPending,true);
  assert.equal(connection,undefined);
});

test("retired endpoints do not accept passwords, tokens or legacy cookies", async t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected network call"));
  for(const route of ["signup","login","logout","confirm"]){
    const response=await worker.fetch(new Request(site+"/api/auth/"+route,{method:"POST"}),{});
    assert.equal(response.status,410);
    assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  }
  const res=await worker.fetch(new Request(site+"/api/ledger",{headers:{Cookie:"__Host-duitledger-access=old; __Host-duitledger-refresh=old"}}),{});
  assert.equal(res.status,401);
  assert.equal(res.headers.getSetCookie().filter(c=>c.includes("Max-Age=0")).length,2);
  assert.equal(globalThis.fetch.mock.callCount(),0);
});

test("production token verification uses the public client key only on the configured origin", async t => {
  const env = {
    DUITLEDGER_ORIGIN: site, SUPABASE_URL: "https://supabase.test",
    SUPABASE_PUBLIC_CLIENT_KEY: "sb_publishable_test"
  };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    assert.equal(url.host, "supabase.test");
    assert.equal(options.headers.apikey, env.SUPABASE_PUBLIC_CLIENT_KEY);
    return Response.json({ error_code: "invalid_credentials" }, { status: 400 });
  });
  const login=origin=>worker.fetch(new Request(origin+"/api/ledger",{headers:{Authorization:"Bearer test"}}),env);
  assert.equal((await login(site)).status, 401);
  assert.equal((await login("https://preview.test")).status, 503);
  assert.equal(calls, 1);
});

test("new account has no transactions, rules, or import history without Telegram setup", async t => {
  const env = { SUPABASE_URL: "https://supabase.test", SUPABASE_PUBLISHABLE_KEY: "test-public" };
  t.mock.method(globalThis, "fetch", async url => {
    if(url.pathname==="/rest/v1/rpc/duitledger_security_state")return Response.json("password");
    if (url.pathname === "/auth/v1/user") return Response.json({ id: alice });
    assert.equal(url.pathname, "/rest/v1/ledgers");
    return Response.json([]);
  });
  const request = path => worker.fetch(new Request(site + path, {
    headers: { Authorization:"Bearer test", "X-DuitLedger-Account": alice }
  }), env);
  const { revision, data } = await (await request("/api/ledger")).json();
  assert.deepEqual(data, empty);
  assert.equal(revision, 0);
  const status = async () => (await request("/api/telegram/status")).json();
  assert.deepEqual(await status(), {unavailable:true, setup:["storage","encryption"], files:[]});
  env.SUPABASE_SERVICE_ROLE_KEY = "test-secret";
  assert.deepEqual((await status()).setup, ["encryption"]);
  env.TELEGRAM_ENCRYPTION_KEY = "incorrect-format";
  assert.deepEqual(await status(), {unavailable:true, setup:["format"], files:[]});
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  env.TELEGRAM_ENCRYPTION_KEY = "a".repeat(64);
  assert.deepEqual((await status()).setup, ["storage"]);
});

test("session validation refuses redirects without forwarding credentials", async t => {
  const env = { SUPABASE_URL: "https://supabase.test", SUPABASE_PUBLISHABLE_KEY: "test-public" };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url.href, init.redirect]);
    return Response.redirect("https://other.test/", 307);
  });
  const response=await worker.fetch(new Request(site+"/api/ledger",{headers:{Authorization:"Bearer test"}}),env);
  assert.deepEqual(calls,[["https://supabase.test/auth/v1/user","manual"]]);
  assert.equal(response.ok, false);
  assert.equal(response.headers.has("Set-Cookie"), false);
});

test("the account pages identify the active Cloudflare deployment", async () => {
  const env = {
    WORKER_VERSION: { id: "version-id" },
    ASSETS: { fetch: async () => new Response("account page") }
  };
  for (const route of ["/login", "/signup"]) {
    const response = await worker.fetch(new Request(site + route), env);
    assert.equal(response.headers.get("X-DuitLedger-Version"), "version-id");
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
    assert.equal(response.headers.get("Strict-Transport-Security"), "max-age=31536000");
  }
});

test("the Worker verifies SDK tokens and rejects invalid bearer credentials even with a cookie", async t => {
  const env = { SUPABASE_URL: "https://supabase.test", SUPABASE_PUBLISHABLE_KEY: "test-public" };
  t.mock.method(globalThis, "fetch", async (input, options) => {
    if(new URL(input).pathname==="/rest/v1/rpc/duitledger_security_state")return Response.json("verified");
    assert.equal(new URL(input).pathname, "/auth/v1/user");
    return options.headers.Authorization === "Bearer sdk-token"
      ? Response.json({ id: alice }) : Response.json({}, {status:401});
  });
  const status = (token, account = alice) => worker.fetch(new Request(site + "/api/telegram/status", {
    headers: { Authorization: "Bearer " + token, Cookie: "__Host-duitledger-access=sdk-token",
      "X-DuitLedger-Account": account }
  }), env);
  assert.equal((await status("invalid")).status, 401);
  assert.equal((await status("sdk-token", bob)).status, 412);
  assert.equal((await status("sdk-token")).status, 200);
});

test("Telegram request limits use the verified account before document access", async t=>{
  t.mock.method(globalThis,"fetch",async url=>{
    if(url.pathname==="/rest/v1/rpc/duitledger_security_state")return Response.json("password");
    assert.equal(url.pathname,"/auth/v1/user");
    return Response.json({id:alice});
  });
  const env={SUPABASE_URL:"https://supabase.test",SUPABASE_PUBLISHABLE_KEY:"test-public",
    TELEGRAM_LIMIT:{limit:async ({key})=>{assert.equal(key,alice);return {success:false}}}};
  const response=await worker.fetch(new Request(site+"/api/telegram/status",{
    headers:{Authorization:"Bearer test","X-DuitLedger-Account":alice}
  }),env);
  assert.equal(response.status,429);
  assert.equal(response.headers.get("Retry-After"),"60");
  assert.equal(globalThis.fetch.mock.callCount(),2);
});

test("ledger and Telegram require a live session and completed MFA",async t=>{
  const env={SUPABASE_URL:"https://supabase.test",SUPABASE_PUBLISHABLE_KEY:"test-public"};
  let state="challenge";
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    if(url.pathname==="/auth/v1/user")return Response.json({id:alice});
    assert.equal(url.pathname,"/rest/v1/rpc/duitledger_security_state");
    assert.equal(init.headers.Authorization,"Bearer user-token");
    return Response.json(state);
  });
  for(const [value,status] of [["challenge",403],["expired",401],["unknown",401]]){
    state=value;
    for(const path of ["/api/ledger","/api/telegram/status"]){
      const response=await worker.fetch(new Request(site+path,{headers:{Authorization:"Bearer user-token","X-DuitLedger-Account":alice}}),env);
      assert.equal(response.status,status);
    }
  }
});
