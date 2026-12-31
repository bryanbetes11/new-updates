-- The worship page and its leader preview show the congregation's service
-- time. Event records, call times, assignments and publication opt-ins stay
-- unchanged. Keep the existing column types, grants and private schema.
create or replace view worship_page.options with (security_invoker = true) as
select e.id as event_id, e.org_id, l.public_id, v.label,
       e.event_date as day, to_char(visitor.starts,'HH24:MI') as "start",
       case when e.end_time > visitor.starts and e.end_time > e.start_time
            then to_char(e.end_time,'HH24:MI') end as "end"
from public.events e
join public.organizations o on o.id = e.org_id and o.slug = 'mcjc-church'
join (values ('Sunday Service','Sunday worship'), ('Prayer Meeting','Prayer meeting'),
             ('LGTF (Midweek)','Midweek gathering'), ('Youth Recharge','Youth Recharge'),
             ('Custom','Special gathering')) v(kind,label) on e.event_type = v.kind
cross join lateral (
  select case when e.event_type = 'Sunday Service' then time '09:00' else e.start_time end as starts
) visitor
left join worship_page.listings l on l.event_id = e.id and l.org_id = e.org_id
where e.lifecycle_override is distinct from 'completed'
  and e.start_time is not null
  and e.event_date >= (now() at time zone 'Asia/Manila')::date
  and e.event_date + greatest(
    case when e.end_time > e.start_time then e.end_time end, visitor.starts
  ) > (now() at time zone 'Asia/Manila');
