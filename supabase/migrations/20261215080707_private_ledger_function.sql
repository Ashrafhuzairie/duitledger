-- Keep the privileged implementation outside the REST API schema.
create schema duitledger_private;
revoke all on schema duitledger_private from public, anon, authenticated;
grant usage on schema duitledger_private to authenticated;

alter function public.save_own_ledger(integer, jsonb) set schema duitledger_private;
revoke all on function duitledger_private.save_own_ledger(integer, jsonb) from public, anon;
grant execute on function duitledger_private.save_own_ledger(integer, jsonb) to authenticated;

-- The API can pass only a revision and ledger data. The private function
-- derives the owner from auth.uid() and rejects conflicting revisions.
create function public.save_own_ledger(expected_revision integer, next_data jsonb)
returns table (revision integer)
language sql
security invoker
set search_path = ''
as $$
  select s.revision from duitledger_private.save_own_ledger($1, $2) as s;
$$;

revoke all on function public.save_own_ledger(integer, jsonb) from public, anon;
grant execute on function public.save_own_ledger(integer, jsonb) to authenticated;
