import { meetingSummary, nextMeetingEvents, practiceVersion, preparationTasks, songPlan } from '../src/lib/serviceMeeting';
import { assignmentCalendar, personalSchedule } from '../src/lib/personalSchedule';
import type { Event, EventAssignment, SetlistSong } from '../src/types';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}
const now = new Date('2026-12-30T10:00:00+08:00');
const service = { id: 'sunday', title: 'Sunday Service', event_type: 'Sunday Service', event_date: '2027-01-03', start_time: '07:30:00',
  end_time: '11:30:00', proposal_due_date: '2026-12-13T15:59:00Z', setlist_required: true } as Event;
const prayer = { ...service, id: 'prayer', title: 'Prayer Meeting', event_type: 'Prayer Meeting', event_date: '2027-01-02', start_time: '18:30:00', end_time: '19:30:00' };
const past = { ...service, id: 'past', event_date: '2026-12-27' };
const closed = { ...service, id: 'closed', lifecycle_override: 'completed' as const };
const future = nextMeetingEvents([closed, service, past, prayer], now);
check(future.map(event => event.id).join() === 'prayer,sunday', 'Offer both next event and next Sunday, excluding past and closed events');
check(nextMeetingEvents([prayer, service], now, 'prayer').length === 1, 'Exclude current event from meeting links');
const open = { assignmentCount: 3, pendingAssignmentCount: 1, declinedAssignmentCount: 1, setlistStatuses: [] };
check(preparationTasks(service, { ...open, teamAssignmentCount: 0 }, now).includes('Song leader only'), 'A leader alone is not the whole team');
check(preparationTasks(service, open, now).join() === '1 declined,1 pending,Setlist overdue', 'Show all outstanding tasks');
check(!preparationTasks({ ...service, setlist_required: false }, open, now).join().includes('Setlist'), 'No setlist tasks on team-only events');
check(preparationTasks(service, { ...open, setlistStatuses: ['revision_requested'] }, now).includes('Needs revision'), 'Submitted revisions have their own task');
const song = { id: 'row', song_id: 'song', position: 1, songs: {title: 'Example', song_key: 'G', chordpro_text: 'Chart available'}, performed_key: 'A', arrangement_section_order: ['V1','C'] } as SetlistSong;
check(songPlan(song).key === 'Key A' && songPlan(song).order === 'V1 → C', 'Use event-specific key and sequence');
check(!songPlan({ ...song, performed_key: '' }).hasKey, 'Library key is not a confirmed team key');
check(songPlan({ ...song, arrangement_section_order: [] }).order === 'Chart order', 'Default to the actual chart');
check(songPlan({ ...song, songs: undefined, arrangement_section_order: null }).order === 'Arrangement needed', 'Flag missing arrangements');
for (const change of [{ performed_key:'G' }, { position:2 }, { arrangement_section_order:['C'] }, { songs:{...song.songs!, chordpro_text:'Updated'} }]) {
  check(practiceVersion(song) !== practiceVersion({ ...song, ...change }), 'Invalidate practice for changed service plans');
}
const structured = { ...song, songs: { ...song.songs!, chordpro_text: '{c: Verse}\n{c: Chorus}\n{c: Verse}' } };
check(songPlan({ ...structured, arrangement_section_order: null }).order === 'V1 → C1 → V2', 'Use chart section codes when there is no override');
check(songPlan({ ...structured, arrangement_section_order: ['v2','C1','C1'] }).order === 'V2 → C1 → C1', 'Use the custom team order, including repeats');
const summary = meetingSummary(service, [song]);
check(summary.includes('Key A') && !summary.includes('Chart available'), 'Practice summary includes keys and no chart text');

function assign(events: Event, status = 'confirmed', role = 'Band') {
  return { events, event_id: events.id, status, roles: { name: role } } as EventAssignment;
}
const slot = (id: string, start: string, end: string) => ({ ...service, id, start_time: start, end_time: end });
const assignments = [
  assign(service), assign(service, 'confirmed', 'Vocals'), assign(slot('overlap', '10:30', '11:40'), 'pending'),
  assign(slot('touch', '11:30', '12:00')), assign(slot('declined', '10:00', '11:00'), 'declined'),
  assign(closed), assign(past), assign(prayer),
];
const { conflicts, confirmed } = personalSchedule(assignments, now);
check(confirmed.length === 3 && confirmed[1].roles.size === 2, 'One event per confirmed date and time, grouped by event');
check(conflicts.get('sunday')?.length === 1 && conflicts.get('overlap')?.length === 2 && conflicts.get('touch')?.length === 1, 'Overlap is symmetric and excludes adjacent appointments');
const calendar = assignmentCalendar(confirmed, now);
check(calendar.includes('DTSTART:20270102T233000Z') && calendar.includes('DTEND:20270103T033000Z'), 'Convert Manila time across midnight');
check(calendar.includes('Band\\, Vocals') && calendar.split('BEGIN:VEVENT').length === 4, 'Export all confirmed roles once');
check(!calendar.includes('overlap@') && !calendar.includes('declined@'), 'Skip unconfirmed events');
const {confirmed: special} = personalSchedule([assign({ ...service, title: '🎤'.repeat(40) + '\nATTENDEE:someone', start_time: '', end_time: null })], now);
const ics = assignmentCalendar(special, now);
check(ics.includes('DTSTART;VALUE=DATE:20270103') && !ics.includes('\nATTENDEE:'), 'All day events and escaped newlines');
check(ics.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75), 'Calendar lines fold by UTF-8 byte length');
