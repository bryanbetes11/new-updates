-- Keep opt-ins separate from events, assignments and the event-sharing snapshot.
-- No selection is created on migration or when a team member creates an event.
create schema worship_page;
revoke all on schema worship_page from public, anon, authenticated;
grant usage on schema worship_page to anon, authenticated;

create table worship_page.listings (
  event_id uuid primary key references public.events(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  public_id uuid not null unique default gen_random_uuid(),
  selected_at timestamptz not null default now()
);
create index worship_listings_org on worship_page.listings(org_id);
alter table worship_page.listings enable row level security;
revoke all on worship_page.listings from public, anon, authenticated;

-- A reschedule keeps the listing. Repurposing or completing the event clears it,
-- even when the original type or status is restored later.
create function worship_page.clear_listing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from worship_page.listings where event_id = old.id;
  return new;
end $$;

create trigger clear_worship_listing after update of org_id, event_type, lifecycle_override on public.events
for each row when (old.org_id is distinct from new.org_id or old.event_type is distinct from new.event_type
                   or new.lifecycle_override = 'completed')
execute function worship_page.clear_listing();

-- One allowlist for both the leadership picker and the visitor feed. No free-text
-- title, name, description, location, song, assignment or private event ID in the feed.
create view worship_page.options with (security_invoker = true) as
select e.id as event_id, e.org_id, l.public_id, v.label,
       e.event_date as day, to_char(e.start_time,'HH24:MI') as "start",
       case when e.end_time > e.start_time then to_char(e.end_time,'HH24:MI') end as "end"
from public.events e
join public.organizations o on o.id = e.org_id and o.slug = 'mcjc-church'
join (values ('Sunday Service','Sunday worship'), ('Prayer Meeting','Prayer meeting'),
             ('LGTF (Midweek)','Midweek gathering'), ('Youth Recharge','Youth Recharge'),
             ('Custom','Special gathering')) v(kind,label) on e.event_type = v.kind
left join worship_page.listings l on l.event_id = e.id and l.org_id = e.org_id
where e.lifecycle_override is distinct from 'completed'
  and e.start_time is not null
  and e.event_date >= (now() at time zone 'Asia/Manila')::date
  and e.event_date + greatest(e.end_time, e.start_time) > (now() at time zone 'Asia/Manila');

revoke all on worship_page.options from public, anon, authenticated;

create function worship_page.schedule() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', public_id, 'label', label, 'day', day, 'start', "start", 'end', "end"
  ) order by day, "start", public_id), '[]'::jsonb)
  from worship_page.options where public_id is not null
$$;

-- Read with an empty array. Save a batch of changed rows only. Lock in a fixed
-- order and compare what the leader reviewed before adding or removing a listing.
create function worship_page.manage(changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  church uuid := public.auth_org_id();
  item jsonb;
  current_row worship_page.options%rowtype;
begin
  if auth.uid() is null or church is null
    or not (coalesce(public.auth_is_org_leader(), false) or coalesce(public.auth_is_org_admin(), false))
    or not exists (
      select 1 from public.profiles p join public.organizations o on p.org_id = o.id
      where p.id = auth.uid() and p.org_id = church and p.ministry_status = 'active' and o.slug = 'mcjc-church'
    ) then
    raise exception 'Leadership access required' using errcode = '42501';
  end if;
  if changes is null or jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 500 then
    raise exception 'Invalid schedule selection' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(changes) order by value->>'event_id'
  loop
    perform 1 from public.events e where e.org_id = church and e.id = (item->>'event_id')::uuid for update;
    select * into current_row from worship_page.options x
      where x.org_id = church and x.event_id = (item->>'event_id')::uuid;
    if not found or (item - 'visible') is distinct from (to_jsonb(current_row) - 'org_id')
      or jsonb_typeof(item->'visible') is distinct from 'boolean' then
      raise exception 'Schedule changed. Review the latest dates.' using errcode = 'P0001';
    end if;
    if (item->>'visible')::boolean and current_row.public_id is null then
      insert into worship_page.listings(event_id, org_id) values (current_row.event_id, church);
    elsif not (item->>'visible')::boolean and current_row.public_id is not null then
      delete from worship_page.listings where event_id = current_row.event_id and org_id = church;
    end if;
  end loop;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.day, x."start", x.event_id), '[]'::jsonb)
    from worship_page.options x where x.org_id = church
  );
end $$;

create function public.worship_schedule() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select worship_page.schedule()
$$;
create function public.manage_worship_schedule(p_changes jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select worship_page.manage(p_changes)
$$;

revoke all on all functions in schema worship_page from public, anon, authenticated;
revoke all on function public.worship_schedule(), public.manage_worship_schedule(jsonb) from public, anon, authenticated;
grant execute on function worship_page.schedule(), public.worship_schedule() to anon, authenticated;
grant execute on function worship_page.manage(jsonb), public.manage_worship_schedule(jsonb) to authenticated;
