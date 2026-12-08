-- Kubo Archive: owner-editable verify page (#/verify). Run after 009-verified.sql. Safe to run again.
begin;

alter table public.kubo_pages drop constraint if exists kubo_pages_key_check;
alter table public.kubo_pages add constraint kubo_pages_key_check check (key in ('rules','credits','verify'));

create or replace function public.kubo_page_write(actor uuid, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare result jsonb;
begin
  if not public.kubo_is_owner(actor) then raise sqlstate 'PT403' using message='Only the site owner can edit this page.'; end if;
  if args->>'key' not in ('rules','credits','verify') or jsonb_typeof(args->'items')<>'array' or jsonb_array_length(args->'items')>40 then
    raise sqlstate 'PT400' using message='Invalid page.';
  end if;
  insert into public.kubo_pages(key,data,updated_by,updated_at) values(args->>'key',args->'items',actor,now())
    on conflict (key) do update set data=excluded.data,updated_by=excluded.updated_by,updated_at=now()
    returning data into result;
  return result;
end $$;

revoke all on function public.kubo_page_write(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.kubo_page_write(uuid,jsonb) to service_role;

commit;
