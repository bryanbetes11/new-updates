import assert from 'node:assert/strict';
import { compareEventSchedule, eventScheduleKey, getEventListItems, splitEventList } from '../src/lib/eventChronology';

const sundayService = { event_date: '2026-09-05', start_time: '07:30:00' };
const rehearsal = { event_date: '2026-09-05', start_time: '16:30:00' };
const youthRecharge = { event_date: '2026-09-05', start_time: '16:00:00' };

const upcoming = [youthRecharge, rehearsal, sundayService].sort(compareEventSchedule);
assert.deepEqual(
  upcoming,
  [sundayService, youthRecharge, rehearsal],
  'same-day upcoming events should be arranged from earliest to latest start time',
);

const past = [sundayService, youthRecharge, rehearsal].sort((a, b) => compareEventSchedule(a, b, 'descending'));
assert.deepEqual(
  past,
  [rehearsal, youthRecharge, sundayService],
  'past events should retain reverse chronological date-and-time ordering',
);

assert.ok(
  eventScheduleKey({ event_date: '2026-09-05', start_time: null }) > eventScheduleKey(rehearsal),
  'events without a start time should appear after timed events on the same day',
);

const january = ['10', '02', '09', '03'].map(day => ({ id: day, event_date: '2027-01-' + day }));
const birthday = { type: 'birthday' as const, date: '2026-12-31', name: 'Alex' };
const entries = [birthday, birthday, { ...birthday, date: '2026-12-25' }, { ...birthday, type: 'leave' as const }];
const timeline = getEventListItems(january, entries, '2026-12-27', false, '');
const { featuredItems, remainingItems } = splitEventList(timeline);
assert.deepEqual(featuredItems.map(item => item.sortDate), ['2026-12-31', '2027-01-02', '2027-01-03', '2027-01-09']);
assert.deepEqual(remainingItems.map(item => item.key), ['10']);
assert.deepEqual(getEventListItems(january, entries, '2026-12-27', true, '').map(item => item.key), ['10', '09', '03', '02']);
assert.equal(getEventListItems([], entries, birthday.date, false, 'alex').length, 1);
assert.equal(getEventListItems([], entries, birthday.date, false, 'service').length, 0);
const sameDay = [{ id: 'evening', event_date: birthday.date, start_time: '18:00' }];
assert.deepEqual(getEventListItems(sameDay, entries, birthday.date, false, '').map(item => item.kind), ['event', 'birthday']);
