-- Kubo Archive: catalog projects managed by site owners and administrators.
-- Run after kubo-archive.sql. Safe to run again.
begin;

alter table public.posts add column if not exists category text;
alter table public.posts add column if not exists summary text;
alter table public.posts add column if not exists version text;
alter table public.posts add column if not exists license text;
alter table public.posts add column if not exists download_url text;
alter table public.posts add column if not exists downloads integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'kubo_posts_project_fields') then
    alter table public.posts add constraint kubo_posts_project_fields check (
      (category is null and summary is null and version is null and license is null and download_url is null)
      or (category in ('projects','tools','reports','analysis')
        and char_length(summary) between 1 and 200
        and char_length(coalesce(version,'')) <= 40
        and char_length(coalesce(license,'')) <= 40
        and char_length(download_url) <= 500
        and download_url ~ '^https://[^/@[:space:]]+(/[^[:space:]]*)?$')
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'kubo_posts_downloads') then
    alter table public.posts add constraint kubo_posts_downloads check (downloads >= 0);
  end if;
end $$;

create index if not exists kubo_projects on public.posts (id desc) where category is not null and deleted_at is null;
drop index if exists public.kubo_community_posts;
create index kubo_community_posts on public.posts (id desc) where archive_id is null and category is null and deleted_at is null;

-- The 36 generated placeholder entries are replaced by real projects.
delete from public.posts where archive_id is not null;

create or replace function public.kubo_project_json(p public.posts, actor uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',p.id,'category',p.category,'title',p.title,'summary',p.summary,'text',p.body,
    'version',coalesce(p.version,''),'license',coalesce(p.license,''),'downloadUrl',p.download_url,
    'downloads',p.downloads,'date',p.created_at,'editedAt',p.edited_at,
    'author',public.kubo_public_profile(a),
    'rating',public.kubo_rating('post',p.id,actor,p.up_count,p.down_count))
  from (select 1) x left join public.profiles a on a.id=p.author_id
$$;

create or replace function public.kubo_catalog(actor uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select coalesce(jsonb_agg(public.kubo_project_json(p,actor) order by p.id desc),'[]')
  from public.posts p where p.category is not null and p.deleted_at is null
$$;

create or replace function public.kubo_project_download(project integer)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare link text;
begin
  update public.posts set downloads=downloads+1
    where id=project and category is not null and deleted_at is null
    returning download_url into link;
  if link is null then raise sqlstate 'PT404' using message='Project unavailable.'; end if;
  return jsonb_build_object('url',link);
end $$;

create or replace function public.kubo_project_write(actor uuid, operation text, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare
  item integer := (args->>'id')::integer;
  request_key uuid := (args->>'requestId')::uuid;
  record_id integer;
begin
  if not exists(select 1 from public.profiles where id=actor and public.kubo_role_rank(role)>=3)
    or exists(select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now())) then
    raise sqlstate 'PT403' using message='Only site owners and administrators can manage projects.';
  end if;
  if operation in ('project_update','project_delete') then
    perform 1 from public.posts where id=item and category is not null and deleted_at is null for update;
    if not found then raise sqlstate 'PT404' using message='Project unavailable.'; end if;
  end if;
  case operation
  when 'project_create' then
    select id into record_id from public.posts where author_id=actor and request_id=request_key;
    if found then return jsonb_build_object('id',record_id); end if;
    insert into public.posts(author_id,title,body,category,summary,version,license,download_url,request_id)
      values(actor,btrim(args->>'title'),btrim(args->>'text'),args->>'category',btrim(args->>'summary'),
        nullif(btrim(args->>'version'),''),nullif(btrim(args->>'license'),''),args->>'downloadUrl',request_key)
      returning id into record_id;
    insert into public.audit_logs(actor_id,action,data) values(actor,'project_create',jsonb_build_object('id',record_id,'title',btrim(args->>'title')));
    return jsonb_build_object('id',record_id);
  when 'project_update' then
    update public.posts set title=btrim(args->>'title'),body=btrim(args->>'text'),category=args->>'category',
      summary=btrim(args->>'summary'),version=nullif(btrim(args->>'version'),''),license=nullif(btrim(args->>'license'),''),
      download_url=args->>'downloadUrl',edited_at=now() where id=item;
    insert into public.audit_logs(actor_id,action,data) values(actor,'project_update',jsonb_build_object('id',item,'title',btrim(args->>'title')));
    return jsonb_build_object('id',item);
  when 'project_delete' then
    update public.posts set deleted_at=now() where id=item;
    insert into public.audit_logs(actor_id,action,data) values(actor,'project_delete',jsonb_build_object('id',item));
    return '{}'::jsonb;
  else raise sqlstate 'PT400' using message='Unknown action.';
  end case;
end $$;

create or replace function public.kubo_post_json(p public.posts, actor uuid, summary boolean default false)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',p.id,'author',public.kubo_public_profile(a),'archiveId',p.archive_id,'category',p.category,'title',p.title,
    'text',case when summary then left(p.body,220) else p.body end,'date',p.created_at,
    'organization',case when o.id is not null then jsonb_build_object('id',o.id,'name',o.name,'logo',o.logo_url) end,
    'rating',public.kubo_rating('post',p.id,actor,p.up_count,p.down_count))
  from (select 1) x left join public.profiles a on a.id=p.author_id left join public.organizations o on o.id=p.organization_id
$$;

create or replace function public.kubo_publications(actor uuid, target integer, org uuid, before_id integer)
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare result jsonb;
begin
  if target is not null then
    select public.kubo_post_json(p,actor) into result from public.posts p where p.id=target and p.deleted_at is null;
    if result is null then raise sqlstate 'PT404' using message='Publication unavailable.'; end if;
    return result;
  end if;
  return (select coalesce(jsonb_agg(public.kubo_post_json(p,actor,true) order by p.id desc),'[]') from (
    select * from public.posts where archive_id is null and category is null and deleted_at is null and
      (org is null or organization_id=org) and (before_id is null or id<before_id) order by id desc limit 21
  ) p);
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

notify pgrst, 'reload schema';
commit;
