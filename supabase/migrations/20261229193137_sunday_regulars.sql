-- Sunday defaults may be overridden for a specific instrument and calendar quarter.
-- The roster is still the source of truth. Only rows created here may be undone here.
create schema if not exists sunday_planning;
revoke all on schema sunday_planning from public, anon, authenticated;
grant usage on schema sunday_planning to authenticated;

create table public.sunday_regulars (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  quarter_start date check (quarter_start is null or (isfinite(quarter_start)
    and quarter_start=date_trunc('quarter',quarter_start::timestamp)::date)),
  excluded_event_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
create unique index sunday_default_role on public.sunday_regulars(org_id,role_id) where quarter_start is null;
create unique index sunday_default_member on public.sunday_regulars(org_id,user_id) where quarter_start is null;
create unique index sunday_quarter_role on public.sunday_regulars(org_id,role_id,quarter_start) where quarter_start is not null;
create unique index sunday_quarter_member on public.sunday_regulars(org_id,user_id,quarter_start) where quarter_start is not null;
create table public.sunday_regular_assignments (
  assignment_id uuid primary key references public.event_assignments(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade
);
create index sunday_regular_slots_by_member on public.sunday_regular_assignments(org_id,user_id,role_id);
create index sunday_regular_slots_by_event on public.sunday_regular_assignments(event_id);
alter table public.sunday_regulars enable row level security;
alter table public.sunday_regular_assignments enable row level security;
revoke all on public.sunday_regulars, public.sunday_regular_assignments from public, anon, authenticated;
grant select on public.sunday_regulars, public.sunday_regular_assignments to authenticated;
create policy "Leaders see their Sunday regulars" on public.sunday_regulars for select to authenticated
  using (org_id=(select public.auth_org_id()) and (select public.auth_is_org_leader()));
create policy "Leaders see their automatic slots" on public.sunday_regular_assignments for select to authenticated
  using (org_id=(select public.auth_org_id()) and (select public.auth_is_org_leader()));

create function sunday_planning.eligible(church uuid, member uuid, job uuid) returns boolean
language sql stable set search_path='' as $$
  select exists (
    select 1 from public.profiles p
    join public.user_roles ur on ur.user_id=p.id and ur.org_id=p.org_id
    join public.roles r on r.id=ur.role_id
    where p.org_id=church and p.id=member and p.ministry_status='active' and r.id=job
      and not r.is_leadership and r.name not in ('All Members','Participant')
      and not exists (select 1 from public.organization_member_settings s
        where s.org_id=church and s.user_id=member and not s.include_in_assignments)
  )
$$;

create function sunday_planning.covers(u public.user_availability, day_of_service date) returns boolean
language sql immutable set search_path='' as $$
  select exists (
    select 1 from (select
      case when u.leave_type='range' then u.start_date else u.unavailable_date end first_day,
      case when u.leave_type='range' then u.end_date else u.unavailable_date end last_day) dates
    where last_day is not null and day_of_service>=first_day and (day_of_service<=last_day or (u.is_recurring and case u.recurrence_type
        when 'weekly' then (day_of_service-first_day)%7 <= last_day-first_day
        when 'biweekly' then (day_of_service-first_day)%14 <= last_day-first_day
        when 'monthly' then exists (
          select 1 from generate_series(0,least(last_day-first_day,61)) n
            where extract(day from day_of_service-n)=extract(day from first_day))
        else false end))
  )
$$;

create function sunday_planning.unavailable(church uuid, member uuid, service uuid, leader boolean) returns boolean
language sql stable set search_path='' as $$
  select exists (
    select 1 from public.events e where e.org_id=church and
      (e.id=service or (not leader and e.linked_event_id=service and e.event_type='Rehearsals'))
      and exists (select 1 from public.user_availability u where u.org_id=church and u.user_id=member
        and u.status='approved' and coalesce(u.request_type,'leave')='leave' and sunday_planning.covers(u,e.event_date))
  )
$$;

-- Use the same upper median as Team Planning for backup vocals without a saved target.
create function sunday_planning.backup_limit(church uuid, job uuid) returns integer
language sql stable set search_path='' as $$
  select greatest(1, (array_agg(n order by n))[count(*)::integer / 2 + 1])
  from (
    select count(distinct a.user_id) filter(where a.role_id=job)::integer n
    from public.events e
    join public.event_assignments a on a.event_id=e.id and a.org_id=church and a.status<>'declined'
    join public.roles r on r.id=a.role_id
    where e.org_id=church and e.event_type='Sunday Service'
      and e.event_date between timezone('Asia/Manila',now())::date-90 and timezone('Asia/Manila',now())::date-1
      and not r.is_leadership and r.name not in ('Song Leader','Participant','All Members')
    group by e.id,e.event_date,e.start_time order by e.event_date desc,e.start_time,e.id limit 8
  ) dates
$$;

-- A quarterly choice supersedes the default even on a Sunday the leader skipped.
create function sunday_planning.effective_rule(church uuid, job uuid, on_day date)
returns uuid language sql stable set search_path='' as $$
  select id from public.sunday_regulars where org_id=church and role_id=job
    and (quarter_start is null or quarter_start=date_trunc('quarter',on_day::timestamp)::date)
  order by quarter_start nulls last limit 1
$$;

-- Called only by the scoped rule action and schedule/availability triggers.
create function sunday_planning.fill(service uuid, rule uuid) returns integer
language plpgsql set search_path='' as $$
declare
  e public.events%rowtype;
  reg public.sunday_regulars%rowtype;
  job text;
  seats integer;
  inserted uuid;
begin
  select * into reg from public.sunday_regulars where id=rule;
  if not found then return 0; end if;
  select * into e from public.events where id=service and org_id=reg.org_id for no key update;
  if not found or e.event_type<>'Sunday Service' or extract(isodow from e.event_date)<>7
    or e.lifecycle_override='completed'
    or (e.event_date+coalesce(e.start_time,'23:59'::time)) at time zone 'Asia/Manila' <= now()
    or e.id=any(reg.excluded_event_ids)
    or sunday_planning.effective_rule(reg.org_id,reg.role_id,e.event_date) is distinct from reg.id
    or not sunday_planning.eligible(reg.org_id,reg.user_id,reg.role_id) then return 0; end if;
  select name into job from public.roles where id=reg.role_id;
  if e.song_leader_id=reg.user_id or (job='Song Leader' and e.song_leader_id is not null)
    or sunday_planning.unavailable(reg.org_id,reg.user_id,e.id,job='Song Leader') then return 0; end if;
  select (t.targets->>reg.role_id::text)::integer into seats from public.event_role_targets t
    where t.event_id=e.id and t.org_id=reg.org_id;
  seats:=case when job='Backup Vocals' then coalesce(seats,sunday_planning.backup_limit(reg.org_id,reg.role_id))
    else least(1,seats) end;
  if seats <= (select count(*) from public.event_assignments a where a.event_id=e.id
    and a.org_id=reg.org_id and a.role_id=reg.role_id and (job<>'Backup Vocals' or a.status<>'declined'))
    then return 0; end if;
  -- Leave declined invitations, swaps and manual bookings alone. Check both the
  -- service date and any rehearsal to which the normal insert trigger will copy.
  if exists (
    select 1 from public.events d where d.org_id=reg.org_id
      and (d.id=e.id or (job<>'Song Leader' and d.event_type='Rehearsals' and d.linked_event_id=e.id))
      and (d.lifecycle_override='completed'
        or (d.event_date+coalesce(d.end_time,d.start_time,'23:59'::time)) at time zone 'Asia/Manila' <= now()
        or exists (
          select 1 from public.event_assignments a
          join public.events day on day.id=a.event_id and day.org_id=a.org_id
          join public.roles r on r.id=a.role_id
          where a.org_id=reg.org_id and a.user_id=reg.user_id and day.event_date=d.event_date
            and ((a.status='declined' and day.id=d.id) or
              (a.status<>'declined' and not r.is_leadership and r.name not in ('Participant','All Members')
                and not (d.id<>e.id and day.id=d.id and a.role_id=reg.role_id)))
        ))
  ) then return 0; end if;
  insert into public.event_assignments(org_id,event_id,user_id,role_id,status)
    values(reg.org_id,e.id,reg.user_id,reg.role_id,'pending')
    on conflict(event_id,user_id,role_id) do nothing returning id into inserted;
  if inserted is null then return 0; end if;
  insert into public.sunday_regular_assignments(assignment_id,org_id,event_id,user_id,role_id)
    values(inserted,reg.org_id,e.id,reg.user_id,reg.role_id);
  return 1;
end;
$$;

-- Never treat a replacement or a swapped assignment as the regular's booking.
create function sunday_planning.detach() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.sunday_regular_assignments where assignment_id=old.id;
  return new;
end;
$$;
create trigger detach_reassigned_regular after update of user_id,role_id,event_id on public.event_assignments
  for each row when (old.user_id is distinct from new.user_id or old.role_id is distinct from new.role_id
    or old.event_id is distinct from new.event_id) execute function sunday_planning.detach();

-- Removing a rule withdraws only untouched pending requests. A subsequently
-- approved absence can also free that member's future automatic confirmation.
-- Do not cascade into a swap request, a hand-added rehearsal or a past service.
create function sunday_planning.release_slot(slot_id uuid, absence boolean) returns integer
language plpgsql set search_path='' as $$
declare removed integer;
begin
  delete from public.event_assignments a using public.sunday_regular_assignments s, public.events e
    where s.assignment_id=slot_id and a.id=s.assignment_id and e.id=s.event_id
      and a.event_id=s.event_id and a.org_id=s.org_id and e.org_id=s.org_id
      and a.user_id=s.user_id and a.role_id=s.role_id
      and (a.status='pending' or (absence and a.status='confirmed'))
      and e.lifecycle_override is distinct from 'completed'
      and (e.event_date+coalesce(e.start_time,'23:59'::time)) at time zone 'Asia/Manila' > now()
      and not exists (
        select 1 from public.event_assignments child join public.events r on r.id=child.event_id
        where child.source_assignment_id=a.id and (not child.synced_from_linked_service
          or child.user_id<>s.user_id or child.role_id<>s.role_id or child.status='declined'
          or (not absence and child.status<>'pending') or r.lifecycle_override='completed'
          or (r.event_date+coalesce(r.start_time,'23:59'::time)) at time zone 'Asia/Manila' <= now()))
      and not exists (
        select 1 from public.user_availability u join public.event_assignments related
          on related.id in (u.requester_assignment_id,u.target_assignment_id)
        where related.id=a.id or related.source_assignment_id=a.id);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

create function sunday_planning.set_regular(p_role_id uuid, p_member_id uuid, p_expected_id uuid,
    p_quarter_start date, p_expected_default_id uuid, p_excluded_event_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  church uuid:=public.auth_org_id();
  today date:=timezone('Asia/Manila',now())::date;
  previous public.sunday_regulars%rowtype;
  base public.sunday_regulars%rowtype;
  old_member uuid;
  new_member uuid;
  rule uuid;
  entry record;
  added integer:=0;
  removed integer:=0;
  withdrawn integer;
begin
  if auth.uid() is null or church is null or not coalesce(public.auth_is_org_leader(),false) then
    raise exception 'Leadership access required.' using errcode='42501';
  end if;
  if p_quarter_start is not null and (
      p_quarter_start<>date_trunc('quarter',p_quarter_start::timestamp)::date
      or p_quarter_start<date_trunc('quarter',today::timestamp)::date
      or not isfinite(p_quarter_start)
      or not exists (select 1 from public.roles where id=p_role_id and name in ('Keys','Bass','Guitar','Drums')))
    then raise exception 'Choose a current or future quarter and an instrument.'; end if;
  if p_excluded_event_ids is null or cardinality(p_excluded_event_ids)>0 and
      (p_member_id is null or p_quarter_start is null or cardinality(p_excluded_event_ids)<>(
        select count(*) from public.events e where e.id=any(p_excluded_event_ids)
        and e.org_id=church and e.event_type='Sunday Service' and extract(isodow from e.event_date)=7
        and date_trunc('quarter',e.event_date::timestamp)::date=p_quarter_start
        and e.lifecycle_override is distinct from 'completed'
        and (e.event_date+coalesce(e.start_time,'23:59'::time)) at time zone 'Asia/Manila'>now()))
    then raise exception 'Check skipped Sundays and refresh the schedule.'; end if;

  -- Serialize changes across roles so concurrent edits cannot choose the same
  -- player for an ongoing role and a different quarterly instrument.
  perform pg_advisory_xact_lock(hashtextextended('sunday:'||church::text,0));
  select * into previous from public.sunday_regulars where org_id=church and role_id=p_role_id
    and quarter_start is not distinct from p_quarter_start for update;
  if p_quarter_start is not null then
    select * into base from public.sunday_regulars where org_id=church and role_id=p_role_id
      and quarter_start is null;
  end if;
  if p_expected_id is distinct from previous.id or p_expected_default_id is distinct from base.id
    or (p_member_id is null and previous.id is null)
    then raise exception 'This regular changed. Refresh the roster before saving.'; end if;
  if p_member_id is not null and not sunday_planning.eligible(church,p_member_id,p_role_id)
    then raise exception 'This member is no longer eligible for the role.'; end if;
  if p_member_id is not null and exists(select 1 from public.sunday_regulars
    where org_id=church and user_id=p_member_id and role_id<>p_role_id and (quarter_start is null
      or quarter_start=p_quarter_start or (p_quarter_start is null and quarter_start>=date_trunc('quarter',today::timestamp)::date)))
    then raise exception 'This person already has another regular role during this period.'; end if;
  if previous.user_id=p_member_id and previous.excluded_event_ids=p_excluded_event_ids then
    return jsonb_build_object('added',0,'removed',0,'id',previous.id);
  end if;

  old_member:=coalesce(previous.user_id,base.user_id);
  new_member:=coalesce(p_member_id,base.user_id);
  if previous.id is not null then delete from public.sunday_regulars where id=previous.id; end if;
  if p_member_id is not null then
    insert into public.sunday_regulars(org_id,role_id,user_id,quarter_start,excluded_event_ids)
      values(church,p_role_id,p_member_id,p_quarter_start,p_excluded_event_ids) returning id into rule;
  end if;
  -- A default change never touches a quarter with its own pick. Removing a
  -- quarter restores the default only within that quarter, if there is one.
  perform id from public.events where org_id=church and event_date>=today
    and extract(isodow from event_date)=7
    and (p_quarter_start is null or date_trunc('quarter',event_date::timestamp)::date=p_quarter_start)
    order by id for no key update;
  for entry in select e.id,e.event_date,s.assignment_id from public.events e
    left join public.sunday_regular_assignments s on s.org_id=e.org_id and s.event_id=e.id
      and s.role_id=p_role_id and s.user_id=old_member
    where e.org_id=church and e.event_type='Sunday Service' and extract(isodow from e.event_date)=7
      and e.event_date>=today and e.lifecycle_override is distinct from 'completed'
      and (e.event_date+coalesce(e.start_time,'23:59'::time)) at time zone 'Asia/Manila'>now()
      and case when p_quarter_start is not null then date_trunc('quarter',e.event_date::timestamp)::date=p_quarter_start
        else not exists (select 1 from public.sunday_regulars r where r.org_id=church and r.role_id=p_role_id
          and r.quarter_start=date_trunc('quarter',e.event_date::timestamp)::date) end
    order by e.event_date,e.start_time,e.id
  loop
    if entry.assignment_id is not null and (old_member is distinct from new_member or entry.id=any(p_excluded_event_ids)) then
      withdrawn:=sunday_planning.release_slot(entry.assignment_id,false);
      if withdrawn=0 and entry.id=any(p_excluded_event_ids)
        then raise exception 'This Sunday has a protected assignment. Review it in Coverage first.'; end if;
      removed:=removed+withdrawn;
    end if;
    if new_member is not null and not (entry.id=any(p_excluded_event_ids))
      and (old_member is distinct from new_member or entry.id=any(previous.excluded_event_ids)) then
      added:=added+sunday_planning.fill(entry.id,coalesce(rule,base.id));
    end if;
  end loop;
  return jsonb_build_object('added',added,'removed',removed,'id',rule);
end;
$$;

create function public.set_sunday_regular(p_role_id uuid, p_member_id uuid, p_expected_id uuid,
    p_quarter_start date default null, p_expected_default_id uuid default null, p_excluded_event_ids uuid[] default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select sunday_planning.set_regular(p_role_id,p_member_id,p_expected_id,p_quarter_start,p_expected_default_id,p_excluded_event_ids)
$$;

-- Deferred so event creation, manual picks and explicit coverage targets win
-- before this trigger fills the remaining openings. No dashboard visit needed.
create function sunday_planning.on_service() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  service public.events%rowtype;
  rule uuid;
  slot record;
begin
  if auth.uid() is not null and (new.org_id is distinct from public.auth_org_id() or not
      (coalesce(public.auth_is_org_leader(),false) or coalesce(public.auth_is_org_admin(),false))) then return new; end if;
  if tg_op='UPDATE' and old.event_date is not distinct from new.event_date and old.event_type is not distinct from new.event_type
    and old.start_time is not distinct from new.start_time and old.lifecycle_override is not distinct from new.lifecycle_override
    and old.linked_event_id is not distinct from new.linked_event_id then return new; end if;
  select * into service from public.events where org_id=new.org_id and id=case
    when new.event_type='Rehearsals' then new.linked_event_id else new.id end;
  if not found then return new; end if;
  for slot in select s.*,r.name from public.sunday_regular_assignments s join public.roles r on r.id=s.role_id
    where s.event_id=service.id and s.org_id=service.org_id
  loop
    if sunday_planning.unavailable(slot.org_id,slot.user_id,service.id,slot.name='Song Leader') then
      perform sunday_planning.release_slot(slot.assignment_id,true);
    elsif service.event_type<>'Sunday Service' or extract(isodow from service.event_date)<>7
      or not exists (select 1 from public.sunday_regulars sr
        where sr.id=sunday_planning.effective_rule(service.org_id,slot.role_id,service.event_date)
          and sr.user_id=slot.user_id and not (service.id=any(sr.excluded_event_ids)))
      or exists (
        select 1 from public.event_assignments a join public.events other on other.id=a.event_id and other.org_id=a.org_id
        join public.roles r on r.id=a.role_id
        where a.org_id=slot.org_id and a.user_id=slot.user_id and a.status<>'declined' and other.id<>service.id
          and other.event_date=service.event_date and not r.is_leadership and r.name not in ('Participant','All Members')
      ) then
      perform sunday_planning.release_slot(slot.assignment_id,false);
    end if;
  end loop;
  if new.event_type='Sunday Service' and extract(isodow from service.event_date)=7 then
    for rule in select id from public.sunday_regulars where org_id=service.org_id
      and id=sunday_planning.effective_rule(service.org_id,role_id,service.event_date) order by role_id
    loop
      perform sunday_planning.fill(service.id,rule);
    end loop;
  end if;
  return new;
end;
$$;
create constraint trigger schedule_sunday_regulars after insert or update of event_date,event_type,start_time,lifecycle_override,linked_event_id
  on public.events deferrable initially deferred for each row execute function sunday_planning.on_service();

-- Scope rechecks to the person and dates whose approved leave has changed.
create function sunday_planning.on_leave() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  previous boolean:=false;
  active boolean:=false;
  person uuid;
  church uuid;
  slot record;
  reg record;
begin
  if tg_op<>'INSERT' then previous:=old.status='approved' and coalesce(old.request_type,'leave')='leave'; end if;
  if tg_op<>'DELETE' then active:=new.status='approved' and coalesce(new.request_type,'leave')='leave'; end if;
  if not active and not previous then return null; end if;
  person:=case when active then new.user_id else old.user_id end;
  church:=case when active then new.org_id else old.org_id end;
  if active then
    for slot in select s.*,r.name from public.sunday_regular_assignments s join public.roles r on r.id=s.role_id
      where s.org_id=church and s.user_id=person order by s.event_id
    loop
      if sunday_planning.unavailable(church,person,slot.event_id,slot.name='Song Leader') then
        perform sunday_planning.release_slot(slot.assignment_id,true);
      end if;
    end loop;
  end if;
  if previous then
    for reg in select sr.id rule,e.id service from public.sunday_regulars sr
      join public.events e on e.org_id=sr.org_id join public.roles r on r.id=sr.role_id
      where sr.user_id=old.user_id and sr.org_id=old.org_id and e.event_type='Sunday Service'
        and sr.id=sunday_planning.effective_rule(sr.org_id,sr.role_id,e.event_date)
        and e.event_date>=timezone('Asia/Manila',now())::date
        and exists (select 1 from public.events d where d.org_id=e.org_id and
          (d.id=e.id or (r.name<>'Song Leader' and d.event_type='Rehearsals' and d.linked_event_id=e.id))
          and sunday_planning.covers(old,d.event_date))
      order by e.event_date,e.start_time,e.id
    loop
      perform sunday_planning.fill(reg.service,reg.rule);
    end loop;
  end if;
  return null;
end;
$$;
create trigger update_sunday_regular_leave after insert or delete or update of status,leave_type,start_date,end_date,
  unavailable_date,request_type,is_recurring,recurrence_type on public.user_availability
  for each row execute function sunday_planning.on_leave();

revoke all on all functions in schema sunday_planning from public, anon, authenticated;
grant execute on function sunday_planning.set_regular(uuid,uuid,uuid,date,uuid,uuid[]) to authenticated;
revoke all on function public.set_sunday_regular(uuid,uuid,uuid,date,uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.set_sunday_regular(uuid,uuid,uuid,date,uuid,uuid[]) to authenticated;

-- Keep explicit selections in the same transaction as a new Sunday service.
-- Invoker permissions and the existing event and assignment RLS still apply.
create function public.create_sunday_service(p_service jsonb, p_assignments jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  created public.events%rowtype;
  church uuid:=public.auth_org_id();
begin
  if auth.uid() is null or church is null or not coalesce(public.auth_is_org_leader(),false)
    then raise exception 'Leadership access required.' using errcode='42501'; end if;
  if p_service->>'event_type' is distinct from 'Sunday Service' or jsonb_typeof(p_assignments) is distinct from 'array'
    then raise exception 'Invalid service or team.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_assignments) x(user_id uuid,role_id uuid)
      where not exists (select 1 from public.profiles p where p.id=x.user_id and p.org_id=church))
    or (p_service->>'song_leader_id' is not null and not exists
      (select 1 from public.profiles p where p.id=(p_service->>'song_leader_id')::uuid and p.org_id=church))
    then raise exception 'Check members before saving.'; end if;
  insert into public.events(org_id,title,event_date,start_time,end_time,event_type,description,created_by,
    setlist_required,proposal_due_date,song_leader_id,linked_event_id)
    values(church,p_service->>'title',(p_service->>'event_date')::date,(p_service->>'start_time')::time,
      (p_service->>'end_time')::time,'Sunday Service',p_service->>'description',auth.uid(),
      (p_service->>'setlist_required')::boolean,(p_service->>'proposal_due_date')::timestamptz,
      (p_service->>'song_leader_id')::uuid,null) returning * into created;
  insert into public.event_assignments(org_id,event_id,user_id,role_id)
    select distinct church,created.id,x.user_id,x.role_id
    from jsonb_to_recordset(p_assignments) x(user_id uuid,role_id uuid);
  return to_jsonb(created);
end;
$$;
revoke all on function public.create_sunday_service(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_sunday_service(jsonb,jsonb) to authenticated;
