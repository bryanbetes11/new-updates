import {
  buildSongHistory, describeSongReuse, isSongReadinessRuleExempt, projectSongReadiness,
  projectSongReadinessForEvent, type SongHistoryRow,
} from '../src/lib/songReadiness';
import { resolveSetlistEvent } from '../src/lib/sharedSetlist';

function expectEqual(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

const meetsByEvent = projectSongReadiness('2026-06-27', '2026-09-20');
expectEqual(meetsByEvent.daysAtTarget, 85, 'projects age directly to the event date');
expectEqual(meetsByEvent.meetsRule, false, '85 days does not meet the 90-day rule');
expectEqual(meetsByEvent.shortfallDays, 5, 'reports the exact event-day shortfall');
expectEqual(meetsByEvent.readyDate, '2026-09-25', 'reports the date the song becomes eligible');

const readyByEvent = projectSongReadiness('2026-06-07', '2026-09-20');
expectEqual(readyByEvent.daysAtTarget, 105, 'projects a ready song to the event date');
expectEqual(readyByEvent.meetsRule, true, '105 days meets the rule');
expectEqual(readyByEvent.shortfallDays, 0, 'ready songs have no shortfall');

const neverUsed = projectSongReadiness(null, '2026-09-20');
expectEqual(neverUsed.daysAtTarget, null, 'never-used songs have no age');
expectEqual(neverUsed.meetsRule, true, 'never-used songs are eligible');
expectEqual(neverUsed.readyDate, null, 'never-used songs do not need an eligibility date');

const recentlyUsedDate = '2026-09-01';
const targetDate = '2026-09-20';
for (const eventType of ['Custom', '  CUSTOM  ', 'Prayer Meeting', 'LGTF (Midweek)', 'Midweek', '  PRAYER   MEETING  ']) {
  const projection = projectSongReadinessForEvent(recentlyUsedDate, targetDate, eventType);
  expectEqual(projection.isExempt, true, `${eventType} is marked exempt`);
  expectEqual(projection.meetsRule, true, `${eventType} bypasses the 90-day rule`);
  expectEqual(projection.shortfallDays, 0, `${eventType} has no readiness shortfall`);
  expectEqual(projection.readyDate, null, `${eventType} does not need a readiness date`);
}

const sundayProjection = projectSongReadinessForEvent(recentlyUsedDate, targetDate, 'Sunday Service');
expectEqual(sundayProjection.isExempt, false, 'Sunday Service is not exempt');
expectEqual(sundayProjection.meetsRule, false, 'Sunday Service still flags repeats within 90 days');
expectEqual(sundayProjection.shortfallDays, 71, 'Sunday Service keeps the calculated shortfall');
expectEqual(isSongReadinessRuleExempt('Midweek Rehearsal'), false, 'similar event type names are not exempt');

const customProjection = projectSongReadinessForEvent('2026-10-11', '2026-10-24', 'Custom');
expectEqual(customProjection.daysAtTarget, 13, 'Custom events preserve actual song usage history');
expectEqual(customProjection.meetsRule, true, 'Custom events allow a song used only 13 days earlier');
expectEqual(customProjection.shortfallDays, 0, 'Custom events have no shortfall');

const service = { id: 'service', org_id: 'team', event_type: 'Sunday Service', event_date: '2027-01-31' };
const rehearsal = { ...service, id: 'practice', linked_event_id: service.id, event_type: 'Rehearsals', event_date: '2027-01-29' };
const target = resolveSetlistEvent(rehearsal, service);
const today = '2027-01-10'; // Three weeks before the target service.
function priorSet(id: string, date: string, songs: string[], status = 'approved') {
  return {
    event_id: id, status,
    events: { title: id, event_date: date, event_type: 'Sunday Service' },
    setlist_songs: songs.map(song_id => ({ song_id })),
  } satisfies SongHistoryRow;
}
const older = priorSet('older', '2026-05-03', ['regular']);
const history = buildSongHistory([
  priorSet('latest', '2027-01-03', ['regular', 'introduced', 'introduced']),
  { ...older, events: [older.events] },
  priorSet('other', '2026-12-06', ['regular']),
  priorSet('boundary', '2026-11-02', ['90-days']),
  priorSet('recent', '2026-11-03', ['89-days']),
  priorSet('scheduled', '2027-01-24', ['scheduled']),
  priorSet('pending', '2027-01-09', ['regular', 'unused'], 'pending_review'),
  priorSet('draft', '2027-01-09', ['unused'], 'draft'),
  priorSet('service', '2027-01-07', ['regular']),
  priorSet('same-day', '2027-01-31', ['regular']),
  priorSet('later', '2027-02-07', ['regular', 'unused']),
], target);
const reuse = (id: string) => describeSongReuse(history, id, target, today);
expectEqual(reuse('introduced').kind, 'recent', 'one earlier use still needs a reviewer decision');
expectEqual(reuse('introduced').usage?.setlistCount, 1, 'a reprise counts as one earlier set');
expectEqual(reuse('regular').usage?.setlistCount, 3, 'counts earlier approved sets only');
expectEqual(reuse('regular').usage?.firstDate, '2026-05-03', 'retains the first recorded use despite row order');
expectEqual(reuse('regular').usage?.eventId, 'latest', 'shows the most recent earlier approved event');
expectEqual(reuse('regular').label, 'Used Jan 3', 'badge shows actual prior set date');
expectEqual(reuse('regular').gap, '4 weeks apart', 'gap uses the service, not the rehearsal or submission date');
expectEqual(reuse('regular').ruleDate, '2027-04-03', '90-day reference date is still available');
expectEqual(reuse('89-days').kind, 'recent', '89 days triggers a warning');
expectEqual(reuse('90-days').kind, 'meets', 'exactly 90 days clears the warning');
expectEqual(reuse('unused').kind, 'unused', 'no earlier approved set is distinct from an established song');
expectEqual(reuse('scheduled').label, 'Set for Jan 24', 'scheduled uses are not reported as past performances');
expectEqual(describeSongReuse(null, 'unused', target, today).kind, 'unknown', 'failed history must not imply first use');
expectEqual(describeSongReuse(history, 'regular', { ...target, event_type: 'Custom' }, today).kind, 'exempt', 'existing exceptions suppress the warning');
