-- Kubo Archive: custom site roles with permissions, owner-only filters and uploaded download files.
-- Run after 004-users.sql. Safe to run again. Existing Administrator and Moderator accounts keep
-- their access: both become ordinary custom roles that the owner can rename, edit or delete.
begin;

create table if not exists public.roles (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name text not null check (char_length(name) between 1 and 30),
  color text not null default '#8a8f9e' check (color ~ '^#[0-9a-f]{6}$'),
  position integer not null check (position between 0 and 1000),
  permissions text[] not null default '{}',
  builtin boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists kubo_role_name on public.roles (lower(name));
alter table public.roles drop constraint if exists kubo_role_permissions;
alter table public.roles add constraint kubo_role_permissions
  check (permissions <@ array['users','reports','content','ban','roles','projects']::text[]);

insert into public.roles(key,name,color,position,permissions,builtin) values
  ('owner','Owner','#f5c542',1000,'{}',true),
  ('administrator','Administrator','#ff6b6b',30,'{users,reports,content,ban,roles,projects}',false),
  ('moderator','Moderator','#5c8dff',20,'{users,reports,content,ban}',false),
  ('member','Member','#8a8f9e',0,'{}',true)
on conflict (key) do nothing;

-- A profile's role now points at the roles table. Deleting a role moves its people back to Member.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles drop constraint if exists kubo_profiles_role;
alter table public.profiles add constraint kubo_profiles_role foreign key (role)
  references public.roles(key) on update cascade on delete set default;

do $$
begin
  execute 'alter table public.roles enable row level security';
  execute 'revoke all on public.roles from public, anon, authenticated';
  execute 'grant select, insert, update, delete on public.roles to service_role';
end $$;

-- Higher position = more senior. Owner is 1000, Member is 0.
create or replace function public.kubo_role_rank(role_name text)
returns integer language sql stable set search_path = pg_catalog, public as $$
  select coalesce((select position from public.roles where key=role_name),0)
$$;

-- The owner can do everything. Everyone else needs the permission on their role and no active ban.
create or replace function public.kubo_can(actor uuid, permission text)
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select exists(select 1 from public.profiles p join public.roles r on r.key=p.role
      where p.id=actor and (p.role='owner' or permission=any(r.permissions)))
    and not exists(select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now()))
$$;

create or replace function public.kubo_is_owner(actor uuid)
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select exists(select 1 from public.profiles where id=actor and role='owner')
    and not exists(select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now()))
$$;

create or replace function public.kubo_public_profile(p public.profiles)
returns jsonb language sql stable strict set search_path = pg_catalog, public as $$
  select jsonb_build_object('id',p.id,'name',coalesce(p.global_name,p.username),'username',p.username,
    'avatarUrl',p.avatar_url,'role',p.role,'roleName',coalesce(r.name,'Member'),'roleColor',coalesce(r.color,'#8a8f9e'),
    'rank',coalesce(r.position,0),'createdAt',p.created_at)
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
  select public.kubo_public_profile(p) || jsonb_build_object('permissions',
      case when p.role='owner' then to_jsonb(array['users','reports','content','ban','roles','projects','filters','owner'])
      else to_jsonb(coalesce(r.permissions,'{}'::text[])) end)
    into result from public.profiles p left join public.roles r on r.key=p.role where p.id=profile;
  return result;
end $$;

-- Roles for the owner's Roles page and the role picker of anyone allowed to assign roles.
create or replace function public.kubo_roles(actor uuid)
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if not public.kubo_can(actor,'roles') then
    raise sqlstate 'PT403' using message='Your role does not allow managing roles.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key',r.key,'name',r.name,'color',r.color,'position',r.position,
      'permissions',to_jsonb(r.permissions),'builtin',r.builtin,
      'members',(select count(*) from public.profiles p where p.role=r.key)) order by r.position desc, r.created_at),'[]')
    from public.roles r);
end $$;

