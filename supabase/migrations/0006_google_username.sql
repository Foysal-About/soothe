-- Google sign-in and usernames. Run once in the Supabase SQL Editor after 0005.
-- The auth.users UUID stays the permanent identity; a username is only a unique label on the profile.
-- A player's world is members.user_id (unique), so "the world to return to" is always my_world(); no extra column is needed.
-- Tables keep RLS on with no policies: the browser touches only its own row, through the functions below (auth.uid()).

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
create unique index if not exists profiles_username_key on public.profiles (username);
alter table public.profiles drop constraint if exists profiles_username_shape;
alter table public.profiles add constraint profiles_username_shape check (username is null or username ~ '^[a-z0-9_.-]{3,20}$');

-- old player-ID accounts already have a name: keep it as their username (their sign-in email carries the ID)
update public.profiles p set username = lower(p.display)
from auth.users u
where u.id = p.id and p.username is null and u.email like '%@%players.soothe.app' and lower(p.display) ~ '^[a-z0-9_.-]{3,20}$'
  and not exists (select 1 from public.profiles q where q.username = lower(p.display))
  -- two old accounts with one name (prom@players and prom@free.players): neither is picked, both choose on the username screen
  and (select count(*) from public.profiles q where lower(q.display) = lower(p.display)) = 1;

-- a Google sign-up brings its name and picture; the username is chosen later, once
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display, avatar_url)
  values (new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display'), ''), nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1), 'Friend'), 24),
    case when coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture') ~ '^https://' then left(coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'), 500) end)
  on conflict do nothing;
  return new;
end $$;

create or replace function public.my_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); p public.profiles;
begin
  insert into public.profiles (id) values (uid) on conflict do nothing;
  select * into p from public.profiles where id = uid;
  return jsonb_build_object('username', p.username, 'display', p.display, 'avatar_url', p.avatar_url);
end $$;

-- first choice or a later change; the name is also what the partner sees
create or replace function public.set_username(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); n text := lower(trim(coalesce(p_name, '')));
begin
  if n !~ '^[a-z0-9_.-]{3,20}$' then return jsonb_build_object('error', 'Use 3 to 20 letters, numbers, dots, dashes or underscores.'); end if;
  if n = any (array['admin', 'soothe', 'support', 'system', 'moderator', 'momo', 'paapie']) then return jsonb_build_object('error', 'That name is reserved. Try another.'); end if;
  insert into public.profiles (id) values (uid) on conflict do nothing;
  begin
    update public.profiles set username = n, display = n where id = uid;
  exception when unique_violation then
    return jsonb_build_object('error', 'That username is taken. Try another.');
  end;
  return public.my_profile();
end $$;

revoke all on function public.my_profile(), public.set_username(text) from public, anon;
grant execute on function public.my_profile(), public.set_username(text) to authenticated;
