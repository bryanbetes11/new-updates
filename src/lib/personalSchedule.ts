import { compareEventSchedule } from './eventChronology';
import { EVENT_TIMEZONE_OFFSET, isEventCompleted } from './eventLifecycle';
import type { Event, EventAssignment } from '../types';

type Slot = {
  event: Event;
  start: number;
  end: number | null;
  roles: Set<string>;
};

function interval(event: Event) {
  const at = (time: string) => Date.parse(`${event.event_date}T${time}${EVENT_TIMEZONE_OFFSET}`);
  const start = at(event.start_time || '00:00');
  const end = event.end_time && event.start_time ? at(event.end_time) : NaN;
  return { start, end: end > start ? end : null };
}

// A person may have several roles in one service. Count that service once.
export function personalSchedule(assignments: EventAssignment[], now = new Date()) {
  const slots = new Map<string, Slot>();
  for (const { events: event, status, roles } of assignments) {
    if (!event || status === 'declined' || isEventCompleted(event)) continue;
    const { start, end } = interval(event);
    if (!Number.isFinite(start) || (end ?? (event.start_time ? start : start + 86400000)) <= now.getTime()) continue;
    const slot = slots.get(event.id) ?? { event, start, end, roles: new Set<string>() };
    if (status === 'confirmed') slot.roles.add(roles?.name?.trim() || 'Team');
    slots.set(event.id, slot);
  }

  const ordered = [...slots.values()].sort((a, b) => compareEventSchedule(a.event, b.event));
  const conflicts = new Map<string, Event[]>();
  const addConflict = (id: string, other: Event) => conflicts.set(id, [...(conflicts.get(id) || []), other]);
  for (const [i, a] of ordered.entries()) {
    if (!a.event.start_time) continue;
    for (let j = i + 1; j < ordered.length; j++) {
      const b = ordered[j];
      if (!b.event.start_time) continue;
      if (b.start !== a.start && b.start >= (a.end ?? a.start)) break;
      addConflict(a.event.id, b.event);
      addConflict(b.event.id, a.event);
    }
  }
  return { conflicts, confirmed: ordered.filter(slot => slot.roles.size > 0) };
}

const escapeText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&');
const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const encoder = new TextEncoder();

// Fold long UTF-8 lines at 75 octets, including the continuation space.
function foldLine(line: string) {
  let bytes = 0;
  let output = '';
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    bytes += size;
    output += character;
  }
  return output;
}

export function assignmentCalendar(confirmed: Slot[], now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ServeSync//My Assignments//EN', 'CALSCALE:GREGORIAN'];
  for (const { event, roles, start, end } of confirmed) {
    lines.push('BEGIN:VEVENT', `UID:${encodeURIComponent(event.id)}@servesync`, `DTSTAMP:${utc(now.getTime())}`);
    if (event.start_time) {
      lines.push(`DTSTART:${utc(start)}`);
      if (end) lines.push(`DTEND:${utc(end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${event.event_date.replace(/-/g, '')}`);
    }
    lines.push(
      `SUMMARY:${escapeText(event.title || event.event_type)} · ${escapeText([...roles].join(', '))}`,
      'DESCRIPTION:Confirmed in ServeSync. Check My Assignments for schedule changes.',
      'END:VEVENT',
    );
  }
  return [...lines, 'END:VCALENDAR', ''].map(foldLine).join('\r\n');
}
