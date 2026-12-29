import type { PostEventObservation } from '../types';

export type ServiceFollowUp = PostEventObservation & {
  events: { event_date: string; title: string; event_type: string };
};
export type FollowUpFilter = 'all' | 'open' | 'monitoring' | 'unassigned' | 'overdue' | 'mine';

// Count services, not reports. Repeated equipment terms help leaders compare similar reports.
const topics: [string, RegExp][] = [
  ['Microphones', /\b(?:mics?|microphones?|wireless mics?|lapels?)\b/i],
  ['Monitors', /\b(?:monitors?|iems?|in[- ]ears?|wedges?)\b/i],
  ['Feedback', /\b(?:feedback|howling)\b/i],
  ['Levels', /\b(?:volume|levels?|loud|soft|malakas|mahina)\b/i],
  ['Timing', /\b(?:tempo|timing|bpm|click track|delay)\b/i],
  ['Transitions', /\b(?:cues?|transitions?)\b/i],
  ['Slides', /\b(?:slides?|lyrics?|projection|projectors?)\b/i],
  ['Cables', /\b(?:cables?|wires?|wiring)\b/i],
];

export function recurringObservations(records: ServiceFollowUp[], orgId: string) {
  const groups = new Map<string, ServiceFollowUp[]>();
  for (const note of records) {
    if (note.org_id !== orgId || !note.events?.event_date || !note.event_id) continue;
    const group = groups.get(note.category) || [];
    group.push(note);
    groups.set(note.category, group);
  }
  const services = (notes: ServiceFollowUp[]) => new Set(notes.map(n => n.event_id)).size;
  return [...groups.entries()].map(([category, notes]) => ({
    category, services: services(notes), active: notes.filter(n => n.status !== 'resolved').length,
    notes: notes.sort((a, b) => b.events.event_date.localeCompare(a.events.event_date)),
    topics: topics.filter(([, pattern]) => services(notes.filter(n => pattern.test(n.observation))) >= 2).map(([name]) => name),
  })).filter(group => group.services >= 2).sort((a, b) => b.services - a.services || b.active - a.active);
}

export function followUpQueue(records: ServiceFollowUp[], orgId: string, userId: string, today: string, filter: FollowUpFilter) {
  const active = records.filter(note => note.org_id === orgId && note.status !== 'resolved' && note.events?.event_date);
  const overdue = (note: ServiceFollowUp) => !!note.due_date && note.due_date < today;
  const counts = {
    all: active.length,
    open: active.filter(n => n.status === 'open').length,
    monitoring: active.filter(n => n.status === 'monitoring').length,
    unassigned: active.filter(n => !n.assigned_to).length,
    overdue: active.filter(overdue).length,
    mine: active.filter(n => n.assigned_to === userId).length,
  };
  const rank = (n: ServiceFollowUp) => overdue(n) ? 0 : n.due_date === today ? 1 : n.status === 'open' ? 2 : 3;
  active.sort((a, b) => rank(a) - rank(b)
    || (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31')
    || b.events.event_date.localeCompare(a.events.event_date)
    || b.created_at.localeCompare(a.created_at));
  const visible = active.filter(note => {
    if (filter === 'all') return true;
    if (filter === 'mine') return note.assigned_to === userId;
    if (filter === 'overdue') return overdue(note);
    if (filter === 'unassigned') return !note.assigned_to;
    return note.status === filter;
  });
  return { counts, visible, unassigned: visible.filter(note => !note.assigned_to) };
}
