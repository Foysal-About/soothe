-- Save where the couple left off, not only the position: the seat each one was in (swing, boat, car, tandem,
-- or a bench as posture 'perch'), where the car, tandem and boat were, the chain, flight and the jungle's progress.
-- Run once in the Supabase SQL Editor after 0006. Every extra field is optional, clamped, and dropped when it is junk.

-- a number from the state, clamped to [lo, hi]; null when missing or not a number
create or replace function public.state_num(p jsonb, k text, lo float8, hi float8) returns float8
language sql immutable set search_path = '' as $$
  select case when coalesce(p ->> k, '') ~ '^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$' then greatest(lo, least(hi, (p ->> k)::float8)) end
$$;
revoke all on function public.state_num(jsonb, text, float8, float8) from public, anon, authenticated;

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
    'po', case when p_state ->> 'po' in ('stand','crouch','sit','lie','perch') then p_state ->> 'po' else 'stand' end,
    'kb', case when coalesce(p_state ->> 'kb', '') ~ '^[0-9]{1,4}$' then least(4095, (p_state ->> 'kb')::int) else 0 end,
    'ke', case when coalesce(p_state ->> 'ke', '') ~ '^[0-9]{1,6}$' then (p_state ->> 'ke')::int else 0 end,
    'at', floor(extract(epoch from now())));
  s := s || jsonb_strip_nulls(jsonb_build_object(
    'sg', round(public.state_num(p_state, 'sg', 0, 2)), 'bt', round(public.state_num(p_state, 'bt', 0, 2)),
    'ct', round(public.state_num(p_state, 'ct', 0, 2)), 'yt', round(public.state_num(p_state, 'yt', 0, 2)),
    'bp', public.state_num(p_state, 'bp', 0, 500), 'bd', case when p_state ->> 'bd' = '-1' then -1 when p_state ? 'bd' then 1 end,
    'cx', public.state_num(p_state, 'cx', -460, 460), 'cz', public.state_num(p_state, 'cz', -460, 460), 'cw', public.state_num(p_state, 'cw', -10000, 10000),
    'yx', public.state_num(p_state, 'yx', -460, 460), 'yz', public.state_num(p_state, 'yz', -460, 460), 'yw', public.state_num(p_state, 'yw', -10000, 10000),
    'ch', case when p_state ->> 'ch' = '1' then 1 end, 'fl', case when p_state ->> 'fl' = '1' then 1 end,
    'jc', round(public.state_num(p_state, 'jc', 0, 32767))));
  update public.members set last_state = s, last_seen = now() where user_id = uid;
end $$;
