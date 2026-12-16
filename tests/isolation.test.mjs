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
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;
    `);
    for (const path of [
      "../supabase/migrations/20261215080542_duitledger.sql",
      "../supabase/migrations/20261215080707_private_ledger_function.sql",
      "ledger-isolation.sql",
    ]) {
      await db.exec(await readFile(new URL(path, import.meta.url), "utf8"));
    }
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
