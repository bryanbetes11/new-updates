-- An upload is an immutable arrangement, separate from the chart selected for
-- a service. PostgREST exposes metadata search, fetch by id and bulk insert.
create table public.chart_library (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  artist text not null default '' check (char_length(artist) <= 300),
  song_key text not null default '' check (char_length(song_key) <= 24),
  chordpro_text text not null check (char_length(btrim(chordpro_text)) between 1 and 100000),
  created_at timestamptz not null default now(),
  search_text text generated always as
    (regexp_replace(lower(title || ' ' || artist), '[^[:alnum:]]', '', 'g')) stored,
  -- A compact duplicate index only. Access control is enforced by RLS below.
  fingerprint text generated always as
    (md5(title) || md5(artist) || md5(song_key) || md5(chordpro_text)) stored,
  unique (org_id, fingerprint)
);
create index chart_library_recent on public.chart_library(org_id, created_at desc, id);

alter table public.chart_library enable row level security;
revoke all on public.chart_library from public, anon, authenticated;
grant select, delete on public.chart_library to authenticated;
grant insert (org_id, title, artist, song_key, chordpro_text) on public.chart_library to authenticated;

create policy chart_library_read on public.chart_library for select to authenticated
  using (org_id = (select public.auth_org_id()));

-- No UPDATE grant: an import can never silently replace an existing chart.
create policy chart_library_upload on public.chart_library for insert to authenticated
  with check (
    org_id = (select public.auth_org_id()) and (
      (select public.auth_is_org_admin()) or (select public.is_platform_owner())
      or exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = (select auth.uid()) and ur.org_id = (select public.auth_org_id())
          and r.name = 'Admin'
      )
    )
  );

create policy chart_library_remove on public.chart_library for delete to authenticated
  using (
    org_id = (select public.auth_org_id()) and (
      (select public.auth_is_org_admin()) or (select public.is_platform_owner())
      or exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = (select auth.uid()) and ur.org_id = (select public.auth_org_id())
          and r.name = 'Admin'
      )
    )
  );
