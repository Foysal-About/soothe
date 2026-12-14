-- Prom and Joy are ordinary players now: anyone may sign up as "prom" or "joy" and pair up with a room code.
-- Run once in the Supabase SQL Editor after 0004. Every couple rule in 0002-0004 asks is_couple(), so it
-- answers false from here on; the guard on sign-ups is dropped. An old SOOTHE-PRMJOY room is left as it is.
drop trigger if exists guard_couple on auth.users;
drop function if exists public.guard_couple();

create or replace function public.is_couple(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select false $$;
