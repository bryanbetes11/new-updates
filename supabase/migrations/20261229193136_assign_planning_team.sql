-- One deliberate selection of existing services. The normal assignment triggers
-- still handle linked rehearsals, song leaders and the invitation workflow.
create function public.assign_planning_team(p_role_id uuid, p_member_ids uuid[], p_services jsonb)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  team_org uuid := public.auth_org_id();
  role_name text;
  service record;
  service_type text;
  n_members integer := cardinality(p_member_ids);
  n_events integer;
  checked_events integer := 0;
  planned integer;
  taken integer;
  added integer;
begin
  if auth.uid() is null or team_org is null or not coalesce(public.auth_is_org_leader(),false) then
    raise exception 'Church leadership access required' using errcode='42501';
  end if;
  select r.name into role_name from public.roles r where r.id=p_role_id and not r.is_leadership
    and r.name not in ('Participant','All Members');
  if role_name is null or coalesce(n_members,0)=0 or (role_name<>'Backup Vocals' and n_members<>1)
    or n_members<>(select count(distinct id) from unnest(p_member_ids) id)
    or jsonb_typeof(p_services) is distinct from 'array' then
    raise exception 'Choose a serving role, members and services.';
  end if;
  n_events := jsonb_array_length(p_services);
  if n_events=0 or n_events<>(select count(distinct x.service_date)
      from jsonb_to_recordset(p_services) as x(service_date date)) then
    raise exception 'Choose one service per date.';
  end if;

  -- Lock in a stable order so two planners filling the same opening cannot both succeed.
  -- Lock same-day events as well, before checking the selected members' schedules.
  perform e.id from public.events e where e.org_id=team_org
    and e.event_date in (select service_date from jsonb_to_recordset(p_services) as x(service_date date))
    order by e.id for no key update;

  if exists (select 1 from unnest(p_member_ids) as m(id)
    where not exists (select 1 from public.profiles p join public.user_roles ur
      on ur.user_id=p.id and ur.org_id=p.org_id and ur.role_id=p_role_id
      where p.id=m.id and p.org_id=team_org and p.ministry_status='active')
    or exists (select 1 from public.organization_member_settings s
      where s.org_id=team_org and s.user_id=m.id and s.include_in_assignments=false))
  then raise exception 'A member is no longer eligible for this role. Refresh the team.'; end if;

  for service in
    select e.id, e.event_date, e.event_type, e.start_time, e.end_time, e.lifecycle_override, x.seats
    from jsonb_to_recordset(p_services) as x(event_id uuid, service_date date, starts_at time, seats integer)
    join public.events e on e.id=x.event_id and e.org_id=team_org
      and e.event_date=x.service_date and e.start_time is not distinct from x.starts_at
    order by e.id
  loop
    checked_events := checked_events+1;
    if service_type is null then service_type:=service.event_type; end if;
    if service.event_type is distinct from service_type or service.lifecycle_override='completed'
      or (service.event_date+coalesce(service.end_time,service.start_time,'23:59'::time)) at time zone 'Asia/Manila' <= now()
    then raise exception 'Choose upcoming services of the same type.'; end if;

    select (t.targets->>p_role_id::text)::integer into planned
      from public.event_role_targets t where t.org_id=team_org and t.event_id=service.id;
    select count(*) into taken from public.event_assignments a
      where a.org_id=team_org and a.event_id=service.id and a.role_id=p_role_id
        and (role_name<>'Backup Vocals' or a.status<>'declined');
    if service.seats is null or service.seats not between 1 and 30
      or (role_name<>'Backup Vocals' and service.seats<>1)
      or (planned is not null and planned<>service.seats)
      or taken+n_members > service.seats then
      raise exception 'Coverage changed. Refresh the team and check available spots.';
    end if;

    if exists (select 1 from public.event_assignments a
      join public.events e on e.id=a.event_id and e.org_id=a.org_id
      join public.roles r on r.id=a.role_id
      where a.org_id=team_org and a.user_id=any(p_member_ids) and e.event_date=service.event_date
        and ((a.status='declined' and a.event_id=service.id) or
          (a.status<>'declined' and not r.is_leadership and r.name not in ('Participant','All Members'))))
    then raise exception 'A member has declined or is already scheduled on a selected date.'; end if;

    if exists (select 1 from public.events e
      where e.org_id=team_org and (e.id=service.id or
        (role_name<>'Song Leader' and service.event_type<>'Rehearsals'
          and e.event_type='Rehearsals' and e.linked_event_id=service.id))
        and (e.lifecycle_override='completed'
          or (e.event_date+coalesce(e.end_time,e.start_time,'23:59'::time)) at time zone 'Asia/Manila' <= now()
          or exists (select 1 from public.event_assignments a where a.event_id=e.id and a.org_id=team_org
            and a.user_id=any(p_member_ids) and a.status='declined')
          or exists (select 1 from public.user_availability u where u.org_id=team_org
            and u.user_id=any(p_member_ids) and u.status='approved' and coalesce(u.request_type,'leave')='leave'
            and ((u.leave_type='range' and e.event_date between u.start_date and u.end_date)
              or (coalesce(u.leave_type,'single')<>'range' and u.unavailable_date=e.event_date)))))
    then raise exception 'Check availability for the selected service and linked rehearsals.'; end if;
  end loop;

  if checked_events<>n_events then raise exception 'The service schedule changed. Refresh and try again.'; end if;

  insert into public.event_assignments(org_id,event_id,user_id,role_id,status)
    select team_org, x.event_id, m.id, p_role_id, 'pending'
    from jsonb_to_recordset(p_services) as x(event_id uuid)
    cross join unnest(p_member_ids) as m(id);
  get diagnostics added = row_count;
  if added<>n_members*n_events then raise exception 'The roster changed. Refresh before assigning.'; end if;
  return added;
end;
$$;

revoke all on function public.assign_planning_team(uuid,uuid[],jsonb) from public, anon;
grant execute on function public.assign_planning_team(uuid,uuid[],jsonb) to authenticated;
