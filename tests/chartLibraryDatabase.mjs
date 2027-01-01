import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Exercise the actual migration in an isolated Postgres database without Supabase credentials.
const db = new PGlite();
const [org, otherOrg, owner, admin, member, platform] = Array.from({ length: 6 }, (_, n) => '00000000-0000-4000-8000-00000000000' + n);
const as = (id, church) => db.exec(`reset role; set role authenticated; set test.uid = '${id}'; set test.org = '${church}';`);
const add = async (church, body = 'original') => (await db.query(`
  insert into public.chart_library(org_id, title, artist, song_key, chordpro_text)
  values ($1, 'For You Alone', 'City Harvest Church', 'G', $2)
  on conflict (org_id, fingerprint) do nothing returning id`, [church, body])).rows;
const rows = async sql => (await db.query(sql)).rows.length;
try {
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
    create function public.auth_org_id() returns uuid language sql stable as $$select current_setting('test.org')::uuid$$;
    create function public.auth_is_org_admin() returns boolean language sql stable as $$select auth.uid()='${owner}'::uuid$$;
    create function public.is_platform_owner() returns boolean language sql stable as $$select auth.uid()='${platform}'::uuid$$;
    create table organizations(id uuid primary key);
    create table roles(id int primary key, name text);
    create table user_roles(user_id uuid, org_id uuid, role_id int);
    grant select on roles, user_roles to authenticated;
    insert into organizations values ('${org}'), ('${otherOrg}');
    insert into roles values (1,'Admin'),(2,'Member');
    insert into user_roles values ('${admin}','${org}',1), ('${member}','${org}',2), ('${member}','${otherOrg}',1);
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20270101120706_chart_library.sql', import.meta.url), 'utf8'));
  await as(owner, org);
  assert.equal((await add(org)).length, 1);
  assert.equal((await add(org)).length, 0);
  assert.equal((await add(org, 'different version')).length, 1);
  await assert.rejects(add(otherOrg), /row-level security/);
  await assert.rejects(add(org, '  '), /check constraint/);
  await assert.rejects(add(org, 'x'.repeat(100001)), /check constraint/);
  await assert.rejects(db.exec("update chart_library set title='replace'"), /permission denied/);
  await as(member, org);
  assert.equal(await rows("select id,title from chart_library where search_text like '%harvest%' and search_text like '%alone%'"), 2);
  await assert.rejects(add(org, 'forbidden'), /row-level security/);
  assert.equal(await rows('delete from chart_library returning id'), 0);
  await as(admin, otherOrg);
  assert.equal(await rows('select chordpro_text from chart_library'), 0);
  await assert.rejects(add(otherOrg), /row-level security/);
  await as(platform, otherOrg);
  assert.equal((await add(otherOrg)).length, 1);
  assert.equal(await rows('select * from chart_library'), 1);
  await assert.rejects(add(org, 'wrong org'), /row-level security/);
  await as(admin, org);
  assert.equal((await add(org, 'own admin')).length, 1);
  assert.equal(await rows('delete from chart_library returning id'), 3);
  await as(member, otherOrg);
  assert.equal(await rows('select chordpro_text from chart_library'), 1);
  await db.exec('reset role; set role anon;');
  await assert.rejects(db.query('select * from chart_library'), /permission denied/);
  await assert.rejects(db.query('delete from chart_library'), /permission denied/);
  console.log('PASS chart library membership, management, deduplication, versions, limits and organization isolation');
} finally { await db.close(); }
