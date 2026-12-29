import { useEffect, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ListChecks, RefreshCw, History, MessageCircle, UserPlus, Pencil, User, CalendarDays, CheckCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { observationOwners, POST_EVENT_CATEGORIES, type OwnerOption } from '../lib/observationLog';
import { followUpQueue, recurringObservations, type FollowUpFilter, type ServiceFollowUp } from '../lib/serviceFollowUps';
import type { EventAssignment } from '../types';
import { FollowUpDialog } from './FollowUpDialog';
import { ToolButton, AreaIcon } from './PlanningUI';
import { Modal } from './Modal';

const filters: [FollowUpFilter, string][] = [
  ['all', 'All'], ['unassigned', 'Needs owner'], ['overdue', 'Overdue'], ['open', 'Needs action'], ['monitoring', 'Monitoring'], ['mine', 'Mine'],
];
const serviceName = (note: ServiceFollowUp) => [
  note.events.event_type || note.events.title, format(parseISO(note.events.event_date), 'MMM d, yyyy'),
].join(' · ');

async function loadQueue(orgId: string, includeHistory: boolean) {
  const notes: ServiceFollowUp[] = [];
  for (let offset = 0; ; offset += 500) {
    const query = supabase.from('post_event_observations')
      .select('*,events!inner(event_date,title,event_type),assignee:profiles!post_event_observations_assigned_to_fkey(first_name,last_name)')
      .eq('org_id', orgId);
    if (!includeHistory) query.in('status', ['open', 'monitoring']);
    const { data, error } = await query.order('id').range(offset, offset + 499);
    if (error || !data) throw error || new Error('Follow-ups unavailable');
    notes.push(...data as unknown as ServiceFollowUp[]);
    if (data.length < 500) return notes;
  }
}

async function loadOwners(orgId: string, eventIds: string[]) {
  const [members, settings] = await Promise.all([
    supabase.from('profiles').select('id,first_name,last_name').eq('org_id', orgId).eq('ministry_status', 'active'),
    supabase.from('organization_member_settings').select('user_id,include_in_assignments').eq('org_id', orgId),
  ]);
  if (members.error || settings.error || !members.data || !settings.data) throw new Error('Roster unavailable');
  const excluded = new Set(settings.data.filter(s => s.include_in_assignments === false).map(s => s.user_id));
  const eligible = members.data.filter(m => !excluded.has(m.id));
  const owners = new Map<string, OwnerOption[]>();
  for (let start = 0; start < eventIds.length; start += 25) {
    const ids = eventIds.slice(start, start + 25);
    const { data, error } = await supabase.from('event_assignments').select('event_id,user_id,status,roles(name)')
      .eq('org_id', orgId).in('event_id', ids);
    if (error || !data) throw new Error('Assignments unavailable');
    const assignments = data as unknown as EventAssignment[];
    for (const id of ids) owners.set(id, observationOwners(eligible, assignments.filter(row => row.event_id === id)));
  }
  return owners;
}

interface Props {
  orgId: string;
  userId: string;
  today: string;
  open: boolean;
  changeOpen: (open: boolean) => void;
  onView: (path: string) => void;
}

export function ServiceFollowUps({ orgId, userId, today, open, changeOpen, onView }: Props) {
  const [records, setRecords] = useState<ServiceFollowUp[] | null>(null);
  const [owners, setOwners] = useState<Map<string, OwnerOption[]> | null>(null);
  const [filter, setFilter] = useState<FollowUpFilter>('all');
  const [pattern, setPattern] = useState<string | null>(null);
  const navigation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    navigation.current?.closest('[data-modal-body]')?.scrollTo({ top: 0, behavior: 'instant' });
  }, [pattern, filter]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion(n => n + 1);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setFilter('all');
      setPattern(null);
      window.addEventListener('focus', refresh);
      return () => window.removeEventListener('focus', refresh);
    }
  }, [open]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    setOwners(null);
    loadQueue(orgId, open).then(async data => {
      if (!current) return;
      setRecords(data);
      if (open && data.length) {
        const eventIds = [...new Set(data.filter(row => row.status !== 'resolved').map(row => row.event_id))];
        try {
          const byEvent = await loadOwners(orgId, eventIds);
          if (current) setOwners(byEvent);
        } catch {
          if (current) setError('Could not load owners. Refresh to assign a follow-up.');
        }
      }
    }).catch(() => {
      if (current) { setRecords(null); setError('Could not load service follow-ups.'); }
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [orgId, open, version]);

  const queue = followUpQueue(records || [], orgId, userId, today, filter);
  const { counts } = queue;
  const groups = open ? recurringObservations(records || [], orgId) : [];
  const group = groups.find(g => g.category === pattern) || groups[0];
  const visible = pattern ? group?.notes || [] : queue.visible;
  const unassigned = visible.filter(item => !item.assigned_to && item.status !== 'resolved');
  const editing = visible.find(item => item.id === editingId);
  const hint = error ? 'Try again' : loading && !records ? 'Loading…' : counts.unassigned ?
    counts.unassigned + (counts.unassigned === 1 ? ' needs an owner' : ' need an owner') : counts.all ? counts.all + ' active' : 'Review past notes';

  return (
    <>
      <ToolButton kind="followUps" label="Follow-ups" hint={hint} onClick={() => changeOpen(true)} count={counts.overdue || undefined} />
      {editing && owners ? (
        <FollowUpDialog key={editing.id} note={editing} service={serviceName(editing)} owners={owners.get(editing.event_id) || []}
          today={today} unassigned={unassigned.length} onClose={() => setEditingId(null)}
          onSaved={(updated, next) => {
            setRecords(items => items?.map(item => item.id === updated.id ? { ...item, ...updated } : item) || []);
            setEditingId(next ? unassigned.find(item => item.id !== updated.id)?.id || null : null);
          }} />
      ) : (
        <Modal open={open} title="Service follow-ups" onClose={() => changeOpen(false)} size="lg" mobileView="page"
          dialogClassName="sp-scope sp-dialog" bodyClassName="sp-body" headerIcon={<ListChecks className="size-4" />}>
          <div ref={navigation} role="group" aria-label="Observation views" className="sp-tabs">
            <button type="button" aria-pressed={!pattern} onClick={() => setPattern(null)}>
              <ListChecks />Follow-ups <span className="sp-count">{counts.all}</span>
            </button>
            <button type="button" aria-pressed={!!pattern} onClick={() => setPattern(group?.category || 'all')}>
              <History />Recurring <span className="sp-count">{groups.length}</span>
            </button>
            <button type="button" className="sp-refresh" onClick={refresh} disabled={loading} aria-label="Refresh follow-ups" title="Refresh follow-ups">
              <RefreshCw className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
          {pattern ? <>
            <div className="sp-intro">
              <h3 className="sp-heading">Recurring areas</h3>
              <p className="sp-muted">Compare notes from two or more services, including resolved reports.</p>
            </div>
            <div className="sp-areas">
              {groups.map(g => <button key={g.category} type="button" aria-pressed={g === group} onClick={() => setPattern(g.category)}>
                <AreaIcon name={g.category} />
                <span className="sp-row-copy">
                  <strong>{POST_EVENT_CATEGORIES.find(area => area.value === g.category)?.label}</strong>
                  <small>{g.services} services</small>
                </span>
              </button>)}
            </div>
            {group && <div className="sp-line sp-area-summary">
              <strong>{group.active} active {group.active === 1 ? 'note' : 'notes'}</strong>
              {!!group.topics.length && <small>Repeated mentions · {group.topics.join(', ')}</small>}
            </div>}
          </> : <div className="sp-line sp-filter">
            <div><h3 className="sp-heading">{counts.unassigned ? counts.unassigned + (counts.unassigned === 1 ? ' needs an owner' : ' need an owner') : 'Service observations'}</h3>
              <small>{counts.open} {counts.open === 1 ? 'needs' : 'need'} action · {counts.monitoring} monitoring{counts.overdue > 0 && ' · ' + counts.overdue + ' overdue'}</small>
            </div>
            <select className="sp-input" aria-label="Filter follow-ups" value={filter} onChange={e => setFilter(e.target.value as FollowUpFilter)}>
              {filters.filter(([id]) => id === 'all' || counts[id] || filter === id).map(([id, label]) =>
                <option key={id} value={id}>{id === 'all' ? 'All active' : label} ({counts[id]})</option>)}
            </select>
          </div>}
          {error && <p className="sp-hint is-warm" role="alert">{error}</p>}
          {loading && !records && <p role="status" className="sp-empty">Loading follow-ups…</p>}
          {!loading && !error && !visible.length && <p role="status" className="sp-empty">{pattern ? 'No repeated areas yet.' : counts.all ? 'No follow-ups match this filter.' : 'No outstanding observations.'}</p>}
          <div className={pattern ? 'sp-notes sp-timeline' : 'sp-notes'}>
            {visible.map(note => {
              const owner = note.assignee ? [note.assignee.first_name, note.assignee.last_name].filter(Boolean).join(' ') : '';
              const resolved = note.status === 'resolved';
              const overdue = !resolved && note.due_date && note.due_date < today;
              const area = POST_EVENT_CATEGORIES.find(a => a.value === note.category)?.label;
              return (
                <article key={note.id} className="sp-note">
                  <div className="sp-note-header">
                    {!pattern && <AreaIcon name={note.category} />}
                    <div className="sp-row-copy">
                      <strong>{pattern ? format(parseISO(note.events.event_date), 'MMM d, yyyy') : area}</strong>
                      <small>{pattern ? note.events.event_type || note.events.title : serviceName(note)}</small>
                    </div>
                    <span className={'sp-flag ' + (note.status === 'open' ? 'is-warm' : resolved ? 'is-good' : 'is-blue')}>
                      {resolved && <CheckCircle />}{resolved ? 'Resolved' : note.status === 'open' ? 'Needs action' : 'Monitoring'}
                    </span>
                  </div>
                  <p className="sp-report">{note.observation}</p>
                  <div className="sp-line">
                    <div className="sp-note-owner">
                      <span><User />{note.assigned_to ? owner || 'Assigned member' : 'Unassigned'}</span>
                      {!resolved && note.due_date && <span className={overdue ? 'sp-person-state' : ''}>
                        <CalendarDays />{overdue ? 'Overdue' : 'Due'} {format(parseISO(note.due_date), 'MMM d, yyyy')}
                      </span>}
                    </div>
                    <div className="sp-group">
                      <button type="button" className="sp-link" onClick={() => onView('/events/' + note.event_id + '#observation-' + note.id)}><MessageCircle />Discussion</button>
                      {!resolved && <button type="button" className={'sp-btn ' + (note.assigned_to ? '' : 'sp-primary')} disabled={!owners?.has(note.event_id) || loading}
                        onClick={() => setEditingId(note.id)}>{note.assigned_to ? <Pencil /> : <UserPlus />}{note.assigned_to ? 'Edit' : 'Assign'}</button>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </Modal>
      )}
    </>
  );
}
