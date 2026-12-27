-- An offline resolution is a separate outcome, never an approval or denial.
-- Keep existing SELECT policies, including the member's own history.
create policy "No direct offline resolution inserts" on public.user_availability
  as restrictive for insert to anon, authenticated
  with check (status <> 'resolved_in_person');
create policy "Offline resolutions are recorded only by the review action" on public.user_availability
  as restrictive for update to anon, authenticated
  using (status <> 'resolved_in_person') with check (status <> 'resolved_in_person');
create policy "Preserve offline review history" on public.user_availability
  as restrictive for delete to anon, authenticated
  using (status <> 'resolved_in_person');

-- The normal minimum notice rule applies to submissions, not the closing
-- of an expired request. Keep the existing trigger for all other changes.
drop trigger trg_apply_leave_and_swap_policy on public.user_availability;
create trigger trg_apply_leave_and_swap_policy
  before insert or update of leave_type, unavailable_date, start_date, end_date, reason, status, request_type
  on public.user_availability for each row
  when (new.status is distinct from 'resolved_in_person')
  execute function public.apply_leave_and_swap_policy();

-- Limit elevated access to this one transition. The dedicated schema avoids
-- granting clients access to any other private functions.
create schema leave_review;
revoke all on schema leave_review from public, anon, authenticated;
grant usage on schema leave_review to authenticated;

create function leave_review.resolve_past_leave(p_request_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  church uuid := public.auth_org_id();
begin
  if actor is null or church is null or not coalesce((
    public.auth_is_org_admin() or public.is_platform_owner()
    or public.has_org_capability('approve_leave')
    or exists (
      select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
      where ur.user_id = actor and ur.org_id = church
        and r.name in ('Admin', 'Admin Coordinator', 'Production Director', 'Music Director')
    )
  ), false) then
    raise exception 'Leave review access required' using errcode = '42501';
  end if;

  -- These are the existing reviewer fields shared by all decision types.
  -- A concurrent decision, changed date or stale link must not overwrite it.
  update public.user_availability
  set status = 'resolved_in_person', approved_by = actor, reviewed_at = now()
  where id = p_request_id and org_id = church and status = 'pending'
    and coalesce(request_type, 'leave') = 'leave' and not is_recurring
    and (case when leave_type = 'range' then end_date else unavailable_date end)
      < timezone('Asia/Manila', now())::date;
  return found;
end;
$$;
revoke all on function leave_review.resolve_past_leave(uuid) from public, anon, authenticated;
grant execute on function leave_review.resolve_past_leave(uuid) to authenticated;

create function public.resolve_past_leave(p_request_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select leave_review.resolve_past_leave(p_request_id) $$;
revoke all on function public.resolve_past_leave(uuid) from public, anon, authenticated;
grant execute on function public.resolve_past_leave(uuid) to authenticated;
