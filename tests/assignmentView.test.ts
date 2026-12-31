import { assignmentStatus, assignmentView } from '../src/lib/assignmentView';
import type { EventAssignment } from '../src/types';

function check(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

function assignment(id: string, date: string, status: EventAssignment['status'], start = '07:30', name = 'Keyboard') {
  return { id, event_id: id, roles: {name}, status,
    events: {id, title: 'Sunday Service', event_type: 'Sunday Service', event_date: date, start_time: start, end_time: '11:30'},
  } as EventAssignment;
}

const now = new Date('2027-01-02T18:30:00Z');
const records = [
  assignment('later', '2027-01-10', 'pending'),
  assignment('older', '2026-12-17', 'pending'),
  assignment('past', '2027-01-02', 'confirmed'),
  assignment('first', '2027-01-03', 'confirmed', '07:30', 'Song Leader'),
  assignment('declined', '2027-01-03', 'declined'),
  assignment('overlap', '2027-01-03', 'pending', '10:00'),
  assignment('yesterday', '2027-01-02', 'pending'),
  { id: 'unavailable', status: 'pending' } as EventAssignment,
];
const all = assignmentView(records, now, assignmentStatus('unexpected'), '', false);
check(assignmentStatus(null) === 'all' && assignmentStatus('pending') === 'pending', 'validates deep links');
check(all.today === '2027-01-03' && all.total === 6 && all.counts.pending === 4, 'Manila date, missing events and past responses');
check(all.items.map(a => a.id).join() === 'first,declined,overlap,later,yesterday,older', 'upcoming first, unresolved history remains actionable');
const conflict = assignmentView(records, now, 'pending', '', true);
check(conflict.items.length === 1 && conflict.items[0].id === 'overlap' && conflict.overlapCount === 2, 'filters overlap rows, skips declined');
check(conflict.schedule.confirmed[0].event.id === 'first' && conflict.counts.confirmed === 1, 'filters never alter exports or mask a conflicting assignment');
for (const term of ['jan 3', 'Jan 03, 2027', '01-03', '1/3', '7:30 AM', 'SUN leader', '  song   LEAD  ']) {
  check(assignmentView(records, now, 'confirmed', term, false).items.length === 1, 'date or role search ' + term);
}
check(assignmentView(records, now, 'all', 'Keyboard Jan 10', false).items.length === 1, 'mix dates and role across keywords');
check(assignmentView(records, now, 'all', 'Jan 1', false).items.length === 0, 'day 1 is distinct from day 10');
check(assignmentView(records, now, 'all', 'unknown', false).counts.all === 0, 'no matches');
const responded = records.map(a => a.id === 'yesterday' ? { ...a, status: 'declined' as const } : a);
check(assignmentView(responded, now, 'all', '', false).total === 5, 'resolved historical invitation leaves the inbox');
