import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("Postgres enforces ledger ownership and denies client access to Telegram tables", async () => {
  // Local, ephemeral database only. Mirror Supabase roles and the auth.uid()
  // contract so CI exercises the actual migration policies and functions.
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
      create table auth.mfa_factors(user_id uuid,status text);
      create function auth.jwt() returns jsonb language sql stable as
        $$select current_setting('request.jwt.claims',true)::jsonb$$;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;
    `);
    for (const path of [
      "../supabase/migrations/20261215080542_duitledger.sql",
      "../supabase/migrations/20261215080707_private_ledger_function.sql",
      "../supabase/migrations/20261216003257_require_active_session_and_mfa.sql",
      "ledger-isolation.sql",
    ]) {
      await db.exec(await readFile(new URL(path, import.meta.url), "utf8"));
    }
    const owner = crypto.randomUUID(),
      session = crypto.randomUUID();
    await db.exec(`
      insert into auth.users values ('${owner}');
      insert into auth.sessions values ('${session}','${owner}',null);
      insert into auth.mfa_factors values ('${owner}','verified');
      set role authenticated;
      select set_config('request.jwt.claim.sub','${owner}',false);
      select set_config('request.jwt.claims','{"session_id":"${session}","aal":"aal1"}',false);
    `);
    const status = async () =>
      (await db.query("select public.duitledger_security_state() as state"))
        .rows[0].state;
    const write =
      'select * from public.save_own_ledger(0,\'{"entries":[],"rules":{},"started":true,"history":[]}\')';
    assert.equal(await status(), "challenge");
    await assert.rejects(db.query(write), { code: "42501" });
    await assert.rejects(
      db.query(
        "select * from duitledger_private.write_verified_ledger(0,'{}')",
      ),
      { code: "42501" },
    );
    await db.exec(
      `select set_config('request.jwt.claims','{"session_id":"${session}","aal":"aal2"}',false)`,
    );
    assert.equal(await status(), "verified");
    await db.query(write);
    const count = async () =>
      (await db.query("select * from public.ledgers")).rows.length;
    assert.equal(await count(), 1);
    await db.exec(
      `select set_config('request.jwt.claims','{"session_id":"${session}","aal":"aal1"}',false)`,
    );
    assert.equal(await count(), 0);
    await db.exec(
      "reset role; delete from auth.sessions;set role authenticated",
    );
    assert.equal(await status(), "expired");
    assert.equal(await count(), 0);
    await assert.rejects(db.query(write), { code: "42501" });
    await db.exec("reset role");
    for (const role of ["authenticated", "anon"]) {
      await db.exec("set role " + role);
      for (const table of ["telegram_connections", "telegram_documents"]) {
        await assert.rejects(db.query("select * from public." + table), {
          code: "42501",
        });
      }
      await assert.rejects(
        db.exec("insert into public.ledgers default values"),
        { code: "42501" },
      );
      if (role === "anon") {
        await assert.rejects(db.query("select * from public.ledgers"), {
          code: "42501",
        });
        await assert.rejects(
          db.query("select * from public.save_own_ledger(0,'{}')"),
          { code: "42501" },
        );
      }
      await db.exec("reset role");
    }
  } finally {
    await db.close();
  }
});
