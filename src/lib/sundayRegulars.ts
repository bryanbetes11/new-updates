import type { Role } from '../types';
import { EVENT_TIMEZONE_OFFSET, isEventCompleted } from './eventLifecycle';
import { assignmentOption, linkedRehearsals, type AssignmentRoster } from './planningAssignments';
import { memberName, servingRoles, type PlanningEvent } from './teamPlanning';

export type SundayRegular = {
  id: string; role_id: string; user_id: string;
  quarter_start?: string | null;
  excluded_event_ids?: string[];
};
export type AutomaticSlot = Pick<SundayRegular, 'role_id' | 'user_id'> & { assignment_id: string; event_id: string };
export type SundayRoster = AssignmentRoster & { regulars: SundayRegular[]; automatic: AutomaticSlot[] };

export const instrumentRoles = ['Keys', 'Guitar', 'Bass', 'Drums'];

export function quarterStart(day: string) {
  const index = Math.floor((Number(day.slice(5, 7)) - 1) / 3);
  return day.slice(0, 4) + '-' + ['01','04','07','10'][index] + '-01';
}

export function quarterLabel(start: string) {
  return 'Q' + Math.ceil(Number(start.slice(5, 7)) / 3) + ' ' + start.slice(0, 4);
}

export function regularForPeriod(roster: SundayRoster, roleId: string, quarter: string | null = null) {
  return roster.regulars.find(r => r.role_id === roleId && (r.quarter_start ?? null) === quarter);
}

// Quarter choices take precedence even on a skipped date. Leave the role open
// for a substitute instead of inviting the year-round player that day.
export function regularForDate(roster: SundayRoster, roleId: string, day: string) {
  return regularForPeriod(roster, roleId, quarterStart(day)) || regularForPeriod(roster, roleId);
}

export function inRegularPeriod(roster: SundayRoster, roleId: string, day: string, quarter: string | null) {
  const start = quarterStart(day);
  return quarter ? start === quarter : !regularForPeriod(roster, roleId, start);
}

export function upcomingSunday(event: PlanningEvent, now: Date) {
  return event.event_type === 'Sunday Service' && !isEventCompleted(event) &&
    new Date(event.event_date + 'T00:00:00Z').getUTCDay() === 0 &&
    new Date(event.event_date + 'T' + (event.start_time || '23:59') + EVENT_TIMEZONE_OFFSET) > now;
}

// A regular is chosen for a role, not for a particular date. Check leave and
// existing bookings separately for every Sunday, including linked rehearsals.
export function regularCandidates(roster: SundayRoster, roleId: string, quarter: string | null = null, today = '') {
  const conflicts = roster.regulars.filter(r => r.role_id !== roleId && (!r.quarter_start ||
    (quarter ? r.quarter_start === quarter : !today || r.quarter_start >= quarterStart(today))));
  const members = new Set(roster.skills.filter(s => s.role_id === roleId).map(s => s.user_id));
  return roster.members.filter(m => members.has(m.id) && m.ministry_status === 'active' && !roster.excluded.has(m.id))
    .map(m => ({ id: m.id, name: memberName(m), otherRole: conflicts.find(r => r.user_id === m.id)?.role_id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function pendingRegularSlots(roster: SundayRoster, regular: SundayRegular, now: Date, quarter: string | null = regular.quarter_start ?? null) {
  const slots = roster.automatic.filter(s => s.role_id === regular.role_id && s.user_id === regular.user_id);
  return slots.filter(slot => roster.events.some(e => e.id === slot.event_id && upcomingSunday(e, now)
    && inRegularPeriod(roster, regular.role_id, e.event_date, quarter)
    && e.event_assignments.some(a => a.id === slot.assignment_id && a.status === 'pending'
      && a.user_id === regular.user_id && a.role_id === regular.role_id)));
}

export function sundayPreview(roster: SundayRoster, roles: Role[], role: Role, memberId: string, today: string, now: Date,
  quarter: string | null = null, excludedIds: string[] = []) {
  const current = regularForPeriod(roster, role.id, quarter) || regularForPeriod(roster, role.id);
  const pending = current ? pendingRegularSlots(roster, current, now, quarter) : [];
  const replacing = pending.filter(slot => current?.user_id !== memberId || excludedIds.includes(slot.event_id));
  const releases = new Set(replacing.map(s => s.assignment_id));
  const events = !releases.size ? roster.events : roster.events.map(e => ({
    ...e, event_assignments: e.event_assignments.filter(a => !a.id || !releases.has(a.id)),
    song_leader_id: role.name === 'Song Leader' && replacing.some(s => s.event_id === e.id) ? null : e.song_leader_id,
  }));
  const eligible = regularCandidates(roster, role.id, quarter, today).some(person => person.id === memberId && !person.otherRole);
  const serving = new Set(servingRoles(roles).map(r => r.id));
  const booked = new Set<string>();
  const sundays = events.filter(e => upcomingSunday(e, now) && inRegularPeriod(roster, role.id, e.event_date, quarter)).sort((a, b) =>
    a.event_date.localeCompare(b.event_date) || (a.start_time || '23:59').localeCompare(b.start_time || '23:59') || a.id.localeCompare(b.id));
  return sundays.map(event => {
    const existing = event.event_assignments.find(a => a.user_id === memberId && a.role_id === role.id);
    const option = assignmentOption({ ...roster, events }, event, roles, role, [memberId], today, now);
    let reason = option.reason;
    if (existing?.status === 'declined') reason = 'Declined';
    else if (existing) reason = 'Already assigned';
    else if (!eligible) reason = 'Not eligible';
    else if (event.song_leader_id && role.name === 'Song Leader') reason = 'Role already staffed';
    else if (event.song_leader_id === memberId || booked.has(event.event_date)) reason = 'Scheduled';
    else if (!reason && linkedRehearsals(events, event, role).some(rehearsal => events.some(other =>
      other.event_date === rehearsal.event_date && other.event_assignments.some(a => a.user_id === memberId &&
        a.status !== 'declined' && serving.has(a.role_id) && (other.id !== rehearsal.id || a.role_id !== role.id))))) {
      reason = 'Rehearsal conflict';
    }
    const skipped = excludedIds.includes(event.id);
    const adjustable = !!quarter && (skipped || !reason || pending.some(slot => slot.event_id === event.id));
    if (skipped) reason = 'Skipped';
    if (!reason) booked.add(event.event_date);
    return { ...option, reason, adjustable, skipped };
  });
}
