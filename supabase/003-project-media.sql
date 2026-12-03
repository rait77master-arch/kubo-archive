-- Kubo Archive: several download links, photos and owner-managed filters (categories).
-- Run after 002-projects.sql. Safe to run again.
begin;

create table if not exists public.categories (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,29}$'),
  name text not null check (char_length(name) between 1 and 30),
  color text not null default '#5c8dff' check (color ~ '^#[0-9a-f]{6}$'),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists kubo_category_name on public.categories (lower(name));
insert into public.categories(slug,name,color,position) values
  ('projects','Projects','#5c8dff',1),('tools','Tools','#2de3a0',2),
  ('reports','Reports','#ffb340',3),('analysis','Analyses','#c56bff',4)
on conflict (slug) do nothing;

alter table public.posts add column if not exists links jsonb;
alter table public.posts add column if not exists images jsonb;
update public.posts set links=jsonb_build_array(jsonb_build_object('label','Download','url',download_url))
  where category is not null and links is null and download_url is not null;
update public.posts set images='[]'::jsonb where category is not null and images is null;

alter table public.posts drop constraint if exists kubo_posts_project_fields;
alter table public.posts add constraint kubo_posts_project_fields check (
  (category is null and summary is null and version is null and license is null and links is null and images is null)
  or (category is not null and summary is not null and char_length(summary) between 1 and 200
    and char_length(coalesce(version,'')) <= 40
    and char_length(coalesce(license,'')) <= 40
    and jsonb_typeof(links) = 'array' and jsonb_array_length(links) between 1 and 10
    and jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 8)
);

do $$
begin
  execute 'alter table public.categories enable row level security';
  execute 'revoke all on public.categories from public, anon, authenticated';
  execute 'grant select, insert, update, delete on public.categories to service_role';
end $$;

create or replace function public.kubo_category_list()
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug',c.slug,'name',c.name,'color',c.color,
    'count',(select count(*) from public.posts p where p.category=c.slug and p.deleted_at is null))
    order by c.position, c.created_at),'[]')
  from public.categories c
$$;

create or replace function public.kubo_project_json(p public.posts, actor uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',p.id,'category',p.category,'title',p.title,'summary',p.summary,'text',p.body,
    'version',coalesce(p.version,''),'license',coalesce(p.license,''),
    'links',coalesce(p.links,'[]'),'images',coalesce(p.images,'[]'),
    'downloads',p.downloads,'date',p.created_at,'editedAt',p.edited_at,
    'author',public.kubo_public_profile(a),
    'rating',public.kubo_rating('post',p.id,actor,p.up_count,p.down_count))
  from (select 1) x left join public.profiles a on a.id=p.author_id
$$;

