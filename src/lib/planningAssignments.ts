import type { Role } from '../types';
import { isEventCompleted, hasEventScheduleEnded } from './eventLifecycle';
import { getOutMemberIdsForDate, type MemberAvailabilityWindow } from './memberAvailability';
import { servingRoles, suggestTargets, teamRotation, type PlanningEvent, type PlanningMember, type Targets } from './teamPlanning';

export type AssignmentRoster = {
  events: PlanningEvent[];
  members: PlanningMember[];
  skills: { user_id: string; role_id: string }[];
  excluded: Set<string>;
  leave: MemberAvailabilityWindow[];
  targets: Map<string, Targets>;
};

export function linkedRehearsals(events: PlanningEvent[], event: PlanningEvent, role: Role) {
  if (role.name === 'Song Leader' || event.event_type === 'Rehearsals') return [];
  return events.filter(row => row.event_type === 'Rehearsals' && row.linked_event_id === event.id);
}

// A streak is context for leaders, never a reason to keep a regular player out.
export function planningCandidates(roster: AssignmentRoster, event: PlanningEvent, roles: Role[], role: Role) {
  const out = getOutMemberIdsForDate(roster.leave, event.event_date);
  const members = teamRotation(roster.events, event, roles, roster.members, roster.skills, roster.excluded, out, role.id);
  const rehearsals = linkedRehearsals(roster.events, event, role);
  const away = new Set(rehearsals.flatMap(r => [...getOutMemberIdsForDate(roster.leave, r.event_date)]));
  return members.map(person => {
    if (person.conflict) return person;
    if (away.has(person.id)) return { ...person, conflict: 'Out for rehearsal' };
    if (rehearsals.some(r => r.event_assignments.some(a => a.user_id === person.id && a.status === 'declined'))) {
      return { ...person, conflict: 'Declined rehearsal' };
    }
    return person;
  });
}

export function assignmentCapacity(roster: AssignmentRoster, event: PlanningEvent, roles: Role[], role: Role, today: string) {
  const custom = roster.targets.get(event.id)?.[role.id];
  const multiple = role.name === 'Backup Vocals';
  const limit = custom ?? (multiple ? suggestTargets(roster.events, event, roles, today).targets[role.id] || 1 : 1);
  const current = event.event_assignments.filter(row => row.role_id === role.id);
  // A single player who declined needs a replacement via Team, never a duplicate row.
  const taken = multiple ? current.filter(row => row.status !== 'declined').length : current.length;
  return { limit, remaining: Math.max(0, limit - taken) };
}

export function assignmentOption(roster: AssignmentRoster, event: PlanningEvent, roles: Role[], role: Role,
  memberIds: string[], today: string, now: Date) {
  const { limit, remaining } = assignmentCapacity(roster, event, roles, role, today);
  const rehearsals = linkedRehearsals(roster.events, event, role);
  const candidates = planningCandidates(roster, event, roles, role);
  let reason = '';
  if (isEventCompleted(event) || hasEventScheduleEnded(event, now)) reason = 'Service ended';
  else if (!servingRoles(roles).some(r => r.id === role.id)) reason = 'Role unavailable';
  else if (!limit) reason = 'Target set to zero';
  else if (!remaining) reason = 'Role already staffed';
  else if (!memberIds.length) reason = 'Select a member';
  else if (memberIds.length > remaining || new Set(memberIds).size !== memberIds.length) reason = 'Not enough spots';
  else if (rehearsals.some(e => isEventCompleted(e) || hasEventScheduleEnded(e, now))) reason = 'Rehearsal ended';
  else for (const id of memberIds) {
    const match = candidates.find(person => person.id === id);
    if (!match) { reason = 'Member unavailable'; break; }
    if (match.conflict) { reason = match.conflict; break; }
  }
  return { event, limit, remaining, reason, rehearsals };
}

type ServiceOption = ReturnType<typeof assignmentOption>;

// Each monthly shortcut covers only unambiguous dates. When two services on the
// same day are both available, let the leader pick the right one individually.
export function assignmentMonths(options: ServiceOption[]) {
  const groups = new Map<string, ServiceOption[]>();
  for (const option of options) {
    const month = option.event.event_date.slice(0, 7);
    const rows = groups.get(month) || [];
    rows.push(option);
    groups.set(month, rows);
  }
  return [...groups.values()].map(rows => {
    const available = rows.filter(row => !row.reason);
    const uniqueDays = new Set(available.map(row => row.event.event_date));
    const bulkIds = uniqueDays.size === available.length ? available.map(row => row.event.id) : [];
    return { rows, bulkIds };
  });
}

export function assignmentRequest(roleId: string, memberIds: string[], options: ServiceOption[]) {
  if (!memberIds.length || !options.length || options.some(o => o.reason) ||
    new Set(options.map(o => o.event.event_date)).size !== options.length ||
    new Set(options.map(o => o.event.event_type)).size !== 1) return null;
  return {
    p_role_id: roleId,
    p_member_ids: memberIds,
    p_services: options.map(({ event, limit }) => ({
      event_id: event.id, service_date: event.event_date, starts_at: event.start_time || null, seats: limit,
    })),
  };
}
