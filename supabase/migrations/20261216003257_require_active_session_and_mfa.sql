-- Only service-owned session and factor records determine assurance.
create function duitledger_private.security_state() returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when not exists (
      select 1 from auth.sessions s
      where s.id = nullif(auth.jwt()->>'session_id','')::uuid
        and s.user_id = auth.uid()
        and (s.not_after is null or s.not_after > now())
    ) then 'expired'
    when not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = auth.uid() and f.status = 'verified'
    ) then 'password'
    when auth.jwt()->>'aal' = 'aal2' then 'verified'
    else 'challenge'
  end
$$;

revoke all on function duitledger_private.security_state() from public, anon;
grant execute on function duitledger_private.security_state() to authenticated;
create function public.duitledger_security_state() returns text
language sql stable security invoker set search_path = ''
as $$ select duitledger_private.security_state() $$;
revoke all on function public.duitledger_security_state() from public, anon;
grant execute on function public.duitledger_security_state() to authenticated;

create policy "Require active session and enrolled MFA" on public.ledgers
  as restrictive for select to authenticated
  using ((select duitledger_private.security_state()) in ('password','verified'));

-- The existing writer runs with owner privileges. Guard it independently of RLS.
alter function duitledger_private.save_own_ledger(integer,jsonb) rename to write_verified_ledger;
revoke all on function duitledger_private.write_verified_ledger(integer,jsonb) from public,anon,authenticated;
create function duitledger_private.save_own_ledger(expected_revision integer,next_data jsonb)
returns table(revision integer) language plpgsql security definer set search_path = ''
as $$
begin
  if duitledger_private.security_state() not in ('password','verified') then
    raise exception using errcode='42501', message='Complete sign-in before saving.';
  end if;
  return query select w.revision from duitledger_private.write_verified_ledger(expected_revision,next_data) w;
end;
$$;
revoke all on function duitledger_private.save_own_ledger(integer,jsonb) from public,anon;
grant execute on function duitledger_private.save_own_ledger(integer,jsonb) to authenticated;
create or replace function public.save_own_ledger(expected_revision integer,next_data jsonb)
returns table(revision integer) language sql security invoker set search_path = ''
as $$ select s.revision from duitledger_private.save_own_ledger($1,$2) s $$;
