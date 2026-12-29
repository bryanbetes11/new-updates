-- Coverage and introduction decisions are independent of setlist submission.
-- No mutation here changes an assignment, deadline, approval or notification.
create schema if not exists private;

create table public.event_role_targets (
  event_id uuid primary key references public.events(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  targets jsonb not null check (jsonb_typeof(targets) = 'object' and octet_length(targets::text) <= 16384),
  updated_at timestamptz not null default now()
);
create index event_role_targets_org on public.event_role_targets(org_id);

create table public.song_introductions (
  song_id uuid primary key references public.songs(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  is_active boolean not null,
  updated_at timestamptz not null default now()
);
create index song_introductions_org on public.song_introductions(org_id, is_active);

create table public.meeting_setlists (
  setlist_id uuid primary key references public.setlists(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  approved boolean not null,
  plan jsonb not null check (jsonb_typeof(plan) = 'array' and jsonb_array_length(plan) between 1 and 500 and octet_length(plan::text) <= 262144),
  updated_at timestamptz not null default now()
);
create index meeting_setlists_org on public.meeting_setlists(org_id, event_id);
create index meeting_setlists_event on public.meeting_setlists(event_id);

create table public.member_setlist_readiness (
  setlist_id uuid not null references public.setlists(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  readiness text not null check (readiness in ('reviewed','practiced','needs_help')),
  version text not null check (length(version) between 1 and 8192),
  updated_at timestamptz not null default now(),
  primary key (setlist_id, user_id)
);
create index member_setlist_readiness_org on public.member_setlist_readiness(org_id, event_id);
create index member_setlist_readiness_event on public.member_setlist_readiness(event_id);
create index member_setlist_readiness_user on public.member_setlist_readiness(user_id);

alter table public.event_role_targets enable row level security;
alter table public.song_introductions enable row level security;
alter table public.meeting_setlists enable row level security;
alter table public.member_setlist_readiness enable row level security;

revoke all on public.event_role_targets, public.song_introductions, public.meeting_setlists, public.member_setlist_readiness from public, anon, authenticated;
grant select, insert, update on public.event_role_targets, public.song_introductions, public.meeting_setlists, public.member_setlist_readiness to authenticated;

-- Invoker access keeps the existing tenant, event and roster policies in force.
create function private.planning_service_open(p_event uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.events e
    where e.id=p_event and e.org_id=public.auth_org_id() and e.lifecycle_override is distinct from 'completed'
      and (e.event_date + coalesce(e.end_time,e.start_time,'23:59'::time)) at time zone 'Asia/Manila' > now()
  );
$$;

create function private.planning_on_team(p_event uuid, p_lead_only boolean) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.event_assignments a
    join public.roles r on r.id=a.role_id
    join public.profiles p on p.id=a.user_id and p.org_id=a.org_id
    join public.events e on e.id=a.event_id and e.org_id=a.org_id
    where a.org_id=public.auth_org_id() and a.event_id=p_event and a.user_id=auth.uid()
      and a.status='confirmed' and p.ministry_status='active'
      and r.name not in ('All Members','Participant') and (not p_lead_only or r.name='Song Leader')
      and not exists (
        select 1 from public.user_availability u
        where u.org_id=a.org_id and u.user_id=a.user_id and u.status='approved' and coalesce(u.request_type,'leave')='leave'
          and ((u.leave_type='range' and e.event_date between u.start_date and u.end_date)
            or (coalesce(u.leave_type,'single') <> 'range' and u.unavailable_date=e.event_date))
      )
  );
$$;

create function private.planning_set(p_set uuid, p_event uuid, p_approved boolean) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.setlists s
    where s.id=p_set and s.event_id=p_event and s.org_id=public.auth_org_id()
      and (s.status='approved')=p_approved
  );
$$;

revoke all on function private.planning_service_open(uuid), private.planning_on_team(uuid,boolean),
  private.planning_set(uuid,uuid,boolean) from public, anon;
grant execute on function private.planning_service_open(uuid), private.planning_on_team(uuid,boolean),
  private.planning_set(uuid,uuid,boolean) to authenticated;

create policy "Leadership sets coverage for upcoming services" on public.event_role_targets
for all to authenticated
using (org_id=(select public.auth_org_id()) and (select public.auth_is_org_leader()))
with check (org_id=(select public.auth_org_id()) and (select public.auth_is_org_leader()) and private.planning_service_open(event_id));

create policy "Team sees introductions" on public.song_introductions
for select to authenticated using (org_id=(select public.auth_org_id()));
create policy "Leadership manages introductions" on public.song_introductions
for all to authenticated
using (org_id=(select public.auth_org_id()) and (select public.auth_is_org_leader()))
with check (org_id=(select public.auth_org_id()) and (select public.auth_is_org_leader())
  and exists (select 1 from public.songs s where s.id=song_introductions.song_id and s.org_id=song_introductions.org_id));

create policy "Confirmed team reads approved comparisons" on public.meeting_setlists
for select to authenticated using (
  org_id=(select public.auth_org_id()) and approved and private.planning_on_team(event_id,false)
  and private.planning_set(setlist_id,event_id,true)
);
create policy "Leaders save service comparisons" on public.meeting_setlists
for all to authenticated
using (org_id=(select public.auth_org_id()) and ((select public.auth_is_org_leader()) or (select public.auth_is_org_admin()) or private.planning_on_team(event_id,true)))
with check (org_id=(select public.auth_org_id()) and ((select public.auth_is_org_leader()) or (select public.auth_is_org_admin()) or private.planning_on_team(event_id,true))
  and private.planning_service_open(event_id) and private.planning_set(setlist_id,event_id,approved));

create policy "Leaders see team readiness" on public.member_setlist_readiness
for select to authenticated using (org_id=(select public.auth_org_id()) and ((select public.auth_is_org_leader()) or (select public.auth_is_org_admin()) or private.planning_on_team(event_id,true)));
create policy "Confirmed members report only their own readiness" on public.member_setlist_readiness
for all to authenticated
using (org_id=(select public.auth_org_id()) and user_id=(select auth.uid()))
with check (org_id=(select public.auth_org_id()) and user_id=(select auth.uid())
  and private.planning_service_open(event_id) and private.planning_set(setlist_id,event_id,true)
  and private.planning_on_team(event_id,false));
