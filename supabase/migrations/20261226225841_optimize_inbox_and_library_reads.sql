-- auth_org_id() is STABLE and depends only on the signed-in user. Let Postgres
-- evaluate it once per statement, including on nested PostgREST reads.
-- Preserve each policy's roles, SELECT scope and all separate restrictive policies.
set local lock_timeout = '2s';
set local statement_timeout = '12s';

-- Read the latest bell previews in order without sorting the entire inbox.
create index notifications_active_inbox_idx
  on public.notifications (user_id, org_id, created_at desc)
  where dismissed_at is null;

alter policy "Users can view own same-org notifications" on public.notifications
  using (user_id = (select auth.uid()) and org_id = (select public.auth_org_id()));

alter policy "Users can view same-org events" on public.events
  using (org_id = (select public.auth_org_id()));

alter policy "Users can view same-org setlists" on public.setlists
  using (org_id = (select public.auth_org_id()));

alter policy "Users can view same-org setlist songs" on public.setlist_songs
  using (org_id = (select public.auth_org_id()));

alter policy "Users can view same-org songs" on public.songs
  using (org_id = (select public.auth_org_id()));
