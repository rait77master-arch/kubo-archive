-- Kubo Archive: redesign. Profile display name and bio, project requests reviewed by staff,
-- a public member list, the "Review requests" permission and owner-edited Credits and Rules. Run after 005-roles.sql. Safe to run again.
begin;

-- Profile: an optional display name that Discord sign-in does not overwrite, and a short bio.
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles drop constraint if exists kubo_profile_display_name;
alter table public.profiles add constraint kubo_profile_display_name
  check (display_name is null or char_length(display_name) between 1 and 32);
alter table public.profiles drop constraint if exists kubo_profile_bio;
alter table public.profiles add constraint kubo_profile_bio check (char_length(bio) <= 160);

-- Requests: members ask for a project, staff with "requests" accept, decline or mark them done.
create table if not exists public.kubo_requests (
  id integer generated always as identity primary key,
  author_id uuid references public.profiles on delete set null,
  title text not null check (char_length(title) between 4 and 80),
  category text not null default '' check (char_length(category) <= 30),
  description text not null default '' check (char_length(description) <= 400),
  link text not null default '' check (link = '' or (link ~ '^https://' and char_length(link) <= 500)),
  status text not null default 'new' check (status in ('new','accepted','done','declined')),
  reason text not null default '' check (char_length(reason) <= 140),
  reviewed_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kubo_requests_status on public.kubo_requests (status, id desc);
create index if not exists kubo_requests_author on public.kubo_requests (author_id, id desc);
alter table public.kubo_requests enable row level security;
revoke all on public.kubo_requests from public, anon, authenticated;
grant select, insert, update, delete on public.kubo_requests to service_role;

-- New permission for roles, and a notification for the request's author.
alter table public.roles drop constraint if exists kubo_role_permissions;
alter table public.roles add constraint kubo_role_permissions
  check (permissions <@ array['users','reports','content','ban','roles','projects','requests']::text[]);
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('message_reply','comment_reply','organization_invite','ownership_offer','moderation','request_update'));

create or replace function public.kubo_public_profile(p public.profiles)
returns jsonb language sql stable strict set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',p.id,'name',coalesce(p.display_name,p.global_name,p.username),'username',p.username,
    'avatarUrl',p.avatar_url,'role',p.role,'roleName',coalesce(r.name,'Member'),'roleColor',coalesce(r.color,'#8a8f9e'),
    'rank',coalesce(r.position,0),'createdAt',p.created_at,'bio',p.bio)
  from (select 1) x left join public.roles r on r.key=p.role
$$;

create or replace function public.kubo_session(token text, revoke boolean default false)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare profile uuid; result jsonb;
begin
  if revoke then
    delete from public.kubo_sessions where token_hash=token;
    return null;
  end if;
  select profile_id into profile from public.kubo_sessions where token_hash=token and expires_at>now();
  if profile is null then return null; end if;
  update public.profiles set last_seen_at=now() where id=profile and last_seen_at<now()-interval '15 minutes';
  select public.kubo_public_profile(p) || jsonb_build_object('displayName',p.display_name,'permissions',
      case when p.role='owner' then to_jsonb(array['users','reports','content','ban','roles','projects','requests','filters','owner'])
      else to_jsonb(coalesce(r.permissions,'{}'::text[])) end)
    into result from public.profiles p left join public.roles r on r.key=p.role where p.id=profile;
  return result;
end $$;

create or replace function public.kubo_message_json(m public.messages, actor uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',m.id,'author',public.kubo_public_profile(p),'text',case when m.deleted_at is null then m.body end,
    'date',m.created_at,'editedAt',m.edited_at,'deleted',m.deleted_at is not null,'replyTo',m.reply_to,
    'reply',case when r.id is not null then jsonb_build_object('name',coalesce(rp.display_name,rp.global_name,rp.username),
      'author',public.kubo_public_profile(rp),'text',case when r.deleted_at is null then left(r.body,150) end) end,
    'rating',public.kubo_rating('message',m.id,actor,m.up_count,m.down_count))
  from (select 1) x left join public.profiles p on p.id=m.author_id
    left join public.messages r on r.id=m.reply_to left join public.profiles rp on rp.id=r.author_id
$$;

create or replace function public.kubo_comment_json(c public.comments, actor uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',c.id,'author',public.kubo_public_profile(p),'text',case when c.deleted_at is null then c.body end,
    'date',c.created_at,'editedAt',c.edited_at,'deleted',c.deleted_at is not null,'replyTo',c.reply_to,
    'reply',case when r.id is not null then jsonb_build_object('name',coalesce(rp.display_name,rp.global_name,rp.username),
      'author',public.kubo_public_profile(rp),'text',case when r.deleted_at is null then left(r.body,150) end) end,
    'rating',public.kubo_rating('comment',c.id,actor,c.up_count,c.down_count))
  from (select 1) x left join public.profiles p on p.id=c.author_id
    left join public.comments r on r.id=c.reply_to left join public.profiles rp on rp.id=r.author_id
$$;

-- Public member list: names, avatars, roles and join dates only. Staff details stay in kubo_users.
create or replace function public.kubo_members(term text, before_joined timestamptz, before_id uuid)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'total',(select count(*) from public.profiles),
    'members',(select coalesce(jsonb_agg(public.kubo_public_profile(p) order by p.created_at desc, p.id desc),'[]')
      from (select * from public.profiles
        where (term is null or strpos(lower(coalesce(display_name,global_name,username)),lower(term))>0
               or strpos(lower(username),lower(term))>0)
          and (before_joined is null or (created_at,id)<(before_joined,before_id))
        order by created_at desc, id desc limit 41) p))
$$;

