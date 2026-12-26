// Isolated Postgres. Count BEFORE INSERT attempts, including those ON CONFLICT would hide.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
try {
  await db.exec(`
    create schema private;
    create role anon;
    create role authenticated;
    create table events(id int, org_id int, title text, event_date date, start_time time, end_time time);
    create table notification_system_settings(org_id int, default_timezone text);
    create table event_attendance(event_id int, org_id int, user_id int, status text, review_status text);
    create table profiles(id int, org_id int);
    create table notifications(user_id int, org_id int, type text, title text, body text, data jsonb, dedupe_key text);
    create unique index recipient_key on notifications(user_id, dedupe_key) where dedupe_key is not null;
    create table attempts(user_id int);
    create function count_attempt() returns trigger language plpgsql as $$
    begin
      insert into public.attempts values(new.user_id);
      new.dedupe_key := new.data->>'dedupe_key';
      return new;
    end $$;
    create trigger configure before insert on notifications for each row execute function count_attempt();
    insert into events values (1,1,'Past','2026-08-10','09:00',null),(2,1,'Future','2100-01-01','08:00','09:00');
    insert into profiles values (1,1),(2,1),(3,2);
    insert into event_attendance values (1,1,1,'present','verified'), (1,1,2,'late','pending'),
      (1,1,3,'present','verified'), (2,1,1,'present','verified');
  `);
  const migration = await readFile(new URL('../supabase/migrations/20261226225412_skip_existing_post_event_reminders.sql', import.meta.url), 'utf8');
  await db.exec('begin;'+migration+'commit;');
  const run = async () => (await db.query('select private.create_post_event_observation_notifications() as n')).rows[0].n;
  assert.equal(await run(), 1);
  assert.equal(await run(), 0);
  await db.exec("update event_attendance set review_status='verified' where user_id=2");
  assert.equal(await run(), 1);
  assert.equal(await run(), 0);
  assert.deepEqual((await db.query('select user_id from attempts order by user_id')).rows, [{user_id:1},{user_id:2}]);
  assert.deepEqual((await db.query('select distinct dedupe_key from notifications')).rows, [{dedupe_key:'post-event-observations:1'}]);
  console.log('PASS post-event deduplication, late verification and organization boundaries');
} finally {
  await db.close();
}
