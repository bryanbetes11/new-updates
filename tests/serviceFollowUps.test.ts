import { followUpQueue, recurringObservations, type ServiceFollowUp } from '../src/lib/serviceFollowUps';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}
const note = { org_id: 'team', status: 'open', assigned_to: null, due_date: null, created_at: '2026-08-09T11:30:00Z',
  events: { event_date: '2026-08-09', event_type: 'Sunday Service', title: 'Sunday Service' } } as ServiceFollowUp;
const input: ServiceFollowUp[] = [
  { ...note, id: 'watch', status: 'monitoring' },
  { ...note, id: 'recent', events: { ...note.events, event_date: '2026-08-16' } },
  { ...note, id: 'done', status: 'resolved' },
  { ...note, id: 'old' },
  { ...note, id: 'other', org_id: 'other' },
  { ...note, id: 'today', assigned_to: 'me', due_date: '2026-12-30' },
  { ...note, id: 'late', assigned_to: 'someone', due_date: '2026-12-29', status: 'monitoring' },
];
const list = (filter: Parameters<typeof followUpQueue>[4]) => followUpQueue(input, 'team', 'me', '2026-12-30', filter);
check(list('all').visible.map(item => item.id).join() === 'late,today,recent,old,watch', 'Overdue, then today, then actions, then monitoring, ignoring resolved and out-of-scope records');
check(list('all').counts.all === 5 && list('all').counts.overdue === 1, 'Today is not overdue');
check(list('open').counts.open === 3 && list('monitoring').visible.length === 2, 'Keep monitoring separate from needs action');
check(list('unassigned').visible.length === 3 && list('unassigned').visible.every(item => !item.assigned_to), 'Needs owner excludes assigned items');
check(list('open').unassigned.map(item => item.id).join() === 'recent,old', 'Save and next stays in the selected filter');
check(list('mine').visible.length === 1 && list('mine').visible[0].id === 'today', 'Mine uses the signed-in leader');
check(list('overdue').visible[0].id === 'late' && list('overdue').unassigned.length === 0, 'Never take over a follow-up owned by another member');
check(followUpQueue([], 'team', 'me', '2026-12-30', 'all').counts.all === 0, 'Empty team has no tasks');

const patterns = recurringObservations([
  { ...note, event_id: 'one', category: 'sound', observation: 'Mic' },
  { ...note, event_id: 'one', category: 'sound', observation: 'Monitor' },
  { ...note, event_id: 'two', category: 'sound', observation: 'Monitors', status: 'resolved' },
  { ...note, event_id: 'three', category: 'other' },
  { ...note, event_id: 'two', category: 'other', org_id: 'elsewhere' },
], 'team');
check(patterns.length === 1 && patterns[0].services === 2 && patterns[0].active === 2, 'Separate services determine recurrence, including resolved history within this organization');
check(patterns[0].topics.join() === 'Monitors', 'Only highlight repeated terms from distinct services');
