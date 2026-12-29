import { assignmentCapacity, assignmentMonths, assignmentOption, assignmentRequest, planningCandidates, type AssignmentRoster } from '../src/lib/planningAssignments';
import type { PlanningEvent } from '../src/lib/teamPlanning';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}

const today = '2026-12-30';
const now = new Date('2026-12-30T10:00:00+08:00');
const keys = { id: 'keys', name: 'Keys', sort_order: 1, is_leadership: false };
const backups = { ...keys, id: 'vocals', name: 'Backup Vocals' };
const roles = [keys, backups];
const service = (day: string): PlanningEvent => ({ id: day, event_type: 'Sunday Service', title: 'Service', event_date: day,
  start_time: '07:30', end_time: '11:30', event_assignments: [] });
const first = service('2027-01-03');
const second = service('2027-01-10');
const rehearsal = { ...service('2027-01-09'), event_type: 'Rehearsals', linked_event_id: second.id };
const player = { user_id: 'one', role_id: keys.id, status: 'confirmed' as const };
const previous = ['2026-12-06','2026-12-13','2026-12-20','2026-12-27'].map(day =>
  ({ ...service(day), event_assignments: [player] }));
const roster: AssignmentRoster = {
  events: [...previous, first, rehearsal, second], excluded: new Set(['excluded']), leave: [],
  targets: new Map([[first.id, { vocals: 3 }], [second.id, { vocals: 1 }]]),
  members: ['one','two','three','inactive','excluded'].map(id => ({ id, first_name: id, last_name: '', ministry_status: id === 'inactive' ? 'inactive' : 'active' })),
  skills: [player, { ...player, user_id: 'inactive' }, { ...player, user_id: 'excluded' },
    { user_id: 'two', role_id: backups.id }, { user_id: 'three', role_id: backups.id }],
};
const options = (event: PlanningEvent) => assignmentOption(roster, event, roles, keys, ['one'], today, now);
const musicians = planningCandidates(roster, first, roles, keys);
check(musicians.length === 1 && musicians[0].streak === 4 && !musicians[0].conflict, 'Sole eligible member can serve after four consecutive Sundays');
const request = assignmentRequest(keys.id, ['one'], [options(first), options(second)]);
check(request?.p_services.length === 2 && request.p_member_ids.length === 1, 'A regular member can be selected on specific consecutive services');
const months = assignmentMonths([options(first), options(second), options(service('2027-02-07'))]);
check(months.length === 2 && months[0].bulkIds.join() === [first.id, second.id].join(), 'Select only dates in the chosen month');
check(!assignmentMonths([options(first), options({ ...first, id: 'evening' }), options(second)])[0].bulkIds.length,
  'Do not pick a service for the leader when two available services share a date');
check(!assignmentRequest(keys.id, ['one'], [options(first), options(first)]), 'Do not double-book a date');
check(!assignmentRequest(keys.id, ['one'], [options(first), options(rehearsal)]), 'Repeats stay in one service type');
check(!assignmentRequest(keys.id, ['one'], [options(previous[0])]), 'Past events cannot be assigned');
check(!assignmentOption(roster, first, roles, backups, ['two','three'], today, now).reason, 'Choose several backup vocalists together');
check(assignmentOption(roster, second, roles, backups, ['two','three'], today, now).reason, 'A lower target on another service is respected');
check(assignmentOption(roster, first, roles, keys, ['two'], today, now).reason, 'Only members with the selected role');
check(assignmentOption(roster, first, roles, backups, ['two','two'], today, now).reason, 'No duplicate selections');
roster.leave = [{ user_id: 'one', status: 'approved', unavailable_date: rehearsal.event_date }];
check(assignmentMonths([options(first), options(second)])[0].bulkIds.join() === first.id, 'Bulk selection skips conflicts');
check(options(second).reason === 'Out for rehearsal', 'Include leave affecting linked rehearsal assignments');
check(!assignmentRequest(keys.id, ['one'], [options(first),options(second)]), 'A conflicting repeat blocks the entire batch');
roster.leave = [];
second.event_assignments.push({ ...player, role_id: backups.id, status: 'declined' });
check(options(second).reason === 'Declined', 'Do not invite a member again after declining');
first.event_assignments.push({ ...player, status: 'pending' });
check(assignmentCapacity(roster, first, roles, keys, today).remaining === 0, 'A pending assignment reserves the single role');
check(options(first).reason === 'Role already staffed', 'Do not replace an existing assignment');
