import { chartOrder } from './chartSections';
import { compareEventSchedule } from './eventChronology';
import { hasEventScheduleEnded, isEventCompleted } from './eventLifecycle';
import { getSetlistReminderState } from './setlistReminder';
import type { EventPreparationInput } from './eventPreparation';
import type { Event, SetlistSong } from '../types';

export type MeetingEvent = Pick<Event, 'id' | 'title' | 'event_date' | 'event_type' | 'start_time' | 'end_time' | 'lifecycle_override' | 'setlist_required' | 'proposal_due_date' | 'linked_event_id'>;

export function nextMeetingEvents(events: MeetingEvent[], now: Date, excludeId?: string) {
  return events.filter(event => event.id !== excludeId && !isEventCompleted(event) && !hasEventScheduleEnded(event, now))
    .sort((a, b) => compareEventSchedule(a, b));
}

export function preparationTasks(event: MeetingEvent, input: EventPreparationInput, now: Date) {
  const tasks: string[] = [];
  if (!input.assignmentCount) tasks.push('No team assigned');
  else if (input.teamAssignmentCount === 0) tasks.push('Song leader only');
  if (input.declinedAssignmentCount) tasks.push(`${input.declinedAssignmentCount} declined`);
  if (input.pendingAssignmentCount) tasks.push(`${input.pendingAssignmentCount} pending`);

  if (event.setlist_required === false) return tasks;
  const statuses = input.setlistStatuses;
  if (statuses.includes('approved')) tasks.push('Approved set');
  else if (statuses.includes('pending_review')) tasks.push('In review');
  else if (statuses.includes('revision_requested') || statuses.includes('rejected')) tasks.push('Needs revision');
  else if (getSetlistReminderState(event, statuses, now) === 'overdue') tasks.push('Setlist overdue');
  else if (statuses.includes('draft')) tasks.push('Draft set');
  else tasks.push('No setlist yet');
  return tasks;
}

export function songPlan(song: SetlistSong) {
  const key = song.performed_key?.trim();
  const fallback = song.songs?.song_key?.trim();
  const order = chartOrder(song.songs?.chordpro_text, song.arrangement_section_order).join(' → ');
  const canOpenChart = Boolean(song.songs?.chordpro_text?.trim());
  const hasChart = canOpenChart || !!song.songs?.chart_on_file;
  return {
    title: song.songs?.title || 'Untitled song',
    key: key ? `Key ${key}` : fallback ? `Library key ${fallback} · confirm` : 'Key needed',
    hasKey: Boolean(key),
    hasChart,
    canOpenChart,
    order: order || (hasChart ? 'Chart order' : 'Arrangement needed'),
  };
}

// Do not keep the chart, lyrics or team notes in the personal checklist.
export function practiceVersion(song: SetlistSong) {
  return changeToken([song.song_id, song.position, song.performed_key, song.songs?.song_key,
    song.arrangement_section_order, song.songs?.chordpro_text, song.notes?.trim() || '', song.youtube_url?.trim() || '', song.arrangement_chordpro_text]);
}

export function changeToken(fields: unknown[]) {
  const source = JSON.stringify(fields);
  let version = 0;
  for (let i = 0; i < source.length; i++) version = (Math.imul(31, version) + source.charCodeAt(i)) | 0;
  return String(version);
}

export function meetingSummary(event: Pick<Event, 'title' | 'event_date'>, songs: SetlistSong[]) {
  const lines = songs.map((song, i) => {
    const plan = songPlan(song);
    return `${i + 1}. ${plan.title} · ${plan.key} · ${plan.order}${!plan.hasChart ? ' · No chart' : ''}`;
  });
  return [`${event.title} · ${event.event_date}`, ...lines, 'Check ServeSync for the latest keys and arrangements.'].join('\n');
}
