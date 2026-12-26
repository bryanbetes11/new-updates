-- Skip known recipients before BEFORE INSERT triggers resolve rules and render messages.
-- Keep ON CONFLICT for races with other workers and newly verified check-ins.
set local lock_timeout = '2s';

create or replace function private.create_post_event_observation_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created integer := 0;
begin
  with finished_events as (
    select event.id, event.org_id, event.title
    from public.events event
    left join public.notification_system_settings settings
      on settings.org_id = event.org_id
    where event.event_date >= date '2026-08-09'
      and (
        event.event_date + coalesce(event.end_time, event.start_time)
      ) at time zone coalesce(settings.default_timezone, 'Asia/Manila') <= now()
  ), inserted as (
    insert into public.notifications (user_id, org_id, type, title, body, data)
    select
      recipient.id,
      finished_event.org_id,
      'post_event_observation_reminder',
      'Thanks for serving - anything to share?',
      finished_event.title || ' has finished. Add an observation about what worked or what the team should improve, fix, or monitor.',
      jsonb_build_object(
        'event_id', finished_event.id::text,
        'event_title', finished_event.title,
        'url', '/events/' || finished_event.id::text || '?addObservation=1',
        'dedupe_key', 'post-event-observations:' || finished_event.id::text
      )
    from finished_events finished_event
    join public.event_attendance attendance
      on attendance.event_id = finished_event.id
      and attendance.org_id = finished_event.org_id
      and attendance.status in ('present', 'late')
      and attendance.review_status = 'verified'
    join public.profiles recipient
      on recipient.id = attendance.user_id
      and recipient.org_id = finished_event.org_id
    where not exists (
      select 1
      from public.notifications existing
      where existing.user_id = recipient.id
        and existing.dedupe_key = 'post-event-observations:' || finished_event.id::text
    )
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
    returning 1
  )
  select count(*) into v_created from inserted;

  return v_created;
end;
$$;

revoke all on function private.create_post_event_observation_notifications()
  from public, anon, authenticated;
