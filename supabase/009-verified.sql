-- Kubo Archive: "verified" members. Run after 008-restore.sql. Safe to run again.
-- A member is verified while the site holds their restore access (kubo_restore_members),
-- which signing in with Discord now grants. The site owner always counts as verified.
begin;

create or replace function public.kubo_is_verified(person uuid)
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select exists(select 1 from public.profiles p where p.id = person and (p.role = 'owner'
    or exists(select 1 from public.kubo_restore_members m where m.discord_id = p.discord_id)))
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
      else to_jsonb(coalesce(r.permissions,'{}'::text[])) end,
      'verified', public.kubo_is_verified(p.id))
    into result from public.profiles p left join public.roles r on r.key=p.role where p.id=profile;
  return result;
end $$;

do $$
declare fn text;
begin
  foreach fn in array array['kubo_is_verified(uuid)','kubo_session(text,boolean)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', fn);
    execute format('grant execute on function public.%s to service_role', fn);
  end loop;
end $$;

commit;
