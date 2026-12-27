// Isolated PostgreSQL. The notification sink is local and cannot dispatch messages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const migration = file => readFile(new URL('../supabase/migrations/' + file + '.sql', import.meta.url), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = uid(100);
const org = uid(101);
const other = uid(102);
const resolve = async n => (await db.query(`select public.resolve_past_leave('${uid(n)}') ok`)).rows[0].ok;
const query = async sql => (await db.query(sql)).rows;
try {
  await db.exec(`
    create schema private;
    create schema auth;
    create role authenticated;
    create role anon;
    create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
    create function auth_org_id() returns uuid language sql as $$select '${org}'::uuid$$;
    create function auth_is_org_admin() returns boolean language sql as $$select false$$;
    create function is_platform_owner() returns boolean language sql as $$select false$$;
    create function has_org_capability(text) returns boolean language sql as $$select null::boolean$$;
    create table roles(id int, name text);
    create table user_roles(role_id int, user_id uuid, org_id uuid);
    create table profiles(id uuid, org_id uuid);
    create table organization_policy_settings(org_id uuid, leave_policy jsonb);
    create table sent(recipient uuid, category text);
    create function create_notification(uuid,text,text,text,jsonb) returns void language sql as $$insert into public.sent values ($1,$2)$$;
    create table user_availability(
      id uuid primary key, user_id uuid default '${actor}', org_id uuid default '${org}',
      status text not null default 'pending', request_type text default 'leave',
      leave_type text default 'single', unavailable_date date, start_date date, end_date date,
      is_recurring boolean default false, approved_by uuid, reviewed_at timestamptz,
      approval_notes text, reason text default 'Pre-existing reason'
    );
    insert into roles values (1,'Music Director'),(2,'Stage Director');
    insert into user_roles values(1,'${actor}','${other}'),(2,'${actor}','${org}');
    insert into user_availability(id,unavailable_date)
      select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid, timezone('Asia/Manila',now())::date-1
      from generate_series(1,11) n;
    update user_availability set org_id='${other}' where id='${uid(2)}';
    update user_availability set request_type='swap' where id='${uid(3)}';
    update user_availability set unavailable_date=timezone('Asia/Manila',now())::date where id='${uid(4)}';
    update user_availability set leave_type='range',start_date=unavailable_date-2,end_date=unavailable_date+1 where id='${uid(5)}';
    update user_availability set leave_type='range',start_date=unavailable_date-2,end_date=unavailable_date,request_type=null where id='${uid(6)}';
    update user_availability set is_recurring=true where id='${uid(7)}';
    update user_availability set status='approved' where id='${uid(8)}';
    update user_availability set unavailable_date=unavailable_date+5 where id='${uid(9)}';
    update user_availability set status='withdrawn' where id='${uid(10)}';
    update user_availability set request_type='sub' where id='${uid(11)}';
    alter table user_availability enable row level security;
    grant select,update,insert,delete on user_availability to authenticated;
    grant select on profiles,organization_policy_settings to authenticated;
    create policy existing on user_availability for all to authenticated using(org_id=auth_org_id()) with check(org_id=auth_org_id());
    ${await migration('20260823181650_fix_leave_policy_update_behavior')}
    create trigger trg_apply_leave_and_swap_policy before insert or update of status on user_availability
      for each row execute function apply_leave_and_swap_policy();
    ${(await migration('20260803182517_complete_attendance_and_leave_notifications')).split('do $$')[0]}
    ${await migration('20261227142210_resolve_past_leave_in_person')}
    set role anon;
  `);
  await assert.rejects(resolve(1), /permission denied/);
  await db.exec('set role authenticated');
  await assert.rejects(resolve(1), /Leave review access required/);
  await assert.rejects(db.exec(`update user_availability set status='resolved_in_person' where id='${uid(1)}'`), /row-level security/);
  await assert.rejects(db.exec(`insert into user_availability(id,status) values('${uid(14)}','resolved_in_person')`), /row-level security/);
  await db.exec(`reset role;insert into user_roles values (1,'${actor}','${org}');set role authenticated;`);
  for (const n of [2,3,4,5,7,8,9,10,11,12]) assert.equal(await resolve(n),false);
  assert.equal(await resolve(1), true);
  assert.equal(await resolve(1), false, 'a stale review cannot overwrite the first decision');
  assert.equal(await resolve(6), true);
  await db.exec(`update user_availability set reason='changed' where status='resolved_in_person';delete from user_availability where status='resolved_in_person';reset role;`);
  const reviewed = await query("select approved_by,reviewed_at,reason from user_availability where status='resolved_in_person'");
  assert.equal(reviewed.length,2);
  assert.ok(reviewed.every(row => row.approved_by===actor && row.reviewed_at && row.reason==='Pre-existing reason'));
  assert.equal((await query('select * from sent')).length,0);
  await assert.rejects(db.exec(`insert into user_availability(id,unavailable_date) values('${uid(13)}',current_date-5)`),/notice/);
  await db.exec(`update user_availability set status='approved' where id='${uid(9)}';`);
  assert.equal((await query("select * from sent where category='leave_response'")).length,1);
  console.log('PASS leave resolution access, dates, history, stale reviews and notification isolation');
} finally {
  await db.close();
}