create or replace function public.kubo_role_write(actor uuid, operation text, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare
  role_key text := args->>'key';
  target public.roles;
  neighbour public.roles;
  perms text[];
  moved integer;
begin
  if not public.kubo_is_owner(actor) then
    raise sqlstate 'PT403' using message='Only the site owner can manage roles.';
  end if;
  perform pg_advisory_xact_lock(743620202);
  if args ? 'permissions' then
    if jsonb_typeof(args->'permissions')<>'array' then raise sqlstate 'PT400' using message='Invalid permissions.'; end if;
    perms := array(select distinct jsonb_array_elements_text(args->'permissions') order by 1);
  end if;
  if operation<>'role_create' then
    select * into target from public.roles where key=role_key for update;
    if not found then raise sqlstate 'PT404' using message='Role unavailable.'; end if;
    if target.builtin then raise sqlstate 'PT403' using message='Owner and Member are built in and cannot be changed.'; end if;
  end if;
  case operation
  when 'role_create' then
    if (select coalesce(max(position),0) from public.roles where not builtin) >= 999 then
      raise sqlstate 'PT409' using message='Too many roles.';
    end if;
    -- New roles start at the bottom, just above Member. Move them up afterwards.
    update public.roles set position=position+1 where not builtin;
    insert into public.roles(key,name,color,position,permissions)
      values(role_key,btrim(args->>'name'),args->>'color',1,coalesce(perms,'{}'));
    insert into public.audit_logs(actor_id,action,data) values(actor,'role_create',jsonb_build_object('key',role_key,'roleName',btrim(args->>'name')));
    return jsonb_build_object('key',role_key);
  when 'role_update' then
    update public.roles set name=btrim(args->>'name'),color=args->>'color',permissions=coalesce(perms,permissions) where key=role_key;
    insert into public.audit_logs(actor_id,action,data) values(actor,'role_update',jsonb_build_object('key',role_key,'roleName',btrim(args->>'name')));
  when 'role_delete' then
    select count(*) into moved from public.profiles where role=role_key;
    delete from public.roles where key=role_key;
    insert into public.audit_logs(actor_id,action,data) values(actor,'role_delete',jsonb_build_object('key',role_key,'roleName',target.name,'members',moved));
  when 'role_move' then
    if args->>'direction'='up' then
      select * into neighbour from public.roles where not builtin and position>target.position order by position limit 1 for update;
    else
      select * into neighbour from public.roles where not builtin and position<target.position order by position desc limit 1 for update;
    end if;
    if not found then return '{}'::jsonb; end if;
    update public.roles set position=case when key=target.key then neighbour.position else target.position end
      where key in (target.key,neighbour.key);
  else raise sqlstate 'PT400' using message='Unknown action.';
  end case;
  return '{}'::jsonb;
end $$;

create or replace function public.kubo_users(actor uuid, term text, before_joined timestamptz, before_id uuid)
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if not public.kubo_can(actor,'users') then
    raise sqlstate 'PT403' using message='Your role does not allow viewing users.';
  end if;
  return jsonb_build_object(
    'total',(select count(*) from public.profiles),
    'today',(select count(*) from public.profiles where created_at>now()-interval '1 day'),
    'week',(select count(*) from public.profiles where created_at>now()-interval '7 days'),
    'staff',(select count(*) from public.profiles where role<>'member'),
    'users',(select coalesce(jsonb_agg(public.kubo_public_profile(p) || jsonb_build_object(
        'discordId',p.discord_id,
        'lastSeenAt',p.last_seen_at,
        'messages',(select count(*) from public.messages where author_id=p.id and deleted_at is null),
        'comments',(select count(*) from public.comments where author_id=p.id and deleted_at is null),
        'ban',(select jsonb_build_object('reason',b.reason,'expiresAt',b.expires_at,'date',b.created_at)
          from public.bans b where b.profile_id=p.id and b.lifted_at is null and (b.expires_at is null or b.expires_at>now()))
      ) order by p.created_at desc, p.id desc),'[]')
      from (select * from public.profiles
        where (term is null or lower(username)=lower(term) or strpos(lower(username),lower(term))>0
               or strpos(lower(coalesce(global_name,'')),lower(term))>0 or discord_id=term)
          and (before_joined is null or (created_at,id)<(before_joined,before_id))
        order by created_at desc, id desc limit 31) p)
  );
end $$;

create or replace function public.kubo_moderation(actor uuid, before_report integer, before_log integer, include_reports boolean, include_logs boolean)
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if not public.kubo_can(actor,'reports') then
    raise sqlstate 'PT403' using message='Your role does not allow moderation.';
  end if;
  return jsonb_build_object(
    'reports',case when include_reports then (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,
      'reason',r.reason,'date',r.created_at,'reporter',public.kubo_public_profile(p),
      'kind',case when r.message_id is not null then 'message' else 'comment' end,
      'target',coalesce(r.message_id,r.comment_id),'text',coalesce(m.body,c.body),
      'author',public.kubo_public_profile(a)) order by r.id desc),'[]')
      from (select * from public.reports where status='open' and (before_report is null or id<before_report) order by id desc limit 21) r
      left join public.profiles p on p.id=r.reporter_id left join public.messages m on m.id=r.message_id
      left join public.comments c on c.id=r.comment_id left join public.profiles a on a.id=coalesce(m.author_id,c.author_id))
      else '[]'::jsonb end,
    'logs',case when include_logs then (select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'action',l.action,
      'data',l.data,'date',l.created_at,'actor',public.kubo_public_profile(a),'target',public.kubo_public_profile(p)) order by l.id desc),'[]')
      from (select * from public.audit_logs where before_log is null or id<before_log order by id desc limit 21) l
      left join public.profiles a on a.id=l.actor_id left join public.profiles p on p.id=l.target_id)
      else '[]'::jsonb end);
