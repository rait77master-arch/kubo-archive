-- Ping channel and roles chosen on the Bot page. Run after 010-verify-page.sql. Safe to run again.
begin;

create table if not exists public.kubo_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create or replace function public.kubo_setting(setting_key text)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select coalesce((select value from public.kubo_settings where key = setting_key), '{}'::jsonb)
$$;

create or replace function public.kubo_setting_write(actor uuid, setting_key text, setting_value jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
begin
  if not public.kubo_is_owner(actor) then
    raise sqlstate 'PT403' using message = 'Only the site owner can change this.';
  end if;
  if setting_key <> 'discord_pings' or setting_value is null or jsonb_typeof(setting_value) <> 'object' then
    raise sqlstate 'PT400' using message = 'Invalid setting.';
  end if;
  insert into public.kubo_settings(key, value, updated_at) values (setting_key, setting_value, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return setting_value;
end $$;

revoke all on function public.kubo_setting(text) from public, anon, authenticated;
revoke all on function public.kubo_setting_write(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.kubo_setting(text) to service_role;
grant execute on function public.kubo_setting_write(uuid, text, jsonb) to service_role;

commit;
