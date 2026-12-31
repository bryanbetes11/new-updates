-- Run after the welcome schedule migration. No changes to events or listings.
begin;
do $$
begin
  if has_table_privilege('anon','worship_page.listings','select')
    or has_table_privilege('anon','worship_page.options','select')
    or has_table_privilege('authenticated','worship_page.options','select')
    or has_table_privilege('authenticated','worship_page.listings','insert,update,delete')
    or has_function_privilege('anon','public.manage_worship_schedule(jsonb)','execute')
    or has_function_privilege('anon','worship_page.manage(jsonb)','execute')
    then raise exception 'Unexpected direct calendar access';
  end if;
  if exists (
    select 1 from worship_page.options x
    join public.events e on e.id=x.event_id
    join public.organizations o on o.id=e.org_id
    where e.event_type not in ('Sunday Service','Prayer Meeting','LGTF (Midweek)','Youth Recharge','Custom')
      or e.lifecycle_override='completed' or o.slug <> 'mcjc-church'
      or (e.event_type = 'Sunday Service' and x."start" is distinct from '09:00')
      or (e.event_type <> 'Sunday Service' and x."start" is distinct from to_char(e.start_time, 'HH24:MI'))
      or (x."end" is not null and x."end" <= x."start")
      or e.event_date + greatest(x."start"::time,x."end"::time) <= now() at time zone 'Asia/Manila'
  ) then raise exception 'Ineligible events in calendar options'; end if;
end $$;

set local role anon;
do $$
declare entry jsonb;
begin
  for entry in select value from jsonb_array_elements(public.worship_schedule())
  loop
    if entry - array['id','label','day','start','end'] <> '{}'::jsonb
      or not (entry ?& array['id','label','day','start','end'])
      or entry->>'label' not in ('Sunday worship','Prayer meeting','Midweek gathering','Youth Recharge','Special gathering')
      then raise exception 'Unexpected public calendar fields';
    end if;
  end loop;
end $$;
reset role;

-- An authenticated database role without an authorized church profile is insufficient.
set local role authenticated;
do $$
begin
  begin
    perform public.manage_worship_schedule('[]'::jsonb);
    raise exception 'Schedule available without an authenticated leader';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
