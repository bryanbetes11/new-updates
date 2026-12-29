import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { format, parseISO, subDays } from 'date-fns';
import { Check, RefreshCw, Users, CalendarDays, Music, Plus, Minus, Pencil, UserPlus, CalendarCheck, ArrowRight, Info, Lock } from 'lucide-react';
import { SundayRegularEditor, SundayRegulars } from './SundayRegulars';
import { upcomingSunday, quarterStart, regularForDate, instrumentRoles, quarterLabel } from '../lib/sundayRegulars';
import type { Role } from '../types';
import { PlanningAssignment, type AssignmentSelection } from './PlanningAssignment';
import { assignmentCapacity, planningCandidates } from '../lib/planningAssignments';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { getOutMemberIdsForDate } from '../lib/memberAvailability';
import { nextMeetingEvents } from '../lib/serviceMeeting';
import { roleCoverage, servingRoles, suggestTargets, teamRotation, type Targets } from '../lib/teamPlanning';
import { loadPlanning } from '../lib/planningData';
import { supabase } from '../lib/supabase';
import { ServicePicker, ToolButton, AreaIcon, Initials } from './PlanningUI';
import { Modal } from './Modal';
import { SongIntroductions } from './SongIntroductions';

const tabs = [['coverage', 'Coverage'], ['regulars', 'Regulars'], ['rotation', 'Rotation'], ['songs', 'New songs']] as const;
const symbols = { coverage: Users, regulars: CalendarCheck, rotation: CalendarDays, songs: Music };
const roleGroup = (name: string) => {
  if (['Song Leader','Backup Vocals'].includes(name)) return 'Vocals';
  if (['Visuals','Lights','Audio'].includes(name)) return 'Production';
  if (instrumentRoles.includes(name)) return 'Instruments';
  return 'Other roles';
};
const dateLabel = (day: string) => format(parseISO(day), 'MMM d');
type Roster = Awaited<ReturnType<typeof loadPlanning>>;

