-- Run in a disposable Supabase test project after applying all migrations.
-- The test rolls back its temporary auth.users and ledger rows.
do $test$
declare
  first_owner uuid := gen_random_uuid();
  second_owner uuid := gen_random_uuid();
  first_session uuid := gen_random_uuid();
  second_session uuid := gen_random_uuid();
  doc jsonb := '{"started":true,"entries":[],"history":[],"rules":{}}';
  saved integer;
begin
  begin
    insert into auth.users(id,raw_user_meta_data) select uid, '{"registration_consent":{"accepted":true,"version":"1.0","language":"EN"}}'::jsonb from unnest(array[first_owner,second_owner]) as u(uid);
    insert into auth.sessions(id,user_id) values(first_session,first_owner),(second_session,second_owner);
    perform set_config('request.jwt.claims',jsonb_build_object('session_id',first_session,'sub',first_owner,'aal','aal1')::text,true);
    perform set_config('request.jwt.claim.sub',first_owner::text,true);
    set local role authenticated;
    select revision into saved from public.save_own_ledger(0,doc);
    if saved is distinct from 1 or (select count(*) from public.ledgers where user_id=first_owner and data=doc) <> 1 then
      raise exception 'First save failed';
    end if;
    begin
      perform public.save_own_ledger(0,doc);
      raise exception 'Unexpected stale write';
    exception when sqlstate 'PT409' then null;
    end;
    perform set_config('request.jwt.claims',jsonb_build_object('session_id',second_session,'sub',second_owner,'aal','aal1')::text,true);
    perform set_config('request.jwt.claim.sub',second_owner::text,true);
    if exists (select 1 from public.ledgers) then raise exception 'Account isolation failed'; end if;
    select revision into saved from public.save_own_ledger(0,doc);
    if saved is distinct from 1 or (select count(*) from public.ledgers where user_id=second_owner) <> 1 then
      raise exception 'Second save failed';
    end if;
    -- Unwind both temporary users, ledger writes and test settings.
    raise exception using errcode='DL001',message='Test complete';
  exception when sqlstate 'DL001' then null;
  end;
  if exists (select 1 from auth.users where id in (first_owner,second_owner)) or
     exists (select 1 from public.ledgers where user_id in (first_owner,second_owner)) then
    raise exception 'Test data remained';
  end if;
end;
$test$;
select 'passed' as account_isolation_and_revision_checks;
