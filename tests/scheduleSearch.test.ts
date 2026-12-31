import assert from 'node:assert/strict';
import { scheduleSearch } from '../src/lib/scheduleSearch';

const event = { event_date: '2027-02-07', title: 'First gathering', event_type: 'Sunday Service', start_time: '07:30:00' };
for (const term of [' ', 'feb 7', 'February 07', '02/07', '2027-02-07', '07 feb, Sunday', 'gather 2/7', 'service', '7:30am']) {
  assert.ok(scheduleSearch(term)(event), term);
}
for (const term of ['Feb 1', '2/1', '02/17', '3/7', 'Jane', '07:00', 'Monday', 'prayer']) {
  assert.equal(scheduleSearch(term)(event), false, term);
}
assert.ok(scheduleSearch('Session 2')({ ...event, title: 'Session 2' }));
assert.equal(scheduleSearch('keyboard')(event), false);
assert.ok(scheduleSearch('keyboard')(event, 'Keyboard'));
