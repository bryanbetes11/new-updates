import { changeToken, songPlan } from './serviceMeeting';
import { isNonServingEventAssignmentRole } from './eventAssignmentRoles';
import type { EventAssignment, SetlistSong } from '../types';

export type Readiness = 'reviewed' | 'practiced' | 'needs_help';
export type Response = { user_id: string; readiness: Readiness; version: string };

// Keep only the parts of the meeting plan we display plus change indicators.
// Song row ids distinguish reprises. Rebuilt setlists can replace the ids.
export function meetingPlan(songs: SetlistSong[]) {
  return songs.map((song, index) => {
    const { title, key, order } = songPlan(song);
    return {
      id: song.id, songId: song.song_id, title, key, order, position: index + 1,
      chart: changeToken([song.songs?.chordpro_text, song.arrangement_chordpro_text, song.songs?.song_key]),
      notes: changeToken([song.notes?.trim() || '']), reference: changeToken([song.youtube_url?.trim() || '']),
    };
  });
}

export type MeetingPlan = ReturnType<typeof meetingPlan>;
export function isMeetingPlan(input: unknown): input is MeetingPlan {
  return Array.isArray(input) && input.length > 0 && input.every((row, i) => row && row.position === i + 1 &&
    ['id', 'songId', 'title', 'key', 'order', 'chart', 'notes', 'reference'].every(field => typeof row[field] === 'string'));
}

export function planVersion(plan: MeetingPlan) {
  return plan.map(p => changeToken([p.songId, p.key, p.order, p.position, p.chart, p.notes, p.reference])).join('.');
}

export function meetingChanges(before: MeetingPlan, after: MeetingPlan) {
  const remaining = new Set(before);
  const changes: { title: string; descriptions: string[] }[] = [];
  const exact = new Map(before.map(p => [p.id, p]));
  const existing = new Set(after.filter(p => exact.get(p.id)?.songId === p.songId).map(p => p.id));
  for (const song of after) {
    const previous = existing.has(song.id) ? exact.get(song.id) :
      [...remaining].find(p => p.songId === song.songId && !existing.has(p.id));
    const descriptions: string[] = [];
    if (!previous) descriptions.push('Added at #' + song.position + ' · ' + song.key + ' · ' + song.order);
    else {
      remaining.delete(previous);
      if (previous.position !== song.position) descriptions.push('Moved #' + previous.position + ' → #' + song.position);
      if (previous.key !== song.key) descriptions.push(previous.key + ' → ' + song.key);
      if (previous.order !== song.order) descriptions.push('Arrangement · ' + previous.order + ' → ' + song.order);
      if (previous.chart !== song.chart) descriptions.push('Chart updated');
      if (previous.notes !== song.notes) descriptions.push('Team notes updated');
      if (previous.reference !== song.reference) descriptions.push('Reference updated');
    }
    if (descriptions.length) changes.push({ title: song.title, descriptions });
  }
  for (const song of remaining) changes.push({ title: song.title, descriptions: ['Removed from #' + song.position] });
  return changes;
}

export function confirmedTeam(assignments: EventAssignment[], out: Set<string>) {
  const people = new Map<string, { id: string; name: string; roles: string[] }>();
  for (const a of assignments) {
    if (a.status !== 'confirmed' || out.has(a.user_id) || a.profiles?.ministry_status === 'inactive' ||
      !a.roles?.name || isNonServingEventAssignmentRole(a.roles.name)) continue;
    const person = people.get(a.user_id) || { id: a.user_id, name: [a.profiles?.first_name, a.profiles?.last_name].filter(Boolean).join(' ') || 'Member', roles: [] as string[] };
    if (!person.roles.includes(a.roles.name)) person.roles.push(a.roles.name);
    people.set(a.user_id, person);
  }
  return [...people.values()];
}

export function teamReadiness(team: ReturnType<typeof confirmedTeam>, responses: Response[], version: string) {
  return team.map(person => {
    const response = responses.find(r => r.user_id === person.id);
    const status = !response ? 'waiting' : response.version === version ? response.readiness : 'changed';
    return { ...person, status } as const;
  });
}
