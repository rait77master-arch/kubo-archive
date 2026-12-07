-- Kubo Archive: owner-editable Rules and Credits pages. Run after 006-redesign.sql. Safe to run again.
begin;

create table if not exists public.kubo_pages (
  key text primary key check (key in ('rules','credits')),
  data jsonb not null default '[]'::jsonb check (jsonb_typeof(data) = 'array' and jsonb_array_length(data) <= 40),
  updated_by uuid references public.profiles on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.kubo_pages enable row level security;
revoke all on public.kubo_pages from public, anon, authenticated;
grant select, insert, update, delete on public.kubo_pages to service_role;

-- The current rules become the starting content; credits start empty (the page then lists staff).
insert into public.kubo_pages(key,data) values
  ('rules', jsonb_build_array(
    jsonb_build_object('title','Be respectful','text','No harassment, hate speech or personal attacks.'),
    jsonb_build_object('title','Original content only','text','Share your own work or work you have permission to share. No cracked or stolen software.'),
    jsonb_build_object('title','No malware','text','Files are checked. Uploading anything harmful gets you banned.'),
    jsonb_build_object('title','Keep chat on topic','text','No spam or advertising.'),
    jsonb_build_object('title','Credit authors','text','If you build on someone else’s work, credit them.'),
    jsonb_build_object('title','Staff decisions are final','text','If you disagree, open a ticket in the Discord server.'))),
  ('credits', '[]'::jsonb)
on conflict (key) do nothing;

create or replace function public.kubo_page(page_key text)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select coalesce((select data from public.kubo_pages where key=page_key),'[]'::jsonb)
$$;

-- Only the owner replaces a page. The API validates every item before it gets here.
create or replace function public.kubo_page_write(actor uuid, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare result jsonb;
begin
  if not public.kubo_is_owner(actor) then raise sqlstate 'PT403' using message='Only the site owner can edit this page.'; end if;
  if args->>'key' not in ('rules','credits') or jsonb_typeof(args->'items')<>'array' or jsonb_array_length(args->'items')>40 then
    raise sqlstate 'PT400' using message='Invalid page.';
  end if;
  insert into public.kubo_pages(key,data,updated_by,updated_at) values(args->>'key',args->'items',actor,now())
    on conflict (key) do update set data=excluded.data,updated_by=excluded.updated_by,updated_at=now()
    returning data into result;
  return result;
end $$;

do $$
declare fn text;
begin
  foreach fn in array array['kubo_page(text)','kubo_page_write(uuid,jsonb)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', fn);
    execute format('grant execute on function public.%s to service_role', fn);
  end loop;
end $$;

commit;
