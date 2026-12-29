import { format, parseISO, subDays } from 'date-fns';
import { isNonServingEventAssignmentRole } from './eventAssignmentRoles';
import type { Event, EventAssignment, Profile, Role } from '../types';

export type PlanningEvent = Pick<Event, 'id' | 'event_date' | 'title' | 'event_type' | 'start_time' | 'end_time' | 'lifecycle_override' | 'linked_event_id'> & {
  song_leader_id?: string | null;
  event_assignments: (Pick<EventAssignment, 'user_id' | 'role_id' | 'status'> & { id?: string })[];
};
export type PlanningMember = Pick<Profile, 'id' | 'first_name' | 'last_name' | 'ministry_status'>;
export type Targets = Record<string, number>;

export const servingRoles = (roles: Role[]) => roles
  .filter(role => !role.is_leadership && !isNonServingEventAssignmentRole(role.name))
  .sort((a, b) => a.sort_order - b.sort_order);
export const memberName = (member: PlanningMember) => [member.first_name, member.last_name].filter(Boolean).join(' ') || 'Member';

// Plan from staffed services of the same kind. A leader-only placeholder is not a small team.
export function suggestTargets(events: PlanningEvent[], target: PlanningEvent, roles: Role[], today: string) {
  const team = servingRoles(roles);
  const counts = events.filter(e => e.event_type === target.event_type && e.event_date < today && e.event_date < target.event_date)
    .sort((a, b) => b.event_date.localeCompare(a.event_date))
    .map(e => team.map(role => new Set(e.event_assignments.filter(a => a.role_id === role.id && a.status !== 'declined').map(a => a.user_id)).size))
    .filter(row => row.some((n, i) => n > 0 && team[i].name !== 'Song Leader')).slice(0, 8);
  const targets: Targets = {};
  team.forEach((role, i) => {
    const sorted = counts.map(row => row[i]).sort((a, b) => a - b);
    const typical = sorted[Math.floor(sorted.length / 2)] || 0;
    targets[role.id] = role.name === 'Backup Vocals' ? typical : Math.min(typical, 1);
  });
  return { samples: counts.length, targets };
}

export function roleCoverage(event: PlanningEvent, role: Role, target: number, members: PlanningMember[], out: Set<string>) {
  const rows = event.event_assignments.filter(row => row.role_id === role.id);
  const people = [...new Set(rows.map(row => row.user_id))].map(id => {
    const member = members.find(person => person.id === id);
    const assignment = rows.find(a => a.user_id === id && a.status === 'confirmed') ||
      rows.find(a => a.user_id === id && a.status === 'pending');
    const state = !assignment ? 'Declined' : out.has(id) ? 'Out' : !member || member.ministry_status !== 'active'
      ? 'Inactive' : assignment.status === 'confirmed' ? 'Confirmed' : 'Pending';
    return { id, name: member ? memberName(member) : 'Member', state };
  });
  const pending = people.filter(person => person.state === 'Pending').length;
  const confirmed = people.filter(person => person.state === 'Confirmed').length;
  return { role, target, people, pending, confirmed, missing: Math.max(0, target - confirmed - pending) };
}

// Count a person once per Sunday, even with two roles or two services.
// A week without a Sunday assignment ends the streak.
export function sundayRotation(events: PlanningEvent[], target: PlanningEvent, roles: Role[]) {
  const allowed = new Set(servingRoles(roles).map(role => role.id));
  const byMember = new Map<string, Set<string>>();
  for (const e of events) {
    if (e.event_type !== 'Sunday Service' || parseISO(e.event_date).getDay() !== 0) continue;
    for (const a of e.event_assignments) {
      if (a.status === 'declined' || !allowed.has(a.role_id)) continue;
      const dates = byMember.get(a.user_id) || new Set<string>();
      dates.add(e.event_date);
      byMember.set(a.user_id, dates);
    }
  }
  const date = parseISO(target.event_date);
  const offset = date.getDay() || 7;
  const sunday = (index: number) => format(subDays(date, offset + index * 7), 'yyyy-MM-dd');
  const lastFour = Array.from({ length: 4 }, (_, i) => sunday(i));
  return (id: string) => {
    const dates = byMember.get(id) || new Set<string>();
    const recent = lastFour.filter(day => dates.has(day));
    let streak = 0;
    while (dates.has(sunday(streak))) streak++;
    const last = [...dates].filter(day => day < target.event_date).sort().pop();
    const next = [...dates].filter(day => day > target.event_date).sort()[0];
    return { recent, streak, last, next };
  };
}

export function teamRotation(events: PlanningEvent[], target: PlanningEvent, roles: Role[], members: PlanningMember[],
  skills: { user_id: string; role_id: string }[], excluded: Set<string>, out: Set<string>, roleId: string) {
  const stats = sundayRotation(events, target, roles);
  const team = servingRoles(roles);
  const assigned = new Set(events.filter(e => e.event_date === target.event_date).flatMap(e => e.event_assignments
    .filter(a => a.status !== 'declined' && team.some(r => r.id === a.role_id)).map(a => a.user_id)));
  const declined = new Set(target.event_assignments.filter(a => a.status === 'declined').map(a => a.user_id));
  return members.filter(m => m.ministry_status === 'active' && !excluded.has(m.id)).map(m => {
    const qualified = team.filter(role => skills.some(skill => skill.user_id === m.id && skill.role_id === role.id));
    const conflict = out.has(m.id) ? 'Out' : declined.has(m.id) ? 'Declined' : assigned.has(m.id) ? 'Scheduled' : '';
    return { id: m.id, name: memberName(m), qualified, conflict, ...stats(m.id) };
  }).filter(m => roleId ? m.qualified.some(role => role.id === roleId) : m.qualified.length > 0)
    .sort((a, b) => Number(!!a.conflict) - Number(!!b.conflict) || a.recent.length - b.recent.length ||
      a.streak - b.streak || (a.last || '').localeCompare(b.last || '') || a.name.localeCompare(b.name));
}
