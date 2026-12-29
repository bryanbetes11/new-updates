import { roleCoverage, servingRoles, suggestTargets, sundayRotation, teamRotation, type PlanningEvent, type PlanningMember } from '../src/lib/teamPlanning';
import type { Role } from '../src/types';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}

const roles: Role[] = ['Song Leader', 'Keys', 'Backup Vocals', 'Audio', 'All Members', 'Production Director']
  .map((name, i) => ({ name, id: String(i), sort_order: i, is_leadership: i === 5 }));
const people: PlanningMember[] = ['one', 'two', 'three', 'four', 'five', 'six']
  .map(id => ({ id, first_name: id, last_name: '', ministry_status: id === 'six' ? 'inactive' : 'active' }));
const assignment = (user_id: string, role_id = '2', status: 'pending' | 'declined' | 'confirmed' = 'confirmed') => ({ user_id, role_id, status });
const service = (date: string, assignments: PlanningEvent['event_assignments'], kind = 'Sunday Service'): PlanningEvent =>
  ({ id: date, title: kind, event_type: kind, event_date: date, start_time: '07:30', end_time: '11:30', event_assignments: assignments });
const history = [
  service('2026-12-06', [assignment('five', '0')]),
  service('2026-12-13', [assignment('one'), assignment('two'), assignment('three'), assignment('five', '0'), assignment('four', '3')]),
  service('2026-12-20', [assignment('one'), assignment('one', '1'), assignment('two'), assignment('three'), assignment('five', '0'), assignment('four', '3')]),
  service('2026-12-27', [assignment('one'), assignment('two', '2', 'declined'), assignment('three', '4'), assignment('five', '0')]),
  service('2026-12-30', [assignment('two')], 'Prayer Meeting'),
];
const target = service('2027-01-03', [assignment('five', '0')]);
const upcoming = service('2027-01-10', [assignment('three', '3')]);
const all = [...history, target, upcoming];
const { samples, targets } = suggestTargets(all, target, roles, '2026-12-31');
check(servingRoles(roles).length === 4 && Object.keys(targets).length === 4, 'Exclude leaders and participant-only roles');
check(samples === 3 && targets['2'] === 3 && targets['3'] === 1 && targets['1'] === 0, 'Use typical staffed services before today, excluding placeholders and other types');
check(suggestTargets([], target, roles, '2026-12-31').samples === 0, 'No history means no invented team');
const partial = service('2027-01-03', [assignment('one'), assignment('one'), assignment('two', '2', 'pending'), assignment('three', '2', 'declined'), assignment('four'), assignment('six')]);
const coverage = roleCoverage(partial, roles[2], 3, people, new Set(['four']));
check(coverage.pending === 1 && coverage.confirmed === 1 && coverage.missing === 1, 'Pending holds a spot. Out, inactive, duplicate, and declined assignments do not count.');
const stats = sundayRotation(all, target, roles);
check(stats('one').recent.length === 3 && stats('one').streak === 3, 'One Sunday per member, including multi-role assignments');
check(stats('two').streak === 0 && stats('two').recent.length === 2 && stats('three').next === upcoming.event_date, 'Break streak on a missed week and ignore non-Sundays, declines and participant assignments');
const rotation = teamRotation(all, target, roles, people, people.map(m => assignment(m.id, m.id === 'four' ? '1' : '2')),
  new Set(['two']), new Set(['one']), '2');
check(rotation.length === 3 && rotation[0].id === 'three' && rotation[1].conflict && rotation[2].conflict, 'Only active eligible vocalists, available members first');
check(rotation.find(m => m.id === 'five')?.conflict === 'Scheduled', 'A second role on the same day is flagged');
check(teamRotation([partial], partial, roles, people, [assignment('three')], new Set(), new Set(), '2')[0].conflict === 'Declined', 'No automatic reinvites');
