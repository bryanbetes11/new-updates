import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';

export const SONG_READINESS_RULE_DAYS = 90;

interface UsageEvent {
  title: string | null;
  event_date: string;
  event_type: string | null;
}

export interface SongHistoryRow {
  status: string;
  event_id: string;
  events: UsageEvent | UsageEvent[] | null;
  setlist_songs: { song_id: string }[] | null;
}

export interface PreviousSongUse {
  firstDate: string;
  lastDate: string;
  setlistCount: number;
  eventId: string;
  eventTitle: string;
  eventType: string;
}

export type SongHistory = Record<string, PreviousSongUse>;

/** Count approved sets before the service, once per set even if a song has a reprise. */
export function buildSongHistory(rows: SongHistoryRow[], target: { id: string; event_date: string }): SongHistory {
  const history: SongHistory = {};
  for (const row of rows) {
    if (row.status !== 'approved' || row.event_id === target.id) continue;
    const event = Array.isArray(row.events) ? row.events[0] : row.events;
    const date = event?.event_date;
    if (!date || date >= target.event_date) continue;

    for (const songId of new Set(row.setlist_songs?.map(song => song.song_id))) {
      const previous = history[songId];
      if (previous) {
        previous.setlistCount++;
        if (date < previous.firstDate) previous.firstDate = date;
        if (date <= previous.lastDate) continue;
      }
      history[songId] = {
        firstDate: previous?.firstDate ?? date,
        lastDate: date,
        setlistCount: previous?.setlistCount ?? 1,
        eventId: row.event_id,
        eventTitle: event.title?.trim() || 'Untitled event',
        eventType: event.event_type?.trim() || 'Event',
      };
    }
  }
  return history;
}

export interface SongReadinessProjection {
  daysAtTarget: number | null;
  isExempt: boolean;
  meetsRule: boolean;
  readyDate: string | null;
  shortfallDays: number;
}

const SONG_READINESS_EXEMPT_EVENT_TYPES = new Set([
  'custom',
  'prayer meeting',
  'lgtf (midweek)',
  'midweek',
]);

function normalizeEventType(eventType: string | null | undefined) {
  return (eventType || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isSongReadinessRuleExempt(eventType: string | null | undefined) {
  return SONG_READINESS_EXEMPT_EVENT_TYPES.has(normalizeEventType(eventType));
}

export function projectSongReadiness(
  lastUsedDate: string | null | undefined,
  targetDate: string,
  ruleDays = SONG_READINESS_RULE_DAYS,
): SongReadinessProjection {
  if (!lastUsedDate) {
    return {
      daysAtTarget: null,
      isExempt: false,
      meetsRule: true,
      readyDate: null,
      shortfallDays: 0,
    };
  }

  const lastUsed = parseISO(lastUsedDate);
  const daysAtTarget = differenceInCalendarDays(parseISO(targetDate), lastUsed);
  const readyDate = format(addDays(lastUsed, ruleDays), 'yyyy-MM-dd');

  return {
    daysAtTarget,
    isExempt: false,
    meetsRule: daysAtTarget >= ruleDays,
    readyDate,
    shortfallDays: Math.max(ruleDays - daysAtTarget, 0),
  };
}

export function projectSongReadinessForEvent(
  lastUsedDate: string | null | undefined,
  targetDate: string,
  eventType: string | null | undefined,
  ruleDays = SONG_READINESS_RULE_DAYS,
): SongReadinessProjection {
  const projection = projectSongReadiness(lastUsedDate, targetDate, ruleDays);

  if (!isSongReadinessRuleExempt(eventType)) return projection;

  return {
    ...projection,
    isExempt: true,
    meetsRule: true,
    readyDate: null,
    shortfallDays: 0,
  };
}

export interface SongReuseStatus {
  kind: 'recent' | 'meets' | 'unused' | 'exempt' | 'unknown';
  label: string;
  explanation: string;
  gap: string | null;
  usage?: PreviousSongUse;
  ruleDate: string | null;
}

/** A short interval is information for review. It never decides whether a song can be added. */
export function describeSongReuse(
  history: SongHistory | null,
  songId: string,
  target: { event_date: string; event_type: string },
  today: string,
): SongReuseStatus {
  const rule = `${SONG_READINESS_RULE_DAYS}-day rule`;
  const usage = history?.[songId];
  const projection = projectSongReadinessForEvent(usage?.lastDate, target.event_date, target.event_type);
  const details = { usage, ruleDate: projection.readyDate, gap: null };
  if (projection.isExempt) {
    return { ...details, kind: 'exempt', label: 'Exempt', explanation: `${target.event_type} setlists are exempt from the ${rule}.` };
  }
  if (!history) {
    return { ...details, kind: 'unknown', label: 'No data', explanation: 'Song history is unavailable. Reload the event to check previous setlists.' };
  }
  const days = projection.daysAtTarget;
  if (!usage || days === null) {
    return { ...details, kind: 'unused', label: 'No prior use', explanation: 'This song has no earlier approved setlists on record.' };
  }
  const gap = days % 7 === 0
    ? `${days / 7} ${days === 7 ? 'week' : 'weeks'} apart`
    : `${days} ${days === 1 ? 'day' : 'days'} apart`;
  if (projection.meetsRule) {
    return {
      ...details, gap, kind: 'meets', label: `${SONG_READINESS_RULE_DAYS}+ days`,
      explanation: `The services are ${gap}, which meets the ${rule}.`,
    };
  }
  const date = format(parseISO(usage.lastDate), 'MMM d');
  return {
    ...details, gap, kind: 'recent',
    label: `${usage.lastDate < today ? 'Used' : 'Set for'} ${date}`,
    explanation: `The services are ${gap}. A reviewer can approve an exception to the ${rule}.`,
  };
}
