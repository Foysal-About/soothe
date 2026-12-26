-- Meadowbrook Dairy: the couple's farm, kept with the world so both partners (and any of their devices) find the same herd.
-- Run once in the Supabase SQL Editor after 0008. Same model as before: no table the browser can touch, only these
-- SECURITY DEFINER functions. The game sends the whole farm (a few kilobytes of JSON) at most once a minute while it
-- changes; the server keeps it only if it is an object under 64 KB with a higher revision than the saved one, and takes
-- at most one save per world every 5 seconds. The farm is simulated in the players' browsers (like the rest of the game),
-- so the client checks the rules; this keeps outsiders out and an old copy from overwriting a newer one.

alter table public.worlds add column if not exists farm jsonb;
alter table public.worlds add column if not exists farm_rev bigint not null default 0;
alter table public.worlds add column if not exists farm_at timestamptz;

-- the farm of the caller's world (null when there is none yet, or when not in a world)
create or replace function public.world_farm() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.need_user(); f jsonb;
begin
  select w.farm into f from public.worlds w join public.members m on m.world_id = w.id where m.user_id = uid;
  return f;
end $$;

-- save the farm; returns {rev} (the revision kept) or {error}
create or replace function public.save_farm(p_farm jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); wid uuid; rev bigint; old bigint; at timestamptz;
begin
  select world_id into wid from public.members where user_id = uid;
  if wid is null then return jsonb_build_object('error', 'Join a world first.'); end if;
  if p_farm is null or jsonb_typeof(p_farm) <> 'object' or coalesce(p_farm ->> 'v', '') <> '1' then return jsonb_build_object('error', 'Not a farm.'); end if;
  if octet_length(p_farm::text) > 65536 then return jsonb_build_object('error', 'The farm is too big to save.'); end if;
  if coalesce(p_farm ->> 'rev', '') !~ '^[0-9]{1,12}$' then return jsonb_build_object('error', 'Not a farm.'); end if;
  rev := (p_farm ->> 'rev')::bigint;
  select farm_rev, farm_at into old, at from public.worlds where id = wid for update;
  if at is not null and at > now() - interval '5 seconds' then return jsonb_build_object('error', 'Saved a moment ago.'); end if;
  if rev <= old then return jsonb_build_object('rev', old); end if;
  update public.worlds set farm = p_farm, farm_rev = rev, farm_at = now() where id = wid;
  return jsonb_build_object('rev', rev);
end $$;

revoke all on function public.world_farm(), public.save_farm(jsonb) from public, anon;
grant execute on function public.world_farm(), public.save_farm(jsonb) to authenticated;
