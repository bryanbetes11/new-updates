import type { EventAssignment } from '../types';
import { compareEventSchedule } from './eventChronology';
import { personalSchedule } from './personalSchedule';
import { scheduleSearch } from './scheduleSearch';
import { churchToday } from './workflowDates';

export type StatusFilter = 'all' | EventAssignment['status'];

export function assignmentStatus(raw: string | null): StatusFilter {
  return raw === 'pending' || raw === 'confirmed' || raw === 'declined' ? raw : 'all';
}

// Today's and upcoming assignments come first. Older invitations still awaiting
// a reply stay available, while historical responses live in event history.
export function assignmentView(assignments: EventAssignment[], now: Date, status: StatusFilter, search: string, overlapOnly: boolean) {
  const today = churchToday(now);
  const active: EventAssignment[] = [];
  const earlier: EventAssignment[] = [];
  for (const row of assignments) {
    if (!row.events?.event_date) continue;
    if (row.events.event_date >= today) active.push(row);
    else if (row.status === 'pending') earlier.push(row);
  }
  active.sort((a, b) => compareEventSchedule(a.events!, b.events!));
  earlier.sort((a, b) => compareEventSchedule(a.events!, b.events!, 'descending'));
  const schedule = personalSchedule(active, now);
  const matches = scheduleSearch(search);
  const overlaps = (row: EventAssignment) => row.status !== 'declined' && schedule.conflicts.has(row.event_id);
  const rows = [...active, ...earlier];
  const overlapCount = rows.filter(overlaps).length;
  const matching = rows.filter(row => (!overlapOnly || overlaps(row)) && matches(row.events!, row.roles?.name));
  const counts = { all: matching.length, confirmed: 0, pending: 0, declined: 0 };
  for (const item of matching) counts[item.status]++;
  return {
    today, schedule, counts, overlapCount, total: rows.length,
    items: matching.filter(row => status === 'all' || row.status === status),
  };
}