end $$;

create or replace function public.kubo_project_write(actor uuid, operation text, args jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare
  item integer := (args->>'id')::integer;
  request_key uuid := (args->>'requestId')::uuid;
  record_id integer;
  slug_key text := args->>'slug';
begin
  if operation like 'category\_%' then
    if not public.kubo_is_owner(actor) then
      raise sqlstate 'PT403' using message='Only the site owner can manage filters.';
    end if;
  elsif not public.kubo_can(actor,'projects') then
    raise sqlstate 'PT403' using message='Your role does not allow managing projects.';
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
  when 'category_update' then
    update public.categories set name=btrim(args->>'name'),color=args->>'color' where slug=slug_key;
    if not found then raise sqlstate 'PT404' using message='Filter unavailable.'; end if;
    insert into public.audit_logs(actor_id,action,data) values(actor,'category_update',jsonb_build_object('slug',slug_key,'name',btrim(args->>'name')));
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
    update public.posts set category=(select slug from public.categories where slug<>slug_key order by position limit 1)
      where category=slug_key;
    delete from public.categories where slug=slug_key;
    insert into public.audit_logs(actor_id,action,data) values(actor,'category_delete',jsonb_build_object('slug',slug_key));
    return '{}'::jsonb;
  else raise sqlstate 'PT400' using message='Unknown action.';
  end case;
end $$;

-- Staff actions: each one now needs its own permission instead of a fixed rank.
CREATE OR REPLACE FUNCTION public.kubo_write(actor uuid, operation text, args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  actor_rank integer;
  other_rank integer;
  content_kind text := args->>'kind';
  item integer := (args->>'id')::integer;
  parent integer := (args->>'replyTo')::integer;
  post integer := (args->>'postId')::integer;
  org uuid := (args->>'organizationId')::uuid;
  person uuid := (args->>'profileId')::uuid;
  request_key uuid := (args->>'requestId')::uuid;
  content text := btrim(args->>'text');
  reason text := btrim(args->>'reason');
  next_role text := args->>'role';
  org_role text;
  org_owner uuid;
  org_name text;
  record_id integer;
  notification_id integer;
  expiry timestamptz;
  offer public.kubo_org_offers;
  complaint public.reports;
  moderation_payload jsonb;
  is_staff_action boolean := operation in ('ban','unban','set_role','resolve','moderate');
begin
  if is_staff_action then perform pg_advisory_xact_lock(743620201); end if;
  select public.kubo_role_rank(role) into actor_rank from public.profiles where id=actor for no key update;
  if not found then raise sqlstate 'PT401' using message='Sign in to continue.'; end if;

  -- Ban restrictions apply to all contributions. Reading and acknowledging notifications remains possible.
  if operation<>'read_notifications' and exists(
    select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now())
  ) then raise sqlstate 'PT403' using message='Your account is blocked from taking this action.'; end if;

  if operation='vote' then
    return public.kubo_vote(actor,content_kind,item,(args->>'expected')::smallint,(args->>'desired')::smallint);
  end if;

  if operation in ('message_create','comment_create','post_create','edit') and
     (content is null or content !~ '[^[:space:]]' or char_length(content)>case when operation='post_create' or content_kind='post' then 5000 else 1000 end)
  then raise sqlstate 'PT400' using message='Invalid content length.'; end if;

  case operation
  when 'message_create' then
    select id into record_id from public.messages where author_id=actor and request_id=request_key;
    if found then return jsonb_build_object('id',record_id); end if;
    perform 1 from public.kubo_chat_state where singleton for update;
    if parent is not null then person:=public.kubo_content_owner('message',parent); end if;
    insert into public.messages(author_id,body,reply_to,request_id) values(actor,content,parent,request_key) returning id into record_id;
    if person is not null and person<>actor then
      insert into public.notifications(recipient_id,actor_id,kind,data) values(person,actor,'message_reply',jsonb_build_object('messageId',record_id));
    end if;
    return jsonb_build_object('id',record_id);
  when 'comment_create' then
    select id into record_id from public.comments where author_id=actor and request_id=request_key;
    if found then return jsonb_build_object('id',record_id); end if;
    perform 1 from public.posts where id=post and deleted_at is null for share;
    if not found then raise sqlstate 'PT404' using message='Publication unavailable.'; end if;
    if parent is not null then
      select author_id into person from public.comments where id=parent and post_id=post and deleted_at is null for share;
      if not found then raise sqlstate 'PT404' using message='Reply target unavailable.'; end if;
    end if;
    insert into public.comments(post_id,author_id,body,reply_to,request_id) values(post,actor,content,parent,request_key) returning id into record_id;
    if person is not null and person<>actor then
      insert into public.notifications(recipient_id,actor_id,kind,data) values(person,actor,'comment_reply',jsonb_build_object('postId',post,'commentId',record_id));
    end if;
    return jsonb_build_object('id',record_id);
  when 'post_create' then
    select id into record_id from public.posts where author_id=actor and request_id=request_key;
    if found then return jsonb_build_object('id',record_id); end if;
    if org is not null then
      perform 1 from public.organizations where id=org for update;
      if not exists(select 1 from public.organization_members where organization_id=org and profile_id=actor) then
        raise sqlstate 'PT403' using message='You must be an organization member to publish for it.';
      end if;
    end if;
    insert into public.posts(author_id,organization_id,title,body,request_id)
      values(actor,org,btrim(args->>'title'),content,request_key) returning id into record_id;
    return jsonb_build_object('id',record_id);
  when 'edit','delete' then
    person:=public.kubo_content_owner(content_kind,item);
    if person is distinct from actor then raise sqlstate 'PT403' using message='Only the author can do this.'; end if;
    if operation='edit' then
      case content_kind
        when 'message' then update public.messages set body=content,edited_at=now() where id=item;
        when 'comment' then update public.comments set body=content,edited_at=now() where id=item;
        when 'post' then update public.posts set body=content,edited_at=now() where id=item;
      end case;
    end if;
  when 'report' then
    person:=public.kubo_content_owner(content_kind,item);
    if person=actor then raise sqlstate 'PT400' using message='You cannot report your own content.'; end if;
    insert into public.reports(reporter_id,message_id,comment_id,reason)
      values(actor,case when content_kind='message' then item end,case when content_kind='comment' then item end,reason)
      on conflict do nothing;
  when 'read_notifications' then
    update public.notifications set read_at=now() where recipient_id=actor and read_at is null
      and (item is null and id<=(args->>'through')::integer or id=item);
  when 'org_create' then
    insert into public.organizations(name,description,logo_url,owner_id)
      values(btrim(args->>'name'),coalesce(content,''),args->>'logo',actor) returning id into org;
    insert into public.organization_members(organization_id,profile_id,role) values(org,actor,'owner');
    return jsonb_build_object('id',org);
  when 'org_invite','org_transfer','org_answer','org_leave','org_role' then
    if operation='org_answer' then
      select organization_id into org from public.kubo_org_offers where id=item and recipient_id=actor;
    end if;
    select owner_id,name into org_owner,org_name from public.organizations where id=org for update;
    if not found then raise sqlstate 'PT404' using message='Organization or invitation unavailable.'; end if;
    select role into org_role from public.organization_members where organization_id=org and profile_id=actor;
    case operation
    when 'org_leave' then
      if org_role='owner' then raise sqlstate 'PT409' using message='Transfer ownership before leaving.'; end if;
      if org_role is null then raise sqlstate 'PT403' using message='You are not an organization member.'; end if;
      delete from public.organization_members where organization_id=org and profile_id=actor;
      update public.kubo_org_offers set status='cancelled' where organization_id=org and status='open'
        and ((kind='transfer' and recipient_id=actor) or (kind='invite' and issuer_id=actor));
    when 'org_role' then
      if org_role is distinct from 'owner' or person=actor or next_role not in ('manager','member') then
        raise sqlstate 'PT403' using message='Only the owner can change this role.';
      end if;
      update public.organization_members set role=next_role where organization_id=org and profile_id=person and role<>'owner';
      if not found then raise sqlstate 'PT404' using message='Organization member unavailable.'; end if;
    when 'org_invite','org_transfer' then
      if coalesce(org_role,'') not in ('owner','manager') or (operation='org_transfer' and org_role<>'owner') or person=actor then
        raise sqlstate 'PT403' using message='You cannot send this offer.';
      end if;
      if not exists(select 1 from public.profiles where id=person) then raise sqlstate 'PT404' using message='Profile unavailable.'; end if;
      if exists(select 1 from public.organization_members where organization_id=org and profile_id=person) <> (operation='org_transfer') then
        raise sqlstate 'PT409' using message='This person’s membership does not allow that offer.';
      end if;
      content_kind:=case when operation='org_transfer' then 'transfer' else 'invite' end;
      update public.kubo_org_offers set status='cancelled' where organization_id=org and status='open'
        and kubo_org_offers.kind=content_kind and (content_kind='transfer' or recipient_id=person) and
        (expires_at<=now() or (content_kind='transfer' and recipient_id<>person));
      insert into public.kubo_org_offers(organization_id,issuer_id,recipient_id,kind)
        values(org,actor,person,content_kind) on conflict do nothing returning id into record_id;
      if record_id is not null then
        insert into public.notifications(recipient_id,actor_id,kind,data) values
          (person,actor,case when content_kind='transfer' then 'ownership_offer' else 'organization_invite' end,
            jsonb_build_object('offerId',record_id,'organizationId',org,'organization',org_name));
      end if;
    when 'org_answer' then
      select * into offer from public.kubo_org_offers where id=item and recipient_id=actor and status='open' and expires_at>now() for update;
      if not found then raise sqlstate 'PT409' using message='This offer is no longer available.'; end if;
      if coalesce((args->>'accept')::boolean,false) then
        if offer.kind='invite' then
          if not exists (select 1 from public.organization_members where organization_id=org and profile_id=offer.issuer_id and role in ('owner','manager')) then
            raise sqlstate 'PT409' using message='The sender can no longer invite people.';
          end if;
          insert into public.organization_members(organization_id,profile_id) values(org,actor) on conflict do nothing;
        else
          if offer.issuer_id<>org_owner or org_role is null then raise sqlstate 'PT409' using message='Ownership can no longer be transferred.'; end if;
          update public.organization_members set role='manager' where organization_id=org and profile_id=org_owner;
          update public.organization_members set role='owner' where organization_id=org and profile_id=actor;
          update public.organizations set owner_id=actor where id=org;
        end if;
        update public.kubo_org_offers set status='accepted' where id=item;
      else update public.kubo_org_offers set status='declined' where id=item; end if;
      update public.notifications set read_at=coalesce(read_at,now())
        where recipient_id=actor and kind in ('organization_invite','ownership_offer') and data->>'offerId'=item::text;
    end case;
  when 'ban','unban','set_role','resolve','moderate' then
    if not public.kubo_can(actor, case operation when 'ban' then 'ban' when 'unban' then 'ban'
        when 'set_role' then 'roles' when 'resolve' then 'reports' else 'content' end) then
      raise sqlstate 'PT403' using message='Your role does not allow this action.';
    end if;
    if operation='resolve' then
      select * into complaint from public.reports where id=item and status='open';
      if not found then raise sqlstate 'PT404' using message='This report has already been handled.'; end if;
      if args->>'decision'='dismiss' then
        update public.reports set status='dismissed',reviewed_by=actor,reviewed_at=now() where id=item and status='open';
        if not found then raise sqlstate 'PT404' using message='This report has already been handled.'; end if;
        insert into public.audit_logs(actor_id,action,data) values(actor,'report_dismissed',jsonb_build_object('reportId',item,'reason',reason));
        return '{}'::jsonb;
      end if;
      content_kind:=case when complaint.message_id is not null then 'message' else 'comment' end;
      item:=coalesce(complaint.message_id,complaint.comment_id);
    end if;
    if operation in ('resolve','moderate') then person:=public.kubo_content_owner(content_kind,item); end if;
    select public.kubo_role_rank(role) into other_rank from public.profiles where id=person;
    if coalesce(other_rank,0)>=actor_rank or (operation in ('ban','unban','set_role') and other_rank is null) then
      raise sqlstate 'PT403' using message='You cannot moderate this account.';
    end if;
    moderation_payload:=jsonb_build_object('action',operation,'kind',content_kind,'id',item,'reason',reason);
    if operation='set_role' then
      if next_role='owner' or not exists(select 1 from public.roles where key=next_role)
        or public.kubo_role_rank(next_role)>=actor_rank then
        raise sqlstate 'PT403' using message='You cannot assign this role.';
      end if;
      update public.profiles set role=next_role where id=person;
      moderation_payload:=moderation_payload || jsonb_build_object('role',next_role,
        'roleName',(select name from public.roles where key=next_role));
    elsif operation='ban' then
      expiry:=case when args ? 'minutes' then now()+make_interval(mins=>(args->>'minutes')::integer) end;
      update public.bans set lifted_at=now() where profile_id=person and lifted_at is null;
      insert into public.bans(profile_id,issued_by,reason,expires_at) values(person,actor,reason,expiry);
      moderation_payload:=moderation_payload || jsonb_build_object('expiresAt',expiry);
    elsif operation='unban' then
      update public.bans set lifted_at=now() where profile_id=person and lifted_at is null;
      if not found then raise sqlstate 'PT404' using message='No ban to lift.'; end if;
    end if;
    insert into public.audit_logs(actor_id,target_id,action,data) values(actor,person,operation,moderation_payload);
    if person is not null then
      insert into public.notifications(recipient_id,actor_id,kind,data) values(person,actor,'moderation',moderation_payload);
    end if;
  else raise sqlstate 'PT400' using message='Unknown action.';
  end case;

  if operation in ('delete','resolve','moderate') then
    case content_kind
      when 'message' then update public.messages set body='',deleted_at=now() where id=item;
      when 'comment' then update public.comments set body='',deleted_at=now() where id=item;
      when 'post' then
        update public.posts set body='',deleted_at=now() where id=item and archive_id is null;
        if not found then raise sqlstate 'PT403' using message='Archive entries are managed by the archive.'; end if;
    end case;
    if content_kind in ('message','comment') then
      update public.reports set status='removed',reviewed_by=actor,reviewed_at=now() where status='open' and
        (content_kind='message' and message_id=item or content_kind='comment' and comment_id=item);
    end if;
  end if;
  return '{}'::jsonb;
end $function$;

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

-- Public bucket for downloadable project files uploaded by staff (Supabase only).
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('project-files','project-files',true,52428800)
    on conflict (id) do update set public=true, file_size_limit=excluded.file_size_limit;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
