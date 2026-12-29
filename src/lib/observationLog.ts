import { addDays, format, nextSunday, parseISO } from 'date-fns';
import type { EventAssignment, PostEventObservation, PostEventObservationCategory } from '../types';

export const POST_EVENT_CATEGORIES = [
  { value: 'sound', label: 'Sound' },
  { value: 'instruments', label: 'Instruments' },
  { value: 'lighting', label: 'Lighting' },
  { value: 'service_flow', label: 'Service flow' },
  { value: 'team', label: 'Team' },
  { value: 'other', label: 'Other' },
] as const;

export type FollowUp = { assigned_to: string; due_date: string };
export type FollowUpForm = FollowUp & { category: PostEventObservationCategory };
export type ObservationDraft = FollowUpForm & { id: string; observation: string };
export type OwnerOption = { id: string; name: string; roles: string[] };
export type ObservationInsert = Pick<PostEventObservation, 'id' | 'event_id' | 'author_id' | 'category' | 'observation' | 'assigned_to' | 'due_date'>;

export function newObservation(category: PostEventObservationCategory = 'sound'): ObservationDraft {
  return { id: crypto.randomUUID(), category, observation: '', assigned_to: '', due_date: '' };
}

export function isObservationDraftList(value: unknown): value is ObservationDraft[] {
  return Array.isArray(value) && value.every(item => item && typeof item === 'object'
    && typeof item.id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(item.id)
    && typeof item.observation === 'string' && typeof item.assigned_to === 'string'
    && typeof item.due_date === 'string' && (!item.due_date || /^\d{4}-\d{2}-\d{2}$/.test(item.due_date))
    && POST_EVENT_CATEGORIES.some(area => area.value === item.category))
    && new Set(value.map(item => item.id)).size === value.length;
}

export function observationLines(text: string) {
  return text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
}

// Splitting is explicit. Keep the original assignment on the first note only.
export function splitObservation(draft: ObservationDraft) {
  const lines = observationLines(draft.observation);
  if (lines.length < 2) return [draft];
  return lines.map((line, index) => {
    const note = index ? newObservation(draft.category) : draft;
    const text = line.replace(/^(?:[-*•]|\d+[.)])\s+(?=\S)/, '');
    const prefix = text.match(/^([^:]+):\s*(.+)$/);
    const area = prefix && POST_EVENT_CATEGORIES.find(a => a.label.toLowerCase() === prefix[1].trim().toLowerCase());
    return area && prefix ? { ...note, category: area.value, observation: prefix[2] } : { ...note, observation: text };
  });
}

export function assignRemaining(drafts: ObservationDraft[], source: FollowUp) {
  return drafts.map(item => item.observation.trim() && !item.assigned_to
    ? { ...item, assigned_to: source.assigned_to, due_date: source.due_date } : item);
}

// Correcting a category by itself must not change the owner or trigger reminders.
export function followUpChanges(note: Pick<PostEventObservation, 'category' | 'assigned_to' | 'due_date'>, form: FollowUpForm) {
  const assigned_to = form.assigned_to || null;
  const due_date = form.due_date || null;
  const ownerChanged = assigned_to !== note.assigned_to || due_date !== note.due_date;
  return {
    ...(form.category !== note.category ? { category: form.category } : {}),
    ...(ownerChanged ? { assigned_to, due_date } : {}),
  };
}

export function dueOptions(today: string) {
  const date = parseISO(today);
  return [
    { label: 'Today', value: today },
    { label: 'Tomorrow', value: format(addDays(date, 1), 'yyyy-MM-dd') },
    { label: 'Next Sunday', value: format(nextSunday(date), 'yyyy-MM-dd') },
  ];
}

export function observationOwners(
  members: { id: string; first_name: string; last_name: string }[],
  assignments: EventAssignment[],
): OwnerOption[] {
  return members.map(member => {
    const roles = assignments.filter(a => a.user_id === member.id && a.status !== 'declined')
      .map(a => a.roles?.name).filter((role): role is string => !!role);
    return { id: member.id, name: [member.first_name, member.last_name].filter(Boolean).join(' '), roles: [...new Set(roles)] };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

const roleHints: Partial<Record<PostEventObservationCategory, RegExp>> = {
  sound: /\b(audio|sound|foh)\b/i,
  instruments: /\b(guitar|bass|drums?|keys|keyboard|piano|percussion)\b/i,
  lighting: /\b(lights?|lighting)\b/i,
  service_flow: /\b(song leader|worship leader|service leader|visuals|production director|host)\b/i,
  team: /\b(leader|vocals?|director)\b/i,
};

export function suggestedOwners(owners: OwnerOption[], category: PostEventObservationCategory) {
  const hint = roleHints[category];
  return hint ? owners.filter(owner => owner.roles.some(role => hint.test(role))) : [];
}

export function observationIssue(note: ObservationDraft, owners: OwnerOption[], today: string) {
  if (note.observation.trim().length > 2000) return 'Shorten this note to 2,000 characters or split it into separate notes.';
  if (note.assigned_to && !owners.some(o => o.id === note.assigned_to)) return 'Choose a current team member or remove the owner.';
  if (note.assigned_to && (!note.due_date || note.due_date < today || !Number.isFinite(parseISO(note.due_date).getTime()))) {
    return 'Choose a due date of today or later.';
  }
  if (!note.assigned_to && note.due_date) return 'Choose an owner or clear the due date.';
  return '';
}

export function observationRows(drafts: ObservationDraft[], eventId: string, authorId: string, canManage: boolean): ObservationInsert[] {
  return drafts.filter(note => note.observation.trim()).map(note => ({
    id: note.id, event_id: eventId, author_id: authorId, category: note.category,
    observation: note.observation.trim(),
    assigned_to: (canManage && note.assigned_to) || null,
    due_date: (canManage && note.due_date) || null,
  }));
}

// An interrupted response may follow a successful transaction. Match every saved
// value by its original ID, without reassigning anyone or firing another update.
export function confirmedObservations(rows: ObservationInsert[], saved: PostEventObservation[], orgId: string) {
  const byId = new Map(saved.map(note => [note.id, note]));
  return rows.every(row => {
    const record = byId.get(row.id);
    return record && record.org_id === orgId && record.event_id === row.event_id && record.author_id === row.author_id
      && record.observation === row.observation && record.category === row.category
      && record.assigned_to === row.assigned_to && record.due_date === row.due_date;
  });
}
