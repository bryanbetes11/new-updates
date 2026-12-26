// Run the revised policies in isolated Postgres with different callers on one connection.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const tables = {events:'events', songs:'songs', setlists:'setlists', setlist_songs:'setlist songs'};
try {
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns int language sql stable as $$
      select nullif(current_setting('app.viewer',true),'')::int;
    $$;
    create function public.auth_org_id() returns int language sql stable as $$
      select case auth.uid() when 1 then 10 when 2 then 20 when 3 then 10 end;
    $$;
    create table notifications(id int, user_id int, org_id int, created_at timestamptz default now(),
      dismissed_at timestamptz, restricted boolean default false);
    alter table notifications enable row level security;
    create policy "Users can view own same-org notifications" on notifications for select to authenticated
      using (user_id=(select auth.uid()) and org_id=public.auth_org_id());
    create policy "Restricted alerts" on notifications as restrictive for select to authenticated using (not restricted);
    insert into notifications(id,user_id,org_id,restricted) values
      (1,1,10,false),(2,2,20,false),(3,3,10,false),(4,1,20,false),(5,1,10,true);
  `);
  for (const [table, name] of Object.entries(tables)) {
    await db.exec(`
      create table ${table}(id int, org_id int);
      alter table ${table} enable row level security;
      create policy "Users can view same-org ${name}" on ${table} for select to authenticated
        using (org_id=public.auth_org_id());
      insert into ${table} values (1,10),(2,20),(3,null);
    `);
  }
  await db.exec('grant select on all tables in schema public to authenticated, anon');
  async function check() {
    for (const [role,user,visible,own] of [
      ['authenticated',1,[1],[1]], ['authenticated',2,[2],[2]], ['authenticated',3,[1],[3]],
      ['authenticated',4,[],[]], ['anon',1,[],[]],
    ]) {
      await db.exec(`set role ${role}; set app.viewer='${user}'`);
      for (const table of [...Object.keys(tables), 'notifications']) {
        const {rows} = await db.query(`select id from ${table} order by id`);
        assert.deepEqual(rows.map(row => row.id), table === 'notifications' ? own : visible);
      }
      await db.exec('reset role');
    }
  }
  await check();
  const migration = await readFile(new URL('../supabase/migrations/20261226225841_optimize_inbox_and_library_reads.sql', import.meta.url), 'utf8');
  await db.exec('begin;'+migration+'commit;');
  await check();
  console.log('PASS read policies before and after optimization, including restricted notifications');
} finally {
  await db.close();
}
