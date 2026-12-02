-- Soothe couples world. Paste into Supabase Dashboard -> SQL Editor -> Run (or `supabase db push`).
-- Security model: tables have RLS on and NO policies, so the browser can never read or write them
-- directly. Everything goes through the SECURITY DEFINER functions below, which check membership,
-- the two-person limit, role uniqueness and input shape. Realtime channels are private and gated
-- by a policy that only lets a world's own members join its topic.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display text not null default 'Friend'
);

create table if not exists public.worlds (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  world_id uuid not null references public.worlds(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade, -- a person lives in one world
  role text check (role in ('bf', 'gf')),
  appearance jsonb,
  last_state jsonb,
  last_seen timestamptz,
  unique (world_id, role)                                                    -- no duplicate roles (nulls are distinct)
);

create table if not exists public.join_attempts (
  user_id uuid not null, at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.worlds enable row level security;
alter table public.members enable row level security;
alter table public.join_attempts enable row level security;
revoke all on public.profiles, public.worlds, public.members, public.join_attempts from anon, authenticated;

-- profile row is created automatically when someone signs up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display'), ''), split_part(new.email, '@', 1), 'Friend'), 24))
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

/* ---------- helpers (not callable by the browser) ---------- */

create or replace function public.my_world_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select world_id from public.members where user_id = auth.uid()
$$;

-- 6 chars from 31 symbols, e.g. SOOTHE-K7F2QX. Rejection sampling keeps every symbol equally likely.
create or replace function public.new_world_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea; b int; code text := ''; i int;
begin
  while length(code) < 6 loop
    bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    for i in 0..15 loop
      b := get_byte(bytes, i);
      if b < 248 and length(code) < 6 then code := code || substr(alphabet, (b % 31) + 1, 1); end if;
    end loop;
  end loop;
  return 'SOOTHE-' || code;
end $$;

create or replace function public.valid_look(p_role text, p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  if p_role = 'bf' then
    if not (p ->> 'hair' = any (array['short','quiff','curly','messy']) and p ->> 'bottom' = any (array['jeans','shorts'])) then return false; end if;
  elsif p_role = 'gf' then
    if not (p ->> 'hair' = any (array['long','ponytail','bob','bun']) and p ->> 'bottom' = any (array['skirt','jeans','shorts'])) then return false; end if;
  else return false; end if;
  if not (p ->> 'top' = any (array['tee','sweater','hoodie'])) then return false; end if;
  foreach k in array array['skin','hairColor','topColor','bottomColor','shoeColor'] loop
    if coalesce(p ->> k, '') !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  end loop;
  return true;
end $$;

create or replace function public.clean_look(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('hair', p ->> 'hair', 'top', p ->> 'top', 'bottom', p ->> 'bottom', 'skin', p ->> 'skin',
    'hairColor', p ->> 'hairColor', 'topColor', p ->> 'topColor', 'bottomColor', p ->> 'bottomColor', 'shoeColor', p ->> 'shoeColor')
$$;

create or replace function public.need_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  return auth.uid();
end $$;

/* ---------- API ---------- */

create or replace function public.my_world() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.need_user(); w public.worlds; me public.members;
begin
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
      i := i + 1; if i > 8 then raise exception 'Could not make a code. Please try again.'; end if;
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
  if exists (select 1 from public.members where user_id = uid) then raise exception 'You are already part of a world.'; end if;
  v_code := upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g'));
  if v_code not like 'SOOTHE-%' then v_code := 'SOOTHE-' || v_code; end if;
  select * into w from public.worlds where worlds.code = v_code for update; -- serialises concurrent joins
  -- one answer for "no such world" and "already full", so the form can't be used to probe for worlds
  if not found or (select count(*) from public.members where world_id = w.id) >= 2 then
    return jsonb_build_object('error', 'We couldn''t open a world with that code.');
  end if;
  insert into public.members (world_id, user_id) values (w.id, uid);
  return public.my_world();
end $$;

create or replace function public.set_role(p_role text, p_look jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); me public.members;
begin
  select * into me from public.members where user_id = uid for update;
  if not found then raise exception 'Create or join a world first.'; end if;
  if me.role is not null then raise exception 'Your role is already chosen.'; end if;
  if p_role not in ('bf', 'gf') then raise exception 'Choose boyfriend or girlfriend.'; end if;
  if not public.valid_look(p_role, p_look) then raise exception 'That look is not available.'; end if;
  begin
    update public.members set role = p_role, appearance = public.clean_look(p_look) where user_id = uid;
  exception when unique_violation then raise exception 'That role is already taken in this world.';
  end;
  return public.my_world();
end $$;

create or replace function public.set_look(p_look jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); me public.members;
begin
  select * into me from public.members where user_id = uid;
  if not found or me.role is null then raise exception 'Choose your role first.'; end if;
  if not public.valid_look(me.role, p_look) then raise exception 'That look is not available.'; end if;
  update public.members set appearance = public.clean_look(p_look) where user_id = uid;
  return public.my_world();
end $$;

create or replace function public.leave_world() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); me public.members;
begin
  select * into me from public.members where user_id = uid;
  if not found then return null; end if;
  if me.role is not null then raise exception 'You can only leave before choosing a role.'; end if;
  delete from public.members where user_id = uid;
  delete from public.worlds w where w.id = me.world_id and not exists (select 1 from public.members m where m.world_id = w.id);
  return null;
end $$;

-- the browser saves its position every few seconds; values are clamped here, not trusted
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
    'po', case when p_state ->> 'po' in ('stand','crouch','sit','lie') then p_state ->> 'po' else 'stand' end);
  update public.members set last_state = s, last_seen = now() where user_id = uid;
end $$;

revoke all on function public.my_world_id(), public.new_world_code(), public.valid_look(text, jsonb), public.clean_look(jsonb), public.need_user() from public, anon, authenticated;
revoke all on function public.my_world(), public.create_world(), public.join_world(text), public.set_role(text, jsonb),
  public.set_look(jsonb), public.leave_world(), public.save_state(jsonb) from public, anon;
grant execute on function public.my_world(), public.create_world(), public.join_world(text), public.set_role(text, jsonb),
  public.set_look(jsonb), public.leave_world(), public.save_state(jsonb) to authenticated;

/* ---------- Realtime: a private channel per world, members only ---------- */
-- topic is 'world:<world id>'. Broadcast and presence both ride on realtime.messages.
drop policy if exists "soothe members listen" on realtime.messages;
drop policy if exists "soothe members speak" on realtime.messages;
create policy "soothe members listen" on realtime.messages for select to authenticated
  using ((select realtime.topic()) = 'world:' || public.my_world_id()::text);
create policy "soothe members speak" on realtime.messages for insert to authenticated
  with check ((select realtime.topic()) = 'world:' || public.my_world_id()::text);
grant execute on function public.my_world_id() to authenticated; -- policies run as the caller
