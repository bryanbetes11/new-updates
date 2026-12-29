import { confirmedTeam, isMeetingPlan, meetingChanges, meetingPlan, planVersion, teamReadiness } from '../src/lib/meetingPlan';
import type { EventAssignment, SetlistSong } from '../src/types';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}
const first = { id: '1', song_id: 'a', position: 1, songs: { title: 'Opening', song_key: 'D' }, performed_key: 'D', arrangement_section_order: ['V1','C1'], notes: 'Private detail', youtube_url: 'private-reference' } as SetlistSong;
const second = { ...first, id: '2', song_id: 'b', songs: { ...first.songs!, title: 'Closing' }, position: 2 };
const reprise = { ...first, id: '3', position: 3 };
const before = meetingPlan([first, second, reprise]);
const after = meetingPlan([second, { ...first, performed_key: 'E', arrangement_section_order: ['V1','C1','C1'] }, { ...first, id: '4', song_id: 'c' }]);
check(isMeetingPlan(before) && !isMeetingPlan([null]) && !isMeetingPlan([{ ...before[0], title: {} }]), 'Validate shared comparison records before rendering');
const edits = meetingChanges(before, after);
check(edits.length === 4 && edits[0].descriptions[0].includes('#2 → #1'), 'Report changed order, including a reprise');
check(edits[1].descriptions.includes('Key D → Key E') && edits[1].descriptions.includes('Arrangement · V1 → C1 → V1 → C1 → C1'), 'Show old and new key and arrangement');
check(edits[2].descriptions[0].startsWith('Added') && edits[3].descriptions[0] === 'Removed from #3', 'Identify additions and removals separately');
check(!JSON.stringify(before).includes('Private detail') && !JSON.stringify(before).includes('private-reference'), 'Exclude notes and URLs from comparison data');
const blankReference = meetingPlan([{ ...first, youtube_url: undefined } as unknown as SetlistSong]);
check(!meetingChanges(blankReference, meetingPlan([{ ...first, youtube_url: '' }])).length, 'Saving an empty reference should not report a change');
const single = meetingPlan([first]);
const rebuilt = meetingPlan([{ ...first, id: 'replacement' }]);
check(meetingChanges(single, rebuilt).length === 0 && planVersion(single) === planVersion(rebuilt), 'Rebuilding rows without song changes keeps replies current');
for (const replacement of [{ performed_key: 'F' }, { notes: 'updated' }, { arrangement_section_order: ['C1'] }, { arrangement_chordpro_text: 'changed' }, { youtube_url: 'updated' }]) {
  const updated = meetingPlan([{ ...first, ...replacement }]);
  check(meetingChanges(single, updated).length === 1 && planVersion(single) !== planVersion(updated), 'Every change requiring practice has a matching change description');
}
const assignment = (user_id: string, name: string, status = 'confirmed') => ({ user_id, status, roles: { name }, profiles: { first_name: user_id, ministry_status: 'active' } } as EventAssignment);
const team = confirmedTeam([assignment('one','Keys'), assignment('one','Guitar'), assignment('two','Bass'), assignment('three','Backup Vocals','pending'), assignment('four','Audio'), assignment('five','Participant')], new Set(['four']));
check(team.length === 2 && team[0].roles.length === 2, 'Group confirmed roles by active, available person');
const replies = [{ user_id: 'one', readiness: 'practiced' as const, version: planVersion(before) }];
check(teamReadiness(team, replies, planVersion(before))[0].status === 'practiced', 'Count practice on the approved version');
const current = teamReadiness(team, replies, planVersion(after));
check(current[0].status === 'changed' && current[1].status === 'waiting', 'Stale replies require rechecking and unanswered members stay separate');
