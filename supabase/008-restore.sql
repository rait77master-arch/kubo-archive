-- Kubo Archive: member restore (RestoreCord-style). Run after 007-pages.sql. Safe to run again.
-- Members who verify on /verify allow the app to add them to Kubo servers (Discord scope guilds.join).
-- Their OAuth tokens are encrypted by the API (AES-256-GCM) before they reach this table.
begin;

create table if not exists public.kubo_restore_members (
  discord_id text primary key check (discord_id ~ '^\d{17,22}$'),
  username text not null check (char_length(username) between 1 and 80),
  refresh_token text not null check (char_length(refresh_token) <= 2048),
  access_token text not null check (char_length(access_token) <= 2048),
  access_expires timestamptz not null,
  verified_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.kubo_restore_members enable row level security;
revoke all on public.kubo_restore_members from public, anon, authenticated;
grant select, insert, update, delete on public.kubo_restore_members to service_role;

-- Save or refresh a member after they verify, or after their token was refreshed.
create or replace function public.kubo_restore_save(args jsonb)
returns boolean language plpgsql set search_path = pg_catalog, public as $$
begin
  insert into public.kubo_restore_members(discord_id,username,refresh_token,access_token,access_expires)
  values(args->>'discord_id', coalesce(nullif(args->>'username',''),'unknown'), args->>'refresh_token',
         args->>'access_token', (args->>'access_expires')::timestamptz)
  on conflict (discord_id) do update set
    username = coalesce(nullif(excluded.username,'unknown'), kubo_restore_members.username),
    refresh_token = excluded.refresh_token, access_token = excluded.access_token,
    access_expires = excluded.access_expires, updated_at = now();
  return true;
end $$;

-- A page of members in a stable order, for the bot's /restore loop.
create or replace function public.kubo_restore_page(after_id text, page_size int)
returns setof public.kubo_restore_members language sql stable set search_path = pg_catalog, public as $$
  select * from public.kubo_restore_members
  where after_id is null or discord_id::numeric > after_id::numeric
  order by discord_id::numeric
  limit least(greatest(page_size,1),25)
$$;

create or replace function public.kubo_restore_forget(member text)
returns boolean language sql set search_path = pg_catalog, public as $$
  with gone as (delete from public.kubo_restore_members where discord_id = member returning 1)
  select exists(select 1 from gone)
$$;

create or replace function public.kubo_restore_stats()
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'total', count(*),
    'last_7_days', count(*) filter (where verified_at > now() - interval '7 days'),
    'newest', max(verified_at))
  from public.kubo_restore_members
$$;

do $$
declare fn text;
begin
  foreach fn in array array['kubo_restore_save(jsonb)','kubo_restore_page(text,int)',
                            'kubo_restore_forget(text)','kubo_restore_stats()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', fn);
    execute format('grant execute on function public.%s to service_role', fn);
  end loop;
end $$;

commit;
