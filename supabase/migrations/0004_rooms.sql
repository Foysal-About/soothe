-- Rooms and characters. Run after 0001, 0002_couple and 0003_couple_roles.
-- Players may switch Him/Her (unless the partner holds it), leave a room they are alone in even after choosing,
-- and rooms get three-digit codes (older SOOTHE-XXXXXX codes still join). Prom and Joy keep their fixed room and roles.

create or replace function public.set_role(p_role text, p_look jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); me public.members;
begin
  if public.is_couple(uid) then raise exception 'Your character is already chosen.'; end if;
  select * into me from public.members where user_id = uid for update;
  if not found then raise exception 'Create or join a world first.'; end if;
  if p_role not in ('bf', 'gf') then raise exception 'Choose boyfriend or girlfriend.'; end if;
  if not public.valid_look(p_role, p_look) then raise exception 'That look is not available.'; end if;
  begin
    update public.members set role = p_role, appearance = public.clean_look(p_look) where user_id = uid;
  exception when unique_violation then raise exception 'That role is already taken in this world.';
  end;
  return public.my_world();
end $$;

create or replace function public.leave_world() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); me public.members;
begin
  if public.is_couple(uid) then raise exception 'Prom and Joy always share one world.'; end if;
  select * into me from public.members where user_id = uid;
  if not found then return null; end if;
  -- a couple's room is not broken up from one side once characters are chosen
  if me.role is not null and exists (select 1 from public.members where world_id = me.world_id and user_id <> uid) then
    raise exception 'You can only leave before choosing a role.';
  end if;
  delete from public.members where user_id = uid;
  delete from public.worlds w where w.id = me.world_id and not exists (select 1 from public.members m where m.world_id = w.id);
  return null;
end $$;

-- shortcut: only 1000 codes exist, so create_world fails once ~1000 rooms are live; widen the code if that ever happens.
create or replace function public.new_world_code() returns text
language sql volatile set search_path = '' as $$
  select lpad(floor(random() * 1000)::int::text, 3, '0')
$$;

create or replace function public.create_world() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); wid uuid; i int := 0;
begin
  if exists (select 1 from public.members where user_id = uid) then raise exception 'You are already part of a world.'; end if;
  loop
    begin
      insert into public.worlds (code, created_by) values (public.new_world_code(), uid) returning id into wid;
      exit;
    exception when unique_violation then
      i := i + 1; if i > 40 then raise exception 'Could not make a code. Please try again.'; end if;
    end;
  end loop;
  insert into public.members (world_id, user_id) values (wid, uid);
  return public.my_world();
end $$;

create or replace function public.join_world(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); v_code text; w public.worlds;
begin
  delete from public.join_attempts where at < now() - interval '10 minutes';
  insert into public.join_attempts (user_id) values (uid);
  -- failures are returned as data ({"error": ...}), not raised: a raised error would roll back this attempt row and the limit would never bite
  if (select count(*) from public.join_attempts where user_id = uid) > 6 then return jsonb_build_object('error', 'Too many tries. Please wait a moment.'); end if;
  if public.is_couple(uid) or exists (select 1 from public.members where user_id = uid) then raise exception 'You are already part of a world.'; end if;
  v_code := upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g'));
  select * into w from public.worlds where worlds.code = v_code for update; -- serialises concurrent joins
  -- one answer for "no such world", "already full" and the couple's own room, so the form can't be used to probe for worlds
  if not found or v_code = 'SOOTHE-PRMJOY' or (select count(*) from public.members where world_id = w.id) >= 2 then
    return jsonb_build_object('error', 'We couldn''t open a world with that code.');
  end if;
  insert into public.members (world_id, user_id) values (w.id, uid);
  return public.my_world();
end $$;

revoke all on function public.set_role(text, jsonb), public.leave_world(), public.create_world(), public.join_world(text), public.new_world_code() from public, anon;
grant execute on function public.set_role(text, jsonb), public.leave_world(), public.create_world(), public.join_world(text) to authenticated;
