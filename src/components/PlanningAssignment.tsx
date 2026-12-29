import { useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { AlertCircle, CalendarDays, Check, ChevronDown, Info, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { supabase } from '../lib/supabase';
import { withSaveTimeout } from '../lib/saveTimeout';
import { deviceCacheScope, invalidateDeviceSnapshots } from '../lib/deviceCache';
import { dispatchBadgeCountsRefresh } from '../lib/realtimeSignals';
import { formatTime12Hour } from '../lib/timeFormat';
import { nextMeetingEvents } from '../lib/serviceMeeting';
import { assignmentCapacity, assignmentMonths, assignmentOption, assignmentRequest, planningCandidates, type AssignmentRoster } from '../lib/planningAssignments';
import type { PlanningEvent } from '../lib/teamPlanning';
import type { Role } from '../types';
import { Modal } from './Modal';
import { AreaIcon, Initials } from './PlanningUI';

export interface AssignmentSelection {
  event: PlanningEvent;
  role: Role;
  memberId?: string;
  repeatOnly?: boolean;
}

interface Props {
  orgId: string;
  today: string;
  roster: AssignmentRoster;
  selection: AssignmentSelection;
  onBack: () => void;
  onReload: () => void;
  onAssigned: () => void;
}

const dateLabel = (event: PlanningEvent) => format(parseISO(event.event_date), 'EEE, MMM d, yyyy');
const toggleItem = (selected: string[], id: string) => selected.includes(id)
  ? selected.filter(key => key !== id) : [...selected, id];

export function PlanningAssignment({ orgId, today, roster, selection, onBack, onReload, onAssigned }: Props) {
  const { user, profile, roles, isLeader, offlineMode } = useAuth();
  const { toast } = useToast();
  const { event, role, memberId, repeatOnly } = selection;
  const candidates = planningCandidates(roster, event, roles, role);
  const available = candidates.filter(person => !person.conflict);
  const { remaining } = assignmentCapacity(roster, event, roles, role, today);
  const multiple = role.name === 'Backup Vocals' && remaining > 1;
  const [selected, setSelected] = useState<string[]>(() => memberId ? [memberId] :
    available.length === 1 ? [available[0].id] : []);
  const [repeating, setRepeating] = useState(!!repeatOnly);
  const [dates, setDates] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const now = new Date();
  const current = assignmentOption(roster, event, roles, role, selected, today, now);
  const others = roster.events.filter(e => e.event_type === event.event_type && e.event_date > event.event_date);
  const future = new Set(nextMeetingEvents(others, now).map(e => e.id));
  const options = repeating ? others.filter(e => future.has(e.id)).map(e =>
    assignmentOption(roster, e, roles, role, selected, today, now)) : [];
  const chosen = [...(repeatOnly ? [] : [current]), ...options.filter(o => dates.includes(o.event.id))];
  const request = assignmentRequest(role.id, selected, chosen);
  const count = selected.length * chosen.length;
  const picked = candidates.filter(p => selected.includes(p.id));
  const memberLabel = picked.length === 1 ? picked[0].name : picked.length + ' members';
  const rehearsals = chosen.flatMap(o => o.rehearsals);
  const label = chosen.length === 1 ? '1 service' : chosen.length + ' services';
  const select = (id: string) => {
    setSelected(multiple ? toggleItem(selected, id) : [id]);
    setDates([]);
  };

  async function assign() {
    if (pending.current || !request || !user?.id || profile?.id !== user.id || profile.org_id !== orgId || offlineMode || !isLeader) return;
    pending.current = true;
    setSaving(true);
    try {
      const result = await withSaveTimeout(supabase.rpc('assign_planning_team', request));
      if (result.error || result.data !== count) {
        setError(result.error?.code === 'P0001' ? result.error.message : 'Could not verify these assignments. Refresh coverage before trying again.');
        return;
      }
      const ids = [...chosen.map(o => o.event.id), ...rehearsals.map(e => e.id)];
      void invalidateDeviceSnapshots(deviceCacheScope(user.id, orgId),
        ['events:list', 'dashboard:home', ...ids.map(id => 'events:detail:' + id)]);
      dispatchBadgeCountsRefresh();
      toast('success', count === 1 ? 'Member assigned. Awaiting confirmation.' :
        count + ' assignments added across ' + label + '.');
      onAssigned();
    } catch {
      setError('Could not confirm the save. Check coverage before retrying.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const back = () => { if (!pending.current) onBack(); };
  return <Modal open title={repeatOnly ? 'Repeat assignment' : 'Assign ' + role.name} size="lg" mobileView="page"
    dialogClassName="sp-scope sp-dialog sp-assign" bodyClassName="sp-body"
    onBack={back} backLabel="Back to planning" onClose={back} closeOnBackdrop={!saving} closeOnEscape={!saving}
    footer={<>
      {error ? <p role="alert" className="sp-assignment-error">{error}</p> : <div className="sp-assignment-summary" aria-live="polite">
        <strong>{!selected.length ? 'Select a member' : chosen.length ? memberLabel + ' · ' + label : 'Choose a service date'}</strong>
        <small>{__APP_BUILD_ID__ === 'local-team-review' ? 'Local copy only. No invitations will be sent.' : 'Members will receive assignments to confirm.'}</small>
      </div>}
      <div className="sp-line">
        <button type="button" className="sp-btn" onClick={back} disabled={saving}>Cancel</button>
        {error ? <button type="button" className="sp-btn sp-primary" onClick={onReload}>Refresh coverage</button> :
          <button type="button" className="sp-btn sp-primary" disabled={saving || !request || !isLeader || offlineMode}
            onClick={assign}><UserPlus />{saving ? 'Assigning…' : count > 1 ? 'Assign all (' + count + ')' : 'Assign member'}</button>}
      </div>
    </>}>
    <div className="sp-assignment-service">
      <AreaIcon name={role.name} />
      <div className="sp-row-copy">
        <strong>{role.name} · {event.event_type}</strong>
        <small>{repeatOnly && 'From '}{dateLabel(event)} · {formatTime12Hour(event.start_time)} · {event.title}</small>
      </div>
    </div>
    <fieldset disabled={saving || !!error} className="min-w-0">
      {repeatOnly ? <p className="sp-hint"><Info />{picked[0]?.name} is already on this service. Select more dates below.</p> :
        <>
          <div className="sp-line">
            <h3 className="sp-heading">{multiple ? 'Choose up to ' + remaining + ' vocalists' : 'Choose a member'}</h3>
            <span className="sp-flag is-good">{available.length} available</span>
          </div>
          <p className="sp-muted sp-assign-info">The last four Sundays are shown for reference. Regulars can serve consecutive weeks.</p>
          {!available.length && <p className="sp-empty">No available members with this role for the selected service.</p>}
          <div role="group" aria-label="Eligible team members" className="sp-choose-list">
            {available.map(person => {
              const checked = selected.includes(person.id);
              return <button type="button" key={person.id} aria-pressed={checked} onClick={() => select(person.id)}
                disabled={!checked && multiple && selected.length >= remaining} className="sp-choice">
                <Initials name={person.name} />
                <span className="sp-row-copy">
                  <strong>{person.name}</strong>
                  <small>{person.recent.length} of 4 Sundays{person.streak > 1 && ' · ' + person.streak + ' in a row'}</small>
                  {available.length === 1 && <small className="sp-only">{candidates.length === 1 ? 'Only member with this role' : 'Only available member'}</small>}
                </span>
                <span className={'sp-choice-mark' + (multiple ? '' : ' single')}>{checked && <Check />}</span>
              </button>;
            })}
          </div>
          {available.length < candidates.length && <details className="sp-unavailable">
            <summary>{candidates.length - available.length} scheduled or unavailable</summary>
            {candidates.filter(p => p.conflict).map(p => <div key={p.id} className="sp-line"><span>{p.name}</span>
              <span className="sp-flag is-warm">{p.conflict}</span></div>)}
          </details>}
          {current.reason && !!selected.length && <p role="alert" className="sp-hint is-warm"><AlertCircle />{current.reason}</p>}
        </>}
      {!!future.size && !repeatOnly && <button className="sp-repeat-toggle" type="button" aria-expanded={repeating}
        onClick={() => { setRepeating(!repeating); setDates([]); }}>
        <CalendarDays /><span className="sp-row-copy"><strong>Repeat on other dates</strong>
          <small>{repeating ? 'Select more ' + event.event_type + ' dates' : 'This service only'}</small></span>
        <ChevronDown className={repeating ? 'rotate-180' : ''} />
      </button>}
      {repeating && !selected.length && <p className="sp-hint">Choose a member first to check availability.</p>}
      {repeating && !!selected.length && <>
        {repeatOnly && <h3 className="sp-heading">Additional dates</h3>}
        {!options.length && <p className="sp-empty">No later services of this type are scheduled.</p>}
        <div role="group" aria-label="Additional services" className="sp-dates">
          {assignmentMonths(options).map(({ rows, bulkIds }) => {
            const month = format(parseISO(rows[0].event.event_date), 'MMMM yyyy');
            const allSelected = bulkIds.every(id => dates.includes(id));
            const toggleMonth = () => setDates(previous => allSelected
              ? previous.filter(id => !bulkIds.includes(id))
              : [...new Set([...previous, ...bulkIds])]);
            return <section key={month} aria-label={month}>
              <div className="sp-line sp-month">
                <h4>{month}</h4>
                {bulkIds.length > 1 && <button className="sp-link" type="button" onClick={toggleMonth}
                  aria-label={(allSelected ? 'Clear selections in ' : 'Select available dates in ') + month}>
                  {allSelected ? 'Clear selection' : 'Select available (' + bulkIds.length + ')'}
                </button>}
              </div>
              <div className="sp-choose-list">
                {rows.map(option => {
                  const row = option.event;
                  const checked = dates.includes(row.id);
                  const conflict = option.reason || (chosen.some(o => o.event.id !== row.id && o.event.event_date === row.event_date) ? 'Date selected' : '');
                  return <button type="button" key={row.id} aria-pressed={checked} className="sp-choice" disabled={!!conflict}
                    onClick={() => setDates(toggleItem(dates, row.id))}>
                    <span className="sp-choice-mark">{checked && <Check />}</span>
                    <span className="sp-row-copy"><strong>{dateLabel(row)}</strong>
                      <small>{formatTime12Hour(row.start_time)} · {row.title}</small></span>
                    {conflict && <span className="sp-flag is-warm">{conflict}</span>}
                  </button>;
                })}
              </div>
            </section>;
          })}
        </div>
      </>}
      {!!rehearsals.length && <p className="sp-hint"><CalendarDays />Also includes linked rehearsals on {rehearsals.map(e => dateLabel(e)).join(', ')}.</p>}
    </fieldset>
  </Modal>;
}