export function TeamPlanning({ orgId, today, selectedId, selectService, onAssigned }: {
  orgId: string; today: string; selectedId?: string; selectService: (id: string) => void; onAssigned: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { roles } = useAuth();
  const { toast } = useToast();
  const params = new URLSearchParams(location.search);
  const view = params.get('planning');
  const requestedQuarter = params.get('quarter') || '';
  const quarter = view === 'regulars' && /^\d{4}-(01|04|07|10)-01$/.test(requestedQuarter)
    && requestedQuarter >= quarterStart(today) ? requestedQuarter : null;
  const open = tabs.some(([key]) => key === view);
  const needsRoster = open && view !== 'songs';
  const navigation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    navigation.current?.closest('[data-modal-body]')?.scrollTo({ top: 0, behavior: 'instant' });
  }, [view, quarter]);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [editRegular, setEditRegular] = useState<{ role: Role; quarter: string | null } | null>(null);
  const [selection, setSelection] = useState<AssignmentSelection | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState(false);
  const [draft, setDraft] = useState<Targets | null>(null);
  const [saving, setSaving] = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);

  function move(tab?: string, eventId?: string, roleId?: string, period?: string | null) {
    if (saving) return;
    if (eventId) selectService(eventId);
    setDraft(null);
    setEditRegular(null);
    setShowConflicts(false);
    for (const [key, value] of Object.entries({ planning: tab, service: eventId, planRole: roleId, quarter: period })) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    navigate({ pathname: location.pathname, search: params.toString() },
      { replace: true, preventScrollReset: true, state: location.state });
  }

  useEffect(() => {
    if (!needsRoster) { setEditRegular(null); setSelection(null); setRoster(null); return; }
    let current = true;
    setError(false);
    setRoster(null);
    loadPlanning(orgId, today).then(data => { if (current) setRoster(data); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [needsRoster, today, orgId, version]);

  const team = servingRoles(roles);
  const upcoming = nextMeetingEvents(roster?.events || [], new Date());
  const event = upcoming.find(e => e.id === (params.get('service') || selectedId)) || upcoming.find(e => e.event_type === 'Sunday Service') || upcoming[0];
  const selectedRole = team.find(r => r.id === params.get('planRole'));
  const out = getOutMemberIdsForDate(roster?.leave || [], event?.event_date);
  const fullEvent = roster?.events.find(e => e.id === event?.id);
  const suggestion = roster && fullEvent ? suggestTargets(roster.events, fullEvent, team, today) : null;
  const saved = event && roster?.targets.get(event.id);
  const targets = draft || saved || suggestion?.targets || {};
  const coverage = fullEvent && roster ? team.map(role => roleCoverage(fullEvent, role, targets[role.id] || 0, roster.members, out)) : [];
  const gaps = coverage.reduce((total, row) => total + row.missing, 0);
  const pending = coverage.reduce((total, row) => total + row.pending, 0);
  const confirmed = coverage.reduce((total, row) => total + row.confirmed, 0);
  const rotation = view === 'rotation' && roster && fullEvent ? selectedRole ?
    planningCandidates(roster, fullEvent, roles, selectedRole) :
    teamRotation(roster.events, fullEvent, roles, roster.members, roster.skills, roster.excluded, out, '') : [];
  const eligible = rotation.filter(m => !m.conflict);
  const needsReplacement = selectedRole && roster && fullEvent &&
    !assignmentCapacity(roster, fullEvent, roles, selectedRole, today).remaining;
  const canRepeat = fullEvent && upcoming.some(e => e.event_type === fullEvent.event_type && e.event_date > fullEvent.event_date);

  function openTeam() {
    if (!event) return;
    navigate('/events/' + event.id + '?tab=team', { state: { returnTo: location.pathname + location.search } });
  }

  function reload() {
    setSelection(null);
    setEditRegular(null);
    setVersion(v => v + 1);
  }

  async function save() {
    if (!event || !roster || !draft || saving) return;
    setSaving(true);
    try {
      const result = await supabase.from('event_role_targets').upsert({
        event_id: event.id, org_id: orgId, targets: draft, updated_at: new Date().toISOString(),
      }, { onConflict: 'event_id' });
      if (result.error) throw result.error;
      setRoster({ ...roster, targets: new Map(roster.targets).set(event.id, draft) });
      setDraft(null);
      toast('success', 'Saved coverage for this service.');
    } catch { toast('error', 'Could not save these targets. Try again.'); }
    finally { setSaving(false); }
  }

  const spots = coverage.reduce((n, r) => n + r.target, 0);
  const confirmedSpots = coverage.reduce((n, r) => n + Math.min(r.target, r.confirmed), 0);
  const weeks = event && view === 'rotation' ? Array.from({ length: 4 }, (_, i) => {
    const date = parseISO(event.event_date);
    return format(subDays(date, (date.getDay() || 7) + (3 - i) * 7), 'yyyy-MM-dd');
  }) : [];

  function roleList(group: string) {
    const items = coverage.filter(r => roleGroup(r.role.name) === group);
    if (!items.length || !fullEvent || !roster) return null;
    const service = fullEvent;
    return <section className="sp-role-list">
      <h4>{group}</h4>
      <ul>
        {items.map(row => {
          const hasRoom = !!assignmentCapacity(roster, service, roles, row.role, today).remaining;
          const candidates = planningCandidates(roster, service, roles, row.role);
          const eligibleMembers = candidates.filter(m => !m.conflict);
          const regular = upcomingSunday(service, new Date()) ? regularForDate(roster, row.role.id, service.event_date) : undefined;
          const regularMember = regular && candidates.find(m => m.id === regular.user_id);
          const skippedRegular = regular && regular.excluded_event_ids?.includes(service.id);
          const scheduledRegular = regularMember && !skippedRegular && row.people.some(p => p.id === regularMember.id && ['Confirmed', 'Pending'].includes(p.state));
          const regularLabel = regular && regular.quarter_start ? quarterLabel(regular.quarter_start) + ' regular' : 'Sunday regular';
          const regularStatus = skippedRegular ? 'Skipped' :
            regularMember?.conflict === 'Out' ? 'On leave' :
            regularMember?.conflict === 'Scheduled' ? 'Booked elsewhere' : regularMember?.conflict || 'Regular';
          const occupied = row.people.length > 0 && !row.pending && !row.confirmed;
          return <li key={row.role.id} className="sp-row">
          <AreaIcon name={row.role.name} />
          <div className="sp-row-copy">
            <strong>{row.role.name}</strong>
            {row.people.map(person => <div key={person.id} className="sp-person">
              <small>{person.name}{person.state !== 'Confirmed' && <span className="sp-person-state"> ({person.state})</span>}</small>
              {!draft && canRepeat && candidates.some(m => m.id === person.id) && ['Confirmed', 'Pending'].includes(person.state) && <button type="button"
                className="sp-repeat-person" aria-label={'Repeat ' + row.role.name + ' for ' + person.name}
                onClick={() => setSelection({ event: service, role: row.role, memberId: person.id, repeatOnly: true })}>
                <CalendarDays />Repeat
              </button>}
            </div>)}
            {!draft && regular && <button type="button" className="sp-regular-tag" onClick={() => setEditRegular({ role: row.role, quarter: regular.quarter_start ?? null })}
              aria-label={'Manage Sunday regular for ' + row.role.name}>
              <CalendarCheck />{!regularMember ? 'Regular unavailable' :
                scheduledRegular && row.people.length === 1 ? regularLabel :
                regularMember.name + ' · ' + (scheduledRegular ? 'Regular' : regularStatus)}
            </button>}
            {!draft && hasRoom && eligibleMembers.length === 1 && <small className="sp-only">Only available · {eligibleMembers[0].name}</small>}
            {!draft && hasRoom && !row.target && <small>Optional</small>}
            {row.target > 1 && <small>{row.confirmed + row.pending} of {row.target} spots filled</small>}
          </div>
          {draft ? <div className="sp-stepper">
            <button type="button" aria-label={'Decrease ' + row.role.name} disabled={saving || !row.target}
              onClick={() => setDraft({ ...draft, [row.role.id]: row.target - 1 })}><Minus /></button>
            <strong aria-live="polite">{row.target}</strong>
            <button type="button" aria-label={'Increase ' + row.role.name}
              disabled={saving || row.target >= (row.role.name === 'Backup Vocals' ? 30 : 1)}
              onClick={() => setDraft({ ...draft, [row.role.id]: row.target + 1 })}><Plus /></button>
          </div> : hasRoom ?
            <button type="button" className="sp-btn sp-find" aria-label={'Assign ' + row.role.name}
              onClick={() => setSelection({ event: service, role: row.role })}><UserPlus />Assign</button>
            : occupied ? <button type="button" className="sp-link" onClick={openTeam}>View team</button>
            : row.pending ? <span className="sp-flag is-warm">{row.pending} pending</span>
              : row.confirmed ? <span className="sp-flag is-good"><Check />Confirmed</span> : <small>Optional</small>}
        </li>;
        })}
      </ul>
    </section>;
  }

  return <>
    <ToolButton kind="coverage" label="Coverage" hint="Assign roles" onClick={() => move('coverage', selectedId)} />
    <ToolButton kind="rotation" label="Rotation" hint="Compare Sundays" onClick={() => move('rotation', selectedId)} />
    <ToolButton kind="songs" label="New songs" hint="Track first uses" onClick={() => move('songs', selectedId)} />
    {open && editRegular && roster ? <SundayRegularEditor orgId={orgId} today={today} role={editRegular.role} quarter={editRegular.quarter} roster={roster}
      onCoverage={id => move('coverage', id)}
      onBack={() => setEditRegular(null)} onReload={reload} onSaved={() => { reload(); onAssigned(); }} /> :
      open && selection && roster ? <PlanningAssignment selection={selection} orgId={orgId} today={today} roster={roster}
      onBack={() => setSelection(null)} onReload={reload} onAssigned={() => { reload(); onAssigned(); }} /> :
      open && <Modal open onClose={() => move()} size="xl" mobileView="page" title="Team planning"
      dialogClassName="sp-scope sp-dialog" bodyClassName="sp-body" headerIcon={<Users className="size-4" />}
      footer={needsRoster && view !== 'regulars' && event && <div className="sp-line">
        {draft ? <>
          <button type="button" className="sp-link" disabled={saving} onClick={() => setDraft({ ...suggestion?.targets })}>Reset to suggestions</button>
          <div className="sp-group">
            <button type="button" disabled={saving} onClick={() => setDraft(null)} className="sp-btn">Cancel</button>
            <button type="button" disabled={saving} onClick={save} className="sp-btn sp-primary"><Check />{saving ? 'Saving…' : 'Save targets'}</button>
          </div>
        </> : <>
          <button type="button" className="sp-link" onClick={() => openTeam()}><Users />Open team</button>
          <button type="button" className="sp-btn sp-primary" onClick={() => navigate('/events/' + event.id + '?prep=1', { state: { returnTo: location.pathname + location.search } })}>Open meeting <ArrowRight /></button>
        </>}
      </div>}>
      <div ref={navigation} role="group" aria-label="Planning tools" className="sp-tabs sp-planning-tabs">
        {tabs.map(([tab, label]) => {
          const Icon = symbols[tab];
          return <button key={tab} type="button" aria-pressed={view === tab} disabled={!!draft}
            onClick={() => move(tab, event?.id || params.get('service') || selectedId, undefined, tab === 'regulars' ? quarter : null)}><Icon />{label}</button>;
        })}
        <button type="button" className="sp-refresh" aria-label="Refresh team planning" title="Refresh team planning"
          disabled={saving || !!draft} onClick={() => setVersion(v => v + 1)}><RefreshCw /></button>
      </div>
      {view === 'regulars' && roster && <SundayRegulars roster={roster} today={today} quarter={quarter}
        initialDate={event?.event_type === 'Sunday Service' ? event.event_date : upcoming.find(item => item.event_type === 'Sunday Service')?.event_date || today}
        onPeriod={period => move('regulars', event?.id, undefined, period)}
        onEdit={role => setEditRegular({ role, quarter })} />}
      {needsRoster && view !== 'regulars' && event && <div className="sp-line sp-selection">
        <ServicePicker events={upcoming} selected={event} disabled={!!draft}
          onChange={id => move(view || 'coverage', id, selectedRole?.id)} />
        {view === 'coverage' && !draft && <button type="button" className="sp-btn" onClick={() => setDraft({ ...targets })}><Pencil />Edit targets</button>}
        {view === 'rotation' && <select className="sp-input" aria-label="Serving role" value={selectedRole?.id || ''}
          onChange={e => move('rotation', event.id, e.target.value)}>
          <option value="">All serving roles</option>
          {team.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>}
      </div>}
      {view === 'songs' && <SongIntroductions key={version} orgId={orgId} today={today} />}
      {needsRoster && error && <p role="alert" className="sp-empty">Could not load the team. Refresh team planning to try again.</p>}
      {needsRoster && !roster && !error && <p role="status" className="sp-empty">Checking assignments and availability…</p>}
      {needsRoster && view !== 'regulars' && roster && !event && <p className="sp-empty">No upcoming events to plan.</p>}
      {view === 'coverage' && roster && event && suggestion && <>
        <div className="sp-progress" aria-live="polite">
          <div className="sp-line">
            <h3 className="sp-heading">{spots ? gaps ? gaps + (gaps === 1 ? ' spot open' : ' spots open') : pending ? 'Waiting on replies' : 'All spots covered' : 'Choose the roles you need'}</h3>
            <div className="sp-legend"><span>{confirmed} confirmed</span><span>{pending} pending</span></div>
          </div>
          {!!spots && <div className="sp-track" aria-hidden="true">{Array.from({ length: spots }, (_, i) =>
            <span key={i} className={i < confirmedSpots ? 'filled' : i < spots - gaps ? 'waiting' : ''} />)}</div>}
          <p className="sp-muted">{draft ? 'Set a target for each role. Changing targets leaves assignments unchanged.' :
            saved ? 'Targets saved for this service. Pending replies hold a spot.' : suggestion.samples ? 'Based on ' + suggestion.samples + ' recent staffed events of this type. Pending replies hold a spot.' :
              'No recent team to base this on. Use Edit targets to set up this service.'}</p>
        </div>
        <div className="sp-role-grid">
          <div>{roleList('Vocals')}{roleList('Production')}</div>
          <div>{roleList('Instruments')}{roleList('Other roles')}</div>
        </div>
      </>}
      {view === 'rotation' && roster && event && <>
        <div className="sp-line sp-rotation-head">
          <h3 className="sp-heading">{selectedRole ? selectedRole.name : 'Serving rotation'}</h3>
          <div className="sp-group">
            <span className="sp-flag is-good">{eligible.length} without conflicts</span>
            {rotation.length > eligible.length && <button className="sp-link" type="button" onClick={() => setShowConflicts(!showConflicts)}>
              {showConflicts ? 'Hide' : 'Show'} {rotation.length - eligible.length} unavailable
            </button>}
          </div>
        </div>
        <p className="sp-muted">Fewest Sundays first. Each mark counts one scheduled Sunday, including pending replies.</p>
        <div className="sp-hint"><Info />{needsReplacement ? 'No open spots for this role. Review the team or edit targets in Coverage.'
          : !selectedRole ? 'Choose a role to assign an available member here.' :
            'Choose Assign to review the member and dates. Consecutive weeks are allowed.'}</div>
        {rotation.length === 0 && <p className="sp-empty">No active members with this role.</p>}
        {!!rotation.length && <div className="sp-week-list">
          <div className="sp-week-row sp-week-head">
            <span>Team member</span>
            <div className="sp-weeks">{weeks.map(day => <span key={day}>{dateLabel(day)}</span>)}</div>
            <span>Last four</span>
          </div>
          <ul>{(showConflicts ? rotation : eligible).map(m => <li key={m.id} className="sp-week-row">
            <div className="sp-member"><Initials name={m.name} /><div className="sp-row-copy">
              <strong>{m.name}</strong>
              {!selectedRole && <small>{m.qualified.map(role => role.name).join(', ')}</small>}
              {m.streak >= 2 && <small className="sp-person-state">{m.streak} Sundays in a row</small>}
              {m.next && <small>Next scheduled {dateLabel(m.next)}</small>}
            </div></div>
            <div className="sp-weeks">{weeks.map(day => {
              const on = m.recent.includes(day);
              const description = dateLabel(day) + (on ? ' scheduled' : ' off');
              return <span key={day} title={description} aria-label={description} className={on ? 'on' : ''}>{on ? <Check /> : <Minus />}</span>;
            })}</div>
            <span className="sp-total">{m.recent.length}/4</span>
            <div className="sp-week-action">
              {m.conflict ? <span className="sp-flag is-warm"><Lock />{m.conflict}</span> :
                selectedRole && fullEvent && !needsReplacement && <button type="button" className="sp-btn sp-find" aria-label={'Assign ' + m.name}
                  onClick={() => setSelection({ event: fullEvent, role: selectedRole, memberId: m.id })}>Assign</button>}
            </div>
          </li>)}</ul>
        </div>}
        {!eligible.length && !!rotation.length && !showConflicts && <p className="sp-empty">All members with this role are scheduled or unavailable.</p>}
      </>}
    </Modal>}
  </>;
}