-- Own profile: display name (empty restores the Discord name) and bio.
create or replace function public.kubo_profile_write(actor uuid, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare clean_name text := nullif(btrim(coalesce(args->>'displayName','')),''); clean_bio text := btrim(coalesce(args->>'bio',''));
  p public.profiles;
begin
  if clean_name is not null and char_length(clean_name)>32 then raise sqlstate 'PT400' using message='Invalid display name.'; end if;
  if char_length(clean_bio)>160 then raise sqlstate 'PT400' using message='Invalid bio.'; end if;
  update public.profiles set display_name=clean_name,bio=clean_bio where id=actor returning * into p;
  if not found then raise sqlstate 'PT401' using message='Sign in to continue.'; end if;
  return public.kubo_public_profile(p);
end $$;

create or replace function public.kubo_request_json(q public.kubo_requests)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',q.id,'title',q.title,'category',q.category,'description',q.description,'link',q.link,
    'status',q.status,'reason',q.reason,'date',q.created_at,'updatedAt',q.updated_at,
    'author',case when p.id is null then null else public.kubo_public_profile(p) end)
  from (select 1) x left join public.profiles p on p.id=q.author_id
$$;

-- Staff inbox, newest first, one status at a time, with counts for the tabs.
create or replace function public.kubo_requests(actor uuid, status_filter text, before_id integer)
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if not public.kubo_can(actor,'requests') then
    raise sqlstate 'PT403' using message='Your role does not allow reviewing requests.';
  end if;
  return jsonb_build_object(
    'counts',(select coalesce(jsonb_object_agg(s,(select count(*) from public.kubo_requests where status=s)),'{}')
      from unnest(array['new','accepted','done','declined']) s),
    'items',(select coalesce(jsonb_agg(public.kubo_request_json(q) order by q.id desc),'[]')
      from (select * from public.kubo_requests where status=status_filter and (before_id is null or id<before_id)
        order by id desc limit 31) q));
end $$;

create or replace function public.kubo_request_write(actor uuid, operation text, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare q public.kubo_requests; new_id integer;
begin
  if not exists(select 1 from public.profiles where id=actor) then raise sqlstate 'PT401' using message='Sign in to continue.'; end if;
  if exists(select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now())) then
    raise sqlstate 'PT403' using message='Your account is blocked from taking this action.';
  end if;
  if operation='request_create' then
    if (select count(*) from public.kubo_requests where author_id=actor and created_at>now()-interval '1 day')>=10 then
      raise sqlstate 'PT429' using message='You sent many requests today. Try again tomorrow.';
    end if;
    insert into public.kubo_requests(author_id,title,category,description,link)
      values(actor,btrim(args->>'title'),coalesce(args->>'category',''),coalesce(btrim(args->>'description'),''),coalesce(args->>'link',''))
      returning id into new_id;
    return jsonb_build_object('id',new_id);
  elsif operation='request_review' then
    if not public.kubo_can(actor,'requests') then
      raise sqlstate 'PT403' using message='Your role does not allow reviewing requests.';
    end if;
    update public.kubo_requests set status=args->>'status',
        reason=case when args->>'status'='declined' then coalesce(btrim(args->>'reason'),'') else '' end,
        reviewed_by=actor,updated_at=now()
      where id=(args->>'id')::integer returning * into q;
    if not found then raise sqlstate 'PT404' using message='Request unavailable.'; end if;
    if q.author_id is not null and q.author_id<>actor and q.status<>'new' then
      insert into public.notifications(recipient_id,actor_id,kind,data)
        values(q.author_id,actor,'request_update',jsonb_build_object('requestId',q.id,'title',q.title,'status',q.status,'reason',q.reason));
    end if;
    return public.kubo_request_json(q);
  end if;
  raise sqlstate 'PT400' using message='Unknown action.';
end $$;

-- Site pages the owner edits: Credits and Rules, stored as validated JSON documents.
create table if not exists public.kubo_site_content (
  key text primary key check (key in ('credits','rules')),
  data jsonb not null default '{}',
  updated_by uuid references public.profiles on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.kubo_site_content enable row level security;
revoke all on public.kubo_site_content from public, anon, authenticated;
grant select, insert, update, delete on public.kubo_site_content to service_role;

create or replace function public.kubo_content(content_key text)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select coalesce((select jsonb_build_object('data',data,'updatedAt',updated_at) from public.kubo_site_content where key=content_key),
    jsonb_build_object('data',null,'updatedAt',null))
$$;

create or replace function public.kubo_content_write(actor uuid, content_key text, content jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
begin
  if not public.kubo_is_owner(actor) then
    raise sqlstate 'PT403' using message='Only the site owner can edit this page.';
  end if;
  if content_key not in ('credits','rules') or jsonb_typeof(content)<>'object' or octet_length(content::text)>24000 then
    raise sqlstate 'PT400' using message='Invalid page content.';
  end if;
  insert into public.kubo_site_content(key,data,updated_by,updated_at) values(content_key,content,actor,now())
    on conflict(key) do update set data=excluded.data,updated_by=excluded.updated_by,updated_at=now();
  return public.kubo_content(content_key);
end $$;

do $$
declare fn text;
begin
  foreach fn in array array['kubo_members(text,timestamptz,uuid)','kubo_profile_write(uuid,jsonb)','kubo_request_json(public.kubo_requests)',
    'kubo_requests(uuid,text,integer)','kubo_request_write(uuid,text,jsonb)',
    'kubo_content(text)','kubo_content_write(uuid,text,jsonb)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', fn);
    execute format('grant execute on function public.%s to service_role', fn);
  end loop;
end $$;

commit;
