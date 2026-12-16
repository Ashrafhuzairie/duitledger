-- New registrations only. The submitted metadata is a declaration, never
-- an authorization claim. Snapshot it once in the same transaction as signup.
create table duitledger_private.registration_consent (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pdpa_consent boolean not null check (pdpa_consent),
  consent_at timestamptz not null default clock_timestamp(),
  policy_version text not null,
  language text not null check (language in ('EN','BM'))
);
alter table duitledger_private.registration_consent enable row level security;
revoke all on duitledger_private.registration_consent from public, anon, authenticated, service_role;

create function duitledger_private.record_registration_consent()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  declaration jsonb := new.raw_user_meta_data -> 'registration_consent';
begin
  if (declaration -> 'accepted') is distinct from 'true'::jsonb
     or (declaration -> 'version') is distinct from '"1.0"'::jsonb
     or coalesce(declaration ->> 'language', '') not in ('EN','BM') then
    raise exception using errcode = '23514', message = 'Current registration consent required';
  end if;
  insert into duitledger_private.registration_consent
    (user_id, pdpa_consent, policy_version, language)
  values (new.id, true, '1.0', declaration ->> 'language');
  return new;
end;
$$;
revoke all on function duitledger_private.record_registration_consent() from public, anon, authenticated, service_role;

create trigger duitledger_registration_consent
after insert on auth.users
for each row execute function duitledger_private.record_registration_consent();
