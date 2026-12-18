-- ============================================================
--  Secret Santa – Play & Win  |  Supabase / PostgreSQL schema
--  Run this whole file once in: Supabase Dashboard > SQL Editor
--  Safe to re-run (it drops and recreates the game objects).
-- ============================================================

create extension if not exists pgcrypto;

drop function if exists public.do_spin(uuid);
drop function if exists public.reset_game();
drop table if exists public.participants cascade;
drop table if exists public.game_settings cascade;

-- ------------------------------------------------------------
-- Game settings (single row)
-- ------------------------------------------------------------
create table public.game_settings (
  id     int primary key default 1 check (id = 1),
  status text not null default 'setup' check (status in ('setup', 'open', 'closed'))
);
insert into public.game_settings (id, status) values (1, 'setup');

-- ------------------------------------------------------------
-- Participants
--   access_code : one personal login code per person (handed out by admin)
--   has_spun    : permanent one-spin-only flag
--   assigned_to : the person this participant is Secret Santa for
-- ------------------------------------------------------------
create table public.participants (
  id              uuid primary key default gen_random_uuid(),
  sort_order      serial,
  name            text not null check (length(trim(name)) between 1 and 40),
  access_code     text not null,
  has_spun        boolean not null default false,
  assigned_to     uuid references public.participants (id) on delete restrict,
  spun_at         timestamptz,
  failed_attempts int not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),

  constraint no_self_assignment check (assigned_to is null or assigned_to <> id),
  constraint spun_matches_assignment check (has_spun = (assigned_to is not null))
);

-- Names are unique (case-insensitive) and access codes are unique.
create unique index participants_name_key        on public.participants (lower(trim(name)));
create unique index participants_access_code_key on public.participants (access_code);

-- Hard database guarantee: a person can be assigned to at most ONE Secret Santa.
create unique index participants_assigned_to_key on public.participants (assigned_to)
  where assigned_to is not null;

-- ------------------------------------------------------------
-- Security: nothing is readable from the browser.
-- RLS is on with NO policies, and anon/authenticated have no grants.
-- Only the server (service_role key, kept in Vercel env vars) can touch data.
-- ------------------------------------------------------------
alter table public.game_settings enable row level security;
alter table public.participants  enable row level security;

revoke all on public.game_settings from anon, authenticated;
revoke all on public.participants  from anon, authenticated;
grant  all on public.game_settings to service_role;
grant  all on public.participants  to service_role;

-- ------------------------------------------------------------
-- do_spin : the atomic, server-side winner selection
--
--  * A transaction-level advisory lock serialises every spin, so two people
--    spinning at the same instant are processed one after the other.
--  * Rejects: game not open, unknown person, person who already spun.
--  * Eligible = everyone except yourself and except names already assigned.
--  * Dead-end protection: if exactly one person is still waiting to spin and
--    their own name is still unassigned, that name MUST be given to the current
--    spinner, otherwise the last person could only ever draw themselves.
--    (This is the only situation in which the draw is not purely random, and it
--    guarantees all participants can always finish.)
-- ------------------------------------------------------------
create function public.do_spin(p_participant uuid)
returns table (assigned_id uuid, assigned_name text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status          text;
  v_me              public.participants%rowtype;
  v_total           int;
  v_waiting_others  int;
  v_lone_waiting    uuid;
  v_pick            uuid;
begin
  perform pg_advisory_xact_lock(727001);

  select status into v_status from public.game_settings where id = 1;
  if v_status is distinct from 'open' then
    raise exception 'GAME_NOT_OPEN';
  end if;

  select * into v_me from public.participants where id = p_participant;
  if not found then
    raise exception 'UNKNOWN_PARTICIPANT';
  end if;
  if v_me.has_spun then
    raise exception 'ALREADY_SPUN';
  end if;

  select count(*) into v_total from public.participants;
  if v_total < 2 then
    raise exception 'NOT_ENOUGH_PLAYERS';
  end if;

  -- Others who have not spun yet
  select count(*), (array_agg(id))[1]
    into v_waiting_others, v_lone_waiting
    from public.participants
   where not has_spun and id <> p_participant;

  -- Dead-end guard (see header comment)
  if v_waiting_others = 1 and not exists (
       select 1 from public.participants a where a.assigned_to = v_lone_waiting
     ) then
    v_pick := v_lone_waiting;
  else
    select c.id into v_pick
      from public.participants c
     where c.id <> p_participant
       and not exists (select 1 from public.participants a where a.assigned_to = c.id)
     order by random()
     limit 1;
  end if;

  if v_pick is null then
    raise exception 'NO_ELIGIBLE_PARTICIPANT';
  end if;

  update public.participants
     set has_spun = true, assigned_to = v_pick, spun_at = now()
   where id = p_participant;

  return query
    select p.id, p.name from public.participants p where p.id = v_pick;
end;
$$;

-- ------------------------------------------------------------
-- reset_game : wipes all spins/assignments (keeps names + codes)
-- ------------------------------------------------------------
create function public.reset_game()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(727001);
  update public.participants
     set has_spun = false, assigned_to = null, spun_at = null;
  update public.game_settings set status = 'setup' where id = 1;
end;
$$;

revoke all on function public.do_spin(uuid)  from public, anon, authenticated;
revoke all on function public.reset_game()   from public, anon, authenticated;
grant execute on function public.do_spin(uuid)  to service_role;
grant execute on function public.reset_game()   to service_role;

-- ------------------------------------------------------------
-- Seed the 8 team members. Access codes are random; the admin dashboard
-- shows them so you can send each person their own code.
-- ------------------------------------------------------------
insert into public.participants (name, access_code)
select n,
       upper(substr(translate(encode(gen_random_bytes(8), 'hex'), '01ilo', 'ZXKMQ'), 1, 6))
from unnest(array['Omkar','Pranali','Prajakta','Paras','Anubha','Makhrand','Jyoti','Deepak']) as n;
