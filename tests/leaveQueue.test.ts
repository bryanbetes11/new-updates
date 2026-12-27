import assert from 'node:assert/strict';
import { isPastLeave, activeLeaveFilter } from '../src/lib/leaveQueue';
import { churchToday } from '../src/lib/workflowDates';

const today = churchToday(new Date('2026-12-26T16:00:00Z'));
assert.equal(today, '2026-12-27');
const single = { status: 'pending', leave_type: 'single', unavailable_date: '2026-12-26' };
assert.equal(isPastLeave(single, today), true);
assert.equal(isPastLeave({ ...single, unavailable_date: today }, today), false);
assert.equal(isPastLeave({ ...single, unavailable_date: null }, today), false);
assert.equal(isPastLeave({ ...single, is_recurring: true }, today), false);
const range = { ...single, leave_type: 'range', start_date: '2026-12-24', end_date: today };
assert.equal(isPastLeave(range, today), false);
assert.equal(isPastLeave({ ...range, end_date: '2026-12-26' }, today), true);
assert.equal(isPastLeave({ ...range, end_date: '2026-12-29' }, today), false);
assert.ok(activeLeaveFilter(today).includes('end_date.gte.2026-12-27'));
