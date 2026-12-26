// Run the Edge handler with a fixed clock, no network and an in-memory Supabase stub.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const file = new URL('../supabase/functions/check-attendance/index.ts', import.meta.url);
const source = (await readFile(file, 'utf8')).replace(/^import .*$/gm, '');
const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022 });
const event = {
  id: 'fixture', org_id: 'test', event_date: '2026-08-10', start_time: '10:00:00', title: 'Test',
  event_assignments: ['one', 'one', 'here', 'declined'].map(user_id => ({
    user_id, status: user_id === 'declined' ? 'declined' : 'confirmed',
  })),
};

async function check(time, due, {scan = false, duplicate = false, overlap = false} = {}) {
  const clock = '2026-08-10T' + time + '+08:00';
  let handler, reads = 0;
  const sent = [];
  const tables = {
    events: [event],
    organization_policy_settings: overlap ? [{
      org_id:'test', attendance_open_minutes_before:5, attendance_pre_start_reminder_minutes:5,
      attendance_grace_minutes:5, attendance_incomplete_scan_minutes:2,
    }] : [],
    attendance_qr_scan_sessions: scan ? [
      {id:'scan', org_id:'test', user_id:'one', created_at:'2026-08-10T09:00:00+08:00'},
    ] : [],
  };
  const client = {
    rpc: async () => ({data:'fixture'}),
    from(table) {
      const filters = {};
      return {
        data: tables[table],
        select() { return this; }, not() { return this; }, in() { return this; },
        is() { return this; }, gt() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        maybeSingle() {
          if (table === 'event_attendance') {
            reads++;
            return {data: filters.user_id === 'here' ? {id:1} : null};
          }
          assert.equal(table, 'notifications');
          return {data:duplicate ? {id:1} : null};
        },
        insert(rows) { assert.equal(table,'notifications'); sent.push(...rows); return {}; },
      };
    },
  };
  runInNewContext(js, {
    Date: class extends Date { constructor(value = clock) { super(value); } },
    URL, Response, createClient: () => client,
    Deno: {serve: fn => { handler = fn; }, env: {get: () => ''}},
  });
  const response = await handler(new Request('https://fixture.invalid/?action=timed_reminders', {
    method:'POST', headers:{'x-internal-secret':'fixture'},
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(sent.map(row => [row.user_id, row.type]), due.map(type => ['one', type]));
  assert.equal(reads, duplicate || due.some(type => type !== 'attendance_scan_incomplete') ? 2 : 0);
}

await check('09:29:59', []);
await check('09:30:00', ['attendance_open']);
await check('09:31:00', ['attendance_scan_incomplete'], {scan:true});
await check('09:55:59', ['attendance_five_min_reminder']);
await check('09:55:00', ['attendance_open','attendance_five_min_reminder'], {overlap:true});
await check('10:04:00', ['attendance_grace_final_reminder']);
await check('10:04:00', [], {duplicate:true});
await check('10:05:00', []);
console.log('PASS attendance timing, overlapping reminders, incomplete scans and idle reads');
