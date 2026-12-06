-- Run after 0002. Prom is always the girl (gf), Joy always the boy (bf): the roles are set for them, nothing to pick.
create or replace function public.couple_world() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wid uuid;
begin
  if not public.is_couple(uid) then return; end if;
  insert into public.worlds (code, created_by) values ('SOOTHE-PRMJOY', uid) on conflict (code) do nothing;
  select id into wid from public.worlds where code = 'SOOTHE-PRMJOY' for update;
  delete from public.members m where m.world_id = wid and not public.is_couple(m.user_id);
  if not exists (select 1 from public.members where user_id = uid and world_id = wid) then
    delete from public.members where user_id = uid;
    insert into public.members (world_id, user_id) values (wid, uid);
  end if;
  update public.members m set role = case lower((select email from auth.users where id = m.user_id))
      when 'prom@players.soothe.app' then 'gf' else 'bf' end
    where m.user_id = uid and m.role is distinct from case lower((select email from auth.users where id = m.user_id))
      when 'prom@players.soothe.app' then 'gf' else 'bf' end;
end $$;
