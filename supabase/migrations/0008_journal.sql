-- A journal the two of you share: short pages either partner writes, kept with the world, readable on any device.
-- Run once in the Supabase SQL Editor after 0007. Same model as before: RLS on with no policies, so the browser can
-- only reach the table through these SECURITY DEFINER functions. Writes are rare (a person writes a page) and limited:
-- 280 characters, one page per 5 seconds, 40 per person per day, the newest 200 kept per world. Failures come back as {error}.

create table if not exists public.journal (
  id bigserial primary key,
  world_id uuid not null references public.worlds(id) on delete cascade,
  author uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists journal_world_idx on public.journal (world_id, id desc);
create index if not exists journal_author_idx on public.journal (author, created_at desc);
alter table public.journal enable row level security;
revoke all on public.journal from anon, authenticated;

-- the newest 100 pages of the caller's world, newest first ([] when not in a world)
create or replace function public.world_journal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.need_user(); wid uuid;
begin
  select world_id into wid from public.members where user_id = uid;
  if wid is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', j.id, 'body', j.body, 'at', floor(extract(epoch from j.created_at)), 'mine', j.author = uid,
      'by', coalesce(p.username, p.display, 'Friend')) order by j.id desc)
    from (select * from public.journal where world_id = wid order by id desc limit 100) j left join public.profiles p on p.id = j.author), '[]'::jsonb);
end $$;

create or replace function public.add_note(p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user(); wid uuid; b text;
begin
  select world_id into wid from public.members where user_id = uid;
  if wid is null then return jsonb_build_object('error', 'Join a world first.'); end if;
  b := left(btrim(regexp_replace(coalesce(p_body, ''), '[[:cntrl:]]+', ' ', 'g')), 280);
  if char_length(b) = 0 then return jsonb_build_object('error', 'Write a few words first.'); end if;
  if exists (select 1 from public.journal where author = uid and created_at > now() - interval '5 seconds') then return jsonb_build_object('error', 'One moment, the ink is still wet.'); end if;
  if (select count(*) from public.journal where author = uid and created_at > now() - interval '1 day') >= 40 then return jsonb_build_object('error', 'That is a lot of pages for one day. Write more tomorrow.'); end if;
  insert into public.journal (world_id, author, body) values (wid, uid, b);
  delete from public.journal where world_id = wid and id < (select min(id) from (select id from public.journal where world_id = wid order by id desc limit 200) k);
  return public.world_journal();
end $$;

-- only your own pages can be taken out
create or replace function public.delete_note(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.need_user();
begin
  delete from public.journal where id = p_id and author = uid;
  return public.world_journal();
end $$;

revoke all on function public.world_journal(), public.add_note(text), public.delete_note(bigint) from public, anon;
grant execute on function public.world_journal(), public.add_note(text), public.delete_note(bigint) to authenticated;
