-- Kubo Archive: staff list of every registered (Discord-signed-in) account.
-- Run after 003-project-media.sql. Safe to run again. Adds a function only; no data changes.
begin;

create index if not exists kubo_profiles_joined on public.profiles (created_at desc, id desc);

-- Staff (moderator and above) page through accounts, newest first, optionally filtered by name.
create or replace function public.kubo_users(actor uuid, term text, before_joined timestamptz, before_id uuid)
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if not exists(select 1 from public.profiles where id=actor and public.kubo_role_rank(role)>=2)
    or exists(select 1 from public.bans where profile_id=actor and lifted_at is null and (expires_at is null or expires_at>now())) then
    raise sqlstate 'PT403' using message='Moderator access is required.';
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
