import {
  assignRemaining, confirmedObservations, dueOptions, followUpChanges, isObservationDraftList, newObservation, observationIssue, observationOwners,
  observationRows, splitObservation, suggestedOwners,
} from '../src/lib/observationLog';
import type { EventAssignment, PostEventObservation } from '../src/types';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}

// Role lineup and response patterns reflect the December 27 ServeSync service.
// The names and note contents here are invented for the test.
const lineup = ['Song Leader', 'Keys', 'Guitar', 'Bass', 'Drums', 'Visuals', 'Lights', 'Audio', 'Backup Vocals', 'Backup Vocals', 'Backup Vocals'];
const memberships = lineup.map((_, i) => ({ id: String(i), first_name: 'Member', last_name: String(i + 1) }));
const assignments = lineup.map((name, i) => ({
  user_id: String(i), status: [5, 9, 10].includes(i) ? 'pending' : 'confirmed', roles: { name },
})) as EventAssignment[];
const owners = observationOwners(memberships, [
  ...assignments, assignments[7], { ...assignments[7], user_id: 'excluded' },
  { ...assignments[7], user_id: '0', status: 'declined' },
]);
check(owners.length === 11 && suggestedOwners(owners, 'sound').length === 1, 'No excluded or declined audio suggestions');
check(owners[7].roles.length === 1 && suggestedOwners(owners, 'sound')[0].id === '7', 'Only one suggestion for duplicate assignments');
check(suggestedOwners(owners, 'instruments').length === 4, 'Band roles match instruments');
check(suggestedOwners(owners, 'lighting')[0]?.id === '6', 'Lights role matches lighting');
check(suggestedOwners(owners, 'service_flow').map(o => o.id).join() === '0,5', 'Flow includes leader and visuals');
check(suggestedOwners(owners, 'other').length === 0, 'No unrelated suggestion');
check(dueOptions('2026-12-27')[2].value === '2027-01-03', 'Next Sunday skips the current Sunday');
check(dueOptions('2026-12-31')[1].value === '2027-01-01', 'Tomorrow crosses year boundary');
check(dueOptions('2027-01-02')[2].value === '2027-01-03', 'Saturday to Sunday');

const note = {
  ...newObservation('team'), assigned_to: '7', due_date: '2027-01-03',
  observation: '  1. Sound: Check cable\r\n\n• lighting: Adjust lights\n  Confirm arrival time  \n- Cue: microphone\n',
};
const batch = splitObservation(note);
check(batch.length === 4 && batch[0].id === note.id && isObservationDraftList(batch), 'Only nonempty lines make new notes with stable UUIDs');
check(batch.map(n => n.category).join() === 'sound,lighting,team,team', 'Recognize explicit area prefixes and retain the selected area otherwise');
check(batch[0].observation === 'Check cable' && batch[3].observation === 'Cue: microphone', 'Preserve unrecognized prefixes');
check(batch[0].assigned_to === '7' && batch.slice(1).every(n => !n.assigned_to && !n.due_date), 'Splitting never silently multiplies an assignment');
check(!isObservationDraftList([note, note]) && !isObservationDraftList([{ ...note, category: 'fake' }]), 'Reject malformed drafts');
check(!isObservationDraftList([{ ...note, id: 'bad' }]) && !isObservationDraftList([null]), 'Reject missing items or invalid IDs');
check(observationRows([note], 'event', 'user', true)[0].observation === note.observation.trim(), 'A multiline note stays intact without an explicit split');
const second = { ...batch[1], assigned_to: '6', due_date: '2027-01-01' };
const shared = assignRemaining([batch[0], second, batch[2], newObservation()], batch[0]);
check(shared[1].assigned_to === '6' && shared[1].due_date === '2027-01-01', 'Bulk action never overwrites an assigned item');
check(shared[2].assigned_to === '7' && shared[2].due_date === '2027-01-03' && !shared[3].assigned_to, 'Apply both fields to nonempty unassigned notes only');
check(!observationIssue(note, owners, '2027-01-03'), 'Today is valid');
check(observationIssue(note, owners, '2027-01-04'), 'An overdue recovered draft requires a fresh date');
check(observationIssue({ ...note, due_date: '' }, owners, '2027-01-01'), 'Owner requires date');
check(observationIssue({ ...note, assigned_to: '' }, owners, '2027-01-01'), 'Date requires owner');
check(observationIssue(note, [], '2027-01-01'), 'Do not assign an unavailable team member');
check(observationIssue({ ...note, observation: 'a'.repeat(2001) }, owners, '2027-01-01'), 'Check each note length without truncation');
const savedNote = { category: 'sound' as const, assigned_to: '7', due_date: '2027-01-03' };
const areaOnly = followUpChanges(savedNote, { ...savedNote, category: 'lighting' });
check(areaOnly.category === 'lighting' && !('assigned_to' in areaOnly) && !('due_date' in areaOnly), 'Area changes must not send another owner reminder');
check(!Object.keys(followUpChanges(savedNote, savedNote)).length, 'Unchanged follow-up has no writes');
const cleared = followUpChanges(savedNote, { category: 'sound', assigned_to: '', due_date: '' });
check(cleared.assigned_to === null && cleared.due_date === null && !('category' in cleared), 'Clearing a follow-up preserves its area');
const rows = observationRows(shared, 'event', 'user', true);
check(rows.length === 3 && rows[2].assigned_to === '7', 'Save active note, skip empty trailing editor');
check(observationRows(shared, 'event', 'user', false).every(r => r.assigned_to === null && r.due_date === null), 'Members cannot send follow-up fields');
const records = rows.map(r => ({ ...r, org_id: 'org' })) as PostEventObservation[];
check(confirmedObservations(rows, [...records].reverse(), 'org'), 'Reconcile lost responses by ID independent of row order');
check(!confirmedObservations(rows, records.slice(1), 'org'), 'Do not discard unconfirmed notes');
check(!confirmedObservations(rows, records, 'another'), 'Do not reconcile another organization');
for (const mismatch of [{ event_id: 'other' }, { author_id: 'other' }, { observation: 'different' }, { assigned_to: null }, { due_date: null }]) {
  check(!confirmedObservations(rows, [{ ...records[0], ...mismatch }, ...records.slice(1)], 'org'), 'Conflicting data keeps the draft');
}
