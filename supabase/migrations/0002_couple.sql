-- The fixed couple: the player IDs "prom" and "joy" always share one world, the same one every time.
-- Run once in the Supabase SQL Editor after 0001. The accounts are made on their first sign-in (the client
-- checks the password first); they can also be made by hand in Auth -> Users (password "soothe-couple:<pin>").

-- Nobody else can claim the two IDs: their accounts are only accepted with the couple's own password
-- (sign-up from the browser or by hand both pass through here). Supabase keeps pgcrypto in "extensions".
create or replace function public.guard_couple() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pin text := case lower(new.email) when 'prom@players.soothe.app' then '14' when 'joy@players.soothe.app' then '25' end;
begin
  if pin is not null and (new.encrypted_password is null or new.encrypted_password = ''
      or extensions.crypt('soothe-couple:' || pin, new.encrypted_password) <> new.encrypted_password) then
    raise exception 'That player ID is reserved.';
  end if;
  return new;
end $$;
drop trigger if exists guard_couple on auth.users;
create trigger guard_couple before insert or update of email, encrypted_password on auth.users
  for each row execute function public.guard_couple();

create or replace function public.is_couple(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where id = uid and email in ('prom@players.soothe.app', 'joy@players.soothe.app'))
$$;

-- puts a couple member into the couple world (made on first use), out of any other world, and anyone else out of theirs
create or replace function public.couple_world() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wid uuid;
begin
  if not public.is_couple(uid) then return; end if;
  insert into public.worlds (code, created_by) values ('SOOTHE-PRMJOY', uid) on conflict (code) do nothing;
  select id into wid from public.worlds where code = 'SOOTHE-PRMJOY' for update;
  delete from public.members m where m.world_id = wid and not public.is_couple(m.user_id);
  if exists (select 1 from public.members where user_id = uid and world_id = wid) then return; end if;
  delete from public.members where user_id = uid;
  insert into public.members (world_id, user_id) values (wid, uid);
end $$;

-- same as 0001, plus the couple step first (so it is volatile now: it may write)
create or replace function public.my_world() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := public.need_user(); w public.worlds; me public.members;
begin
  perform public.couple_world();
  select * into me from public.members where user_id = uid;
  if not found then return null; end if;
  select * into w from public.worlds where id = me.world_id;
  return jsonb_build_object(
    'id', w.id, 'code', w.code, 'my_role', me.role,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'display', p.display, 'role', m.role,
                                          'appearance', m.appearance, 'last_state', m.last_state, 'last_seen', m.last_seen))
      from public.members m join public.profiles p on p.id = m.user_id where m.world_id = w.id), '[]'::jsonb));
end $$;

-- same as 0001, but the couple world can't be joined by code
create or replace function public.join_world(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); v_code text; w public.worlds;
begin
  delete from public.join_attempts where at < now() - interval '10 minutes';
  insert into public.join_attempts (user_id) values (uid);
  if (select count(*) from public.join_attempts where user_id = uid) > 6 then return jsonb_build_object('error', 'Too many tries. Please wait a moment.'); end if;
  if public.is_couple(uid) or exists (select 1 from public.members where user_id = uid) then raise exception 'You are already part of a world.'; end if;
  v_code := upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g'));
  if v_code not like 'SOOTHE-%' then v_code := 'SOOTHE-' || v_code; end if;
  select * into w from public.worlds where worlds.code = v_code for update;
  if not found or v_code = 'SOOTHE-PRMJOY' or (select count(*) from public.members where world_id = w.id) >= 2 then
    return jsonb_build_object('error', 'We couldn''t open a world with that code.');
  end if;
  insert into public.members (world_id, user_id) values (w.id, uid);
  return public.my_world();
end $$;

-- same as 0001, but the couple never leaves
create or replace function public.leave_world() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); me public.members;
begin
  if public.is_couple(uid) then raise exception 'Prom and Joy always share one world.'; end if;
  select * into me from public.members where user_id = uid;
  if not found then return null; end if;
  if me.role is not null then raise exception 'You can only leave before choosing a role.'; end if;
  delete from public.members where user_id = uid;
  delete from public.worlds w where w.id = me.world_id and not exists (select 1 from public.members m where m.world_id = w.id);
  return null;
end $$;

revoke all on function public.guard_couple(), public.is_couple(uuid), public.couple_world() from public, anon, authenticated;

-- same as 0001, plus Heart Peak's climb progress (kb: bit mask of tasks done, ke: which climb), so a new sign-in resumes it
create or replace function public.save_state(p_state jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); s jsonb;
  num constant text := '^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$';
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then return; end if;
  if coalesce(p_state ->> 'x', '') !~ num or coalesce(p_state ->> 'y', '') !~ num or coalesce(p_state ->> 'z', '') !~ num or coalesce(p_state ->> 'yaw', '') !~ num then return; end if;
  s := jsonb_build_object(
    'x', greatest(-400, least(400, (p_state ->> 'x')::float8)), 'y', greatest(-50, least(200, (p_state ->> 'y')::float8)),
    'z', greatest(-400, least(400, (p_state ->> 'z')::float8)), 'yaw', greatest(-10, least(10, (p_state ->> 'yaw')::float8)),
    'po', case when p_state ->> 'po' in ('stand','crouch','sit','lie') then p_state ->> 'po' else 'stand' end,
    'kb', case when coalesce(p_state ->> 'kb', '') ~ '^[0-9]{1,4}$' then least(4095, (p_state ->> 'kb')::int) else 0 end,
    'ke', case when coalesce(p_state ->> 'ke', '') ~ '^[0-9]{1,6}$' then (p_state ->> 'ke')::int else 0 end);
  update public.members set last_state = s, last_seen = now() where user_id = uid;
end $$;
