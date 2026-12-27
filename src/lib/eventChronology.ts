export interface ScheduledEventLike {
  event_date: string;
  start_time?: string | null;
}

const END_OF_DAY = '23:59:59.999';

export function eventScheduleKey(event: ScheduledEventLike) {
  const startTime = event.start_time?.trim() || END_OF_DAY;
  return `${event.event_date}T${startTime}`;
}

export function compareEventSchedule(
  a: ScheduledEventLike,
  b: ScheduledEventLike,
  direction: 'ascending' | 'descending' = 'ascending',
) {
  const comparison = eventScheduleKey(a).localeCompare(eventScheduleKey(b));
  return direction === 'descending' ? -comparison : comparison;
}

interface CalendarDate {
  type: 'birthday' | 'leave';
  date: string;
  name: string;
}

// Events are already filtered by the selected lifecycle tab and search.
export function getEventListItems<T extends ScheduledEventLike & { id: string }>(
  events: T[], entries: CalendarDate[], today: string, showPast: boolean, search: string,
) {
  const birthdays = new Map<string, CalendarDate>();
  if (!showPast) {
    const term = search.toLowerCase();
    for (const entry of entries) {
      if (entry.type !== 'birthday' || entry.date < today || !entry.name.toLowerCase().includes(term)) continue;
      birthdays.set(`bday-${entry.name}-${entry.date}`, entry);
    }
  }

  const items = [
    ...events.map(event => ({
      kind: 'event' as const, key: event.id, sortDate: event.event_date, sortKey: eventScheduleKey(event), event,
    })),
    ...Array.from(birthdays, ([key, entry]) => ({
      kind: 'birthday' as const, key, sortDate: entry.date, sortKey: eventScheduleKey({ event_date: entry.date }), entry,
    })),
  ];
  return items.sort((a, b) => showPast ? b.sortKey.localeCompare(a.sortKey) : a.sortKey.localeCompare(b.sortKey));
}

// Split only after sorting so the grid and rows form one continuous timeline.
export function splitEventList<T>(items: T[]) {
  return { featuredItems: items.slice(0, 4), remainingItems: items.slice(4) };
}