create or replace function public.kubo_catalog(actor uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('categories',public.kubo_category_list(),
    'projects',coalesce((select jsonb_agg(public.kubo_project_json(p,actor) order by p.id desc)
      from public.posts p where p.category is not null and p.deleted_at is null),'[]'))
$$;

drop function if exists public.kubo_project_download(integer);
create or replace function public.kubo_project_download(project integer, link integer default 0)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare target text;
begin
  update public.posts set downloads=downloads+1
    where id=project and category is not null and deleted_at is null and link >= 0 and link < jsonb_array_length(links)
    returning links->link->>'url' into target;
  if target is null then raise sqlstate 'PT404' using message='Download unavailable.'; end if;
  return jsonb_build_object('url',target);
end $$;

create or replace function public.kubo_project_write(actor uuid, operation text, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare
  item integer := (args->>'id')::integer;
  request_key uuid := (args->>'requestId')::uuid;
  record_id integer;
  slug_key text := args->>'slug';
begin
  if not exists(select 1 from public.profiles where id=actor and public.kubo_role_rank(role)>=3)
    or exists(select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now())) then
    raise sqlstate 'PT403' using message='Only site owners and administrators can manage projects.';
  end if;
  if operation in ('project_create','project_update')
    and not exists(select 1 from public.categories where slug=args->>'category') then
    raise sqlstate 'PT400' using message='That filter no longer exists.';
  end if;
  if operation in ('project_update','project_delete') then
    perform 1 from public.posts where id=item and category is not null and deleted_at is null for update;
    if not found then raise sqlstate 'PT404' using message='Project unavailable.'; end if;
  end if;
  case operation
  when 'project_create' then
    select id into record_id from public.posts where author_id=actor and request_id=request_key;
    if found then return jsonb_build_object('id',record_id); end if;
    insert into public.posts(author_id,title,body,category,summary,version,license,links,images,request_id)
      values(actor,btrim(args->>'title'),btrim(args->>'text'),args->>'category',btrim(args->>'summary'),
        nullif(btrim(args->>'version'),''),nullif(btrim(args->>'license'),''),args->'links',args->'images',request_key)
      returning id into record_id;
    insert into public.audit_logs(actor_id,action,data) values(actor,'project_create',jsonb_build_object('id',record_id,'title',btrim(args->>'title')));
    return jsonb_build_object('id',record_id);
  when 'project_update' then
    update public.posts set title=btrim(args->>'title'),body=btrim(args->>'text'),category=args->>'category',
      summary=btrim(args->>'summary'),version=nullif(btrim(args->>'version'),''),license=nullif(btrim(args->>'license'),''),
      links=args->'links',images=args->'images',edited_at=now() where id=item;
    insert into public.audit_logs(actor_id,action,data) values(actor,'project_update',jsonb_build_object('id',item,'title',btrim(args->>'title')));
    return jsonb_build_object('id',item);
  when 'project_delete' then
    update public.posts set deleted_at=now() where id=item;
    insert into public.audit_logs(actor_id,action,data) values(actor,'project_delete',jsonb_build_object('id',item));
    return '{}'::jsonb;
  when 'category_create' then
    insert into public.categories(slug,name,color,position)
      values(slug_key,btrim(args->>'name'),args->>'color',(select coalesce(max(position),0)+1 from public.categories));
    insert into public.audit_logs(actor_id,action,data) values(actor,'category_create',jsonb_build_object('slug',slug_key,'name',btrim(args->>'name')));
    return jsonb_build_object('slug',slug_key);
  when 'category_delete' then
    perform 1 from public.categories where slug=slug_key for update;
    if not found then raise sqlstate 'PT404' using message='Filter unavailable.'; end if;
    if exists(select 1 from public.posts where category=slug_key and deleted_at is null) then
      raise sqlstate 'PT409' using message='Move or delete the projects in this filter first.';
    end if;
    if (select count(*) from public.categories) <= 1 then
      raise sqlstate 'PT409' using message='Keep at least one filter.';
    end if;
    -- Deleted projects keep their history under the first remaining filter.
    update public.posts set category=(select slug from public.categories where slug<>slug_key order by position limit 1)
      where category=slug_key;
    delete from public.categories where slug=slug_key;
    insert into public.audit_logs(actor_id,action,data) values(actor,'category_delete',jsonb_build_object('slug',slug_key));
    return '{}'::jsonb;
  else raise sqlstate 'PT400' using message='Unknown action.';
  end case;
end $$;

do $$
declare routine record;
begin
  for routine in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'kubo\_%' escape '\'
  loop
    execute format('revoke all on function %s from public, anon, authenticated',routine.signature);
    execute format('grant execute on function %s to service_role',routine.signature);
  end loop;
end $$;

-- Public bucket for uploaded project photos (Supabase only; writes go through the server key).
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('project-images','project-images',true,4194304,array['image/png','image/jpeg','image/webp','image/gif'])
    on conflict (id) do update set public=true, file_size_limit=excluded.file_size_limit,
      allowed_mime_types=excluded.allowed_mime_types;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
