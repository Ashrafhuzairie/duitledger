create table public.ledgers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  data jsonb not null default '{"started":false,"entries":[],"history":[],"rules":{}}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.ledgers enable row level security;
revoke all on public.ledgers from anon, authenticated;
grant select on public.ledgers to authenticated;
create policy "Owners read their ledger" on public.ledgers for select to authenticated
  using ((select auth.uid()) = user_id);

create function public.save_own_ledger(expected_revision integer, next_data jsonb)
returns table (revision integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  member uuid := auth.uid();
  version integer;
begin
  if member is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if expected_revision is null or jsonb_typeof(next_data) is distinct from 'object'
     or jsonb_typeof(next_data->'started') is distinct from 'boolean'
     or jsonb_typeof(next_data->'entries') is distinct from 'array'
     or jsonb_typeof(next_data->'history') is distinct from 'array'
     or jsonb_typeof(next_data->'rules') is distinct from 'object'
     or octet_length(next_data::text) > 5000000 then
    raise exception using errcode = '22023', message = 'Invalid ledger data';
  end if;
  insert into public.ledgers (user_id) values (member) on conflict do nothing;
  select l.revision into version from public.ledgers l where l.user_id = member for update;
  if expected_revision <> version then
    raise exception using errcode = 'PT409', message = 'Ledger changed in another tab or device';
  end if;
  return query update public.ledgers l
    set revision = version + 1, data = next_data, updated_at = now()
    where l.user_id = member returning l.revision;
end;
$$;

revoke all on function public.save_own_ledger(integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_own_ledger(integer, jsonb) to authenticated;

create table public.telegram_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  bot_id bigint not null unique,
  bot_username text not null,
  encrypted_token text not null,
  pairing_hash text not null,
  pairing_expires_at timestamptz not null,
  webhook_ready boolean not null default false,
  telegram_user_id bigint,
  created_at timestamptz not null default now()
);

create table public.telegram_documents (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.telegram_connections(id) on delete cascade,
  message_id bigint not null,
  file_id text not null,
  file_name text not null,
  file_size bigint,
  received_at timestamptz not null default now(),
  unique (connection_id, message_id)
);

create index telegram_documents_recent on public.telegram_documents (connection_id, received_at desc);
alter table public.telegram_connections enable row level security;
alter table public.telegram_documents enable row level security;
revoke all on public.telegram_connections, public.telegram_documents from anon, authenticated;
grant select, insert, update, delete on public.telegram_connections, public.telegram_documents to service_role;
