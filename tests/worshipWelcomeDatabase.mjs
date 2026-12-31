import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Local PostgreSQL only. This test has no external clients or notifications.
const db = new PGlite();
const sql = async path => db.exec(await readFile(new URL('../supabase/' + path, import.meta.url), 'utf8'));
const one = async query => (await db.query(query)).rows[0];
const church = '00000000-0000-4000-8000-000000000001';
const leader = '00000000-0000-4000-8000-000000000002';
const other = '00000000-0000-4000-8000-000000000003';
try {
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function public.auth_org_id() returns uuid language sql stable as $$select '${church}'::uuid$$;
    create function public.auth_is_org_leader() returns boolean language sql stable as $$select auth.uid() = '${leader}'::uuid$$;
    create function public.auth_is_org_admin() returns boolean language sql stable as $$select false$$;
    create table public.organizations(id uuid primary key, slug text);
    create table public.profiles(id uuid primary key, org_id uuid, ministry_status text);
    create table public.events (id uuid primary key default gen_random_uuid(), org_id uuid,
      event_date date, start_time time, end_time time, event_type text, lifecycle_override text, title text default 'Private');
    insert into organizations values ('${church}', 'mcjc-church'), ('${other}', 'different');
    insert into profiles values ('${leader}', '${church}', 'active');
    insert into events(org_id, event_date, start_time, end_time, event_type) values
      ('${church}', current_date+6, '07:30', '11:30', 'Sunday Service'),
      ('${church}', current_date+7, '18:30', '19:30', 'Prayer Meeting'),
      ('${church}', current_date+8, '07:30', '08:00', 'Sunday Service'),
      ('${church}', current_date+9, '06:00', null, 'Rehearsals'),
      ('${other}', current_date+10, '07:00', '12:00', 'Sunday Service');
  `);
  await sql('migrations/20261229193130_worship_welcome_schedule.sql');
  const snapshot = await one("select jsonb_agg(to_jsonb(e) order by id) as content from events e");
  await db.exec("insert into worship_page.listings(event_id, org_id) select id,org_id from events where event_type = 'Sunday Service' and end_time = '11:30'");
  const original = await one("select public_id from worship_page.listings");
  await sql('migrations/20261231232150_worship_public_service_time.sql');
  await sql('tests/worship_welcome_schedule.sql');
  assert.deepEqual(await one("select jsonb_agg(to_jsonb(e) order by id) as content from events e"), snapshot);
  assert.deepEqual(await one("select public_id from worship_page.listings"), original);
  await db.exec('set role anon');
  const { dates } = await one("select public.worship_schedule() as dates");
  assert.equal(dates.length, 1);
  assert.equal(dates[0].id, original.public_id);
  assert.equal(dates[0].start, '09:00');
  assert.equal(dates[0].end, '11:30');
  assert.doesNotMatch(JSON.stringify(dates), /07:30|Private|org_id|event_id/);
  await db.exec(`reset role; set role authenticated; set test.uid='${leader}'`);
  const { choices } = await one("select public.manage_worship_schedule('[]') as choices");
  assert.deepEqual(choices.map(x => [x.start,x.end]), [['09:00','11:30'], ['18:30','19:30'], ['09:00',null]]);
  const set = rows => db.query("select public.manage_worship_schedule($1::jsonb)", [JSON.stringify(rows)]);
  await assert.rejects(set([{ ...choices[0], start:'07:30', visible:false }]), /Schedule changed/);
  await set([{ ...choices[1], visible:true }]);
  const { more } = await one("select public.worship_schedule() as more");
  assert.equal(more.length, 2);
  assert.equal(more[1].start,'18:30');
  await db.exec('reset role');
  assert.deepEqual(await one("select jsonb_agg(to_jsonb(e) order by id) as content from events e"), snapshot);
  console.log('PASS worship visitor times, permissions, opt-ins and unchanged staff data');
} finally {
  await db.close();
}
