import { useRef, useState } from 'react';
import { addMonths, format, parseISO } from 'date-fns';
import { AlertCircle, CalendarCheck, Check, ChevronLeft, ChevronRight, Guitar, Info, UserCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { supabase } from '../lib/supabase';
import { withSaveTimeout } from '../lib/saveTimeout';
import { deviceCacheScope, invalidateDeviceSnapshots } from '../lib/deviceCache';
import { dispatchBadgeCountsRefresh } from '../lib/realtimeSignals';
import { memberName, servingRoles } from '../lib/teamPlanning';
import { instrumentRoles, pendingRegularSlots, regularCandidates, regularForPeriod,
  quarterStart, quarterLabel, sundayPreview, upcomingSunday, type SundayRoster } from '../lib/sundayRegulars';
import { formatTime12Hour } from '../lib/timeFormat';
import type { Role } from '../types';
import { Modal } from './Modal';
import { AreaIcon, Initials } from './PlanningUI';

const nameFor = (roster: SundayRoster, id: string) => {
  const member = roster.members.find(m => m.id === id);
  return member ? memberName(member) : 'Unavailable member';
};

type RegularListProps = {
  roster: SundayRoster;
  today: string;
  initialDate: string;
  quarter: string | null;
  onPeriod: (quarter: string | null) => void;
  onEdit: (role: Role) => void;
};

function QuarterPlan({ roster, today, quarter, onPeriod, onEdit }: RegularListProps & { quarter: string }) {
  const { roles } = useAuth();
  const now = new Date();
  const team = servingRoles(roles).filter(role => instrumentRoles.includes(role.name));
  const year = Number(quarter.slice(0, 4));
  const first = quarterStart(today);
  const quarters = ['01', '04', '07', '10'].map(month => year + '-' + month + '-01');
  const sundays = roster.events.filter(e => upcomingSunday(e, now) && quarterStart(e.event_date) === quarter);
  const count = (period: string) => team.filter(r => regularForPeriod(roster, r.id, period)).length;
  const heading = format(parseISO(quarter), 'MMM') + ' – ' + format(addMonths(parseISO(quarter), 2), 'MMM yyyy');
  return <>
    <div className="sp-quarter-header sp-line">
      <h3 className="sp-heading">Instrumentalists</h3>
      <div className="sp-year">
        <button type="button" aria-label="Previous year" disabled={year <= Number(first.slice(0, 4))}
          onClick={() => onPeriod(year - 1 === Number(first.slice(0, 4)) ? first : (year - 1) + '-01-01')}><ChevronLeft /></button>
        <strong>{year}</strong>
        <button type="button" aria-label="Next year" disabled={year >= 9999}
          onClick={() => onPeriod((year + 1) + '-01-01')}><ChevronRight /></button>
      </div>
    </div>
    <div className="sp-quarters" role="group" aria-label="Choose a quarter">
      {quarters.map((period, i) => {
        const filled = count(period);
        return <button key={period} type="button" aria-pressed={quarter === period} onClick={() => onPeriod(period)}
          disabled={period < first} aria-label={quarterLabel(period) + ', ' + filled + ' of ' + team.length + ' instruments set'}>
          <strong>Q{i + 1}</strong>
          <small>{['Jan – Mar','Apr – Jun','Jul – Sep','Oct – Dec'][i]}</small>
          <span className="sp-q-bars" aria-hidden="true">{team.map((role, n) =>
            <i key={role.id} className={n < filled ? 'filled' : ''} />)}</span>
        </button>;
      })}
    </div>
    <div className="sp-quarter-summary" aria-live="polite">
      <strong>{heading}</strong>
      <small>{sundays.length ? sundays.length + (sundays.length === 1 ? ' upcoming service' : ' upcoming services') :
        'No services yet. You can plan ahead.'}</small>
    </div>
    <div className="sp-regular-grid">
      {team.map(role => {
        const chosen = regularForPeriod(roster, role.id, quarter);
        const fallback = regularForPeriod(roster, role.id);
        const effective = chosen || fallback;
        const skipped = sundays.filter(e => chosen?.excluded_event_ids?.includes(e.id)).length;
        const eligible = regularCandidates(roster, role.id, quarter, today).filter(m => !m.otherRole);
        return <button type="button" key={role.id} className={'sp-regular-row' + (chosen ? ' active' : '')}
          aria-label={(chosen ? 'Manage ' : 'Set ') + role.name + ' for ' + quarterLabel(quarter)}
          aria-haspopup="dialog" onClick={() => onEdit(role)}>
          <AreaIcon name={role.name} />
          <span className="sp-row-copy">
            <strong>{role.name}</strong>
            <small>{effective ? nameFor(roster, effective.user_id) : eligible.length === 1 ? eligible[0].name :
              eligible.length ? eligible.length + ' eligible members' : 'No eligible members'}</small>
            {effective && !eligible.some(m => m.id === effective.user_id) ? <small className="sp-person-state">Check eligibility</small> :
              chosen ? <small className="sp-only">{quarterLabel(quarter)}{skipped > 0 && ' · ' + skipped + ' skipped'}</small> :
                fallback && <small>Every Sunday default</small>}
          </span>
          <span className="sp-regular-action">{chosen ? 'Manage' : 'Set player'}<ChevronRight /></span>
        </button>;
      })}
    </div>
    <p className="sp-hint"><Info />Each pick applies to this quarter only. Players still confirm their Sundays. ServeSync skips leave and booking conflicts.</p>
  </>;
}

export function SundayRegulars(props: RegularListProps) {
  const { roster, today, onEdit, onPeriod, quarter, initialDate } = props;
  const { roles } = useAuth();
  const team = servingRoles(roles);
  const active = team.filter(role => regularForPeriod(roster, role.id));
  const open = team.filter(role => !active.includes(role));
  return <section className="sp-regulars">
    <div className="sp-period" role="group" aria-label="Regular schedule">
      <button type="button" aria-pressed={!quarter} onClick={() => onPeriod(null)}><CalendarCheck />Every Sunday</button>
      <button type="button" aria-pressed={!!quarter} onClick={() => onPeriod(quarter || quarterStart(initialDate))}><Guitar />By quarter</button>
    </div>
    {quarter ? <QuarterPlan {...props} quarter={quarter} /> : <>
    <div className="sp-regular-head">
      <span className="sp-calendar-icon"><CalendarCheck /></span>
      <div>
        <h3 className="sp-heading">Sunday regulars</h3>
        <p>Choose who usually serves in each role. ServeSync fills open spots on upcoming Sundays and whenever a new Sunday service is scheduled.</p>
      </div>
    </div>
    {([active, open]).map((group, index) => group.length > 0 && <section key={index} className="sp-regular-group">
      <h4>{index ? 'Roles without a regular' : 'Every Sunday'} <span>{group.length}</span></h4>
      <div className="sp-regular-grid">
        {group.map(role => {
          const regular = regularForPeriod(roster, role.id);
          const candidates = regularCandidates(roster, role.id, null, today).filter(c => !c.otherRole);
          const eligible = regular && candidates.some(c => c.id === regular.user_id);
          const person = regular ? nameFor(roster, regular.user_id) : '';
          return <button key={role.id} type="button" className={'sp-regular-row' + (regular ? ' active' : '')}
            aria-label={(regular ? 'Manage regular for ' : 'Set regular for ') + role.name}
            onClick={() => onEdit(role)} aria-haspopup="dialog">
            {regular ? <Initials name={person} /> : <AreaIcon name={role.name} />}
            <span className="sp-row-copy">
              <strong>{role.name}</strong>
              <small>{person || (candidates.length === 1 ? candidates[0].name : candidates.length ? candidates.length + ' eligible members' : 'No eligible members')}</small>
              {regular && !eligible && <small className="sp-person-state">Check eligibility</small>}
            </span>
            <span className="sp-regular-action">{regular ? 'Manage' : 'Set regular'}<ChevronRight /></span>
          </button>;
        })}
      </div>
    </section>)}
    <p className="sp-hint"><Info />Regulars confirm each assignment. ServeSync skips conflicts and declines. Approved leave also frees upcoming automatic bookings, including confirmed ones, unless protected by a swap or rehearsal.</p>
    </>}
  </section>;
}

type EditorProps = {
  orgId: string;
  today: string;
  role: Role;
  quarter: string | null;
  onCoverage: (id: string) => void;
  roster: SundayRoster;
  onBack: () => void;
  onReload: () => void;
  onSaved: () => void;
};

export function SundayRegularEditor({ orgId, today, role, roster, quarter, onCoverage, onBack, onReload, onSaved }: EditorProps) {
  const { roles, profile, user, isLeader, offlineMode } = useAuth();
  const { toast } = useToast();
  const current = regularForPeriod(roster, role.id, quarter);
  const fallback = quarter ? regularForPeriod(roster, role.id) : undefined;
  const effective = current || fallback;
  const period = quarter ? quarterLabel(quarter) : 'Every Sunday';
  const overrides = !quarter && roster.regulars.filter(r => r.role_id === role.id && r.quarter_start && r.quarter_start >= quarterStart(today));
  const members = regularCandidates(roster, role.id, quarter, today);
  const available = members.filter(m => !m.otherRole);
  const [chosen, choose] = useState(effective?.user_id || (available.length === 1 ? available[0].id : ''));
  const [stop, setStop] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const now = new Date();
  const savedSkips = (current?.excluded_event_ids || []).filter(id => roster.events.some(e =>
    e.id === id && upcomingSunday(e, now) && quarterStart(e.event_date) === quarter));
  const [excluded, setExcluded] = useState(savedSkips);
  const datesChanged = savedSkips.length !== excluded.length || savedSkips.some(id => !excluded.includes(id));
  const selected = available.find(m => m.id === chosen);
  const target = stop ? fallback?.user_id : chosen;
  const changed = !!effective && !!chosen && effective.user_id !== chosen;
  const previous = effective ? nameFor(roster, effective.user_id) : '';
  const preview = selected && !stop ? sundayPreview(roster, roles, role, chosen, today, now, quarter, excluded) : [];
  const upcoming = preview.filter(o => !o.reason);
  const unchanged = preview.filter(o => o.reason === 'Already assigned').length;
  const skipped = preview.filter(o => o.skipped).length;
  const unavailable = preview.length - upcoming.length - unchanged - skipped;
  const summary = [unchanged ? unchanged + ' already assigned' : '', unavailable ? unavailable + ' unavailable' : '',
    skipped ? skipped + ' manual ' + (skipped === 1 ? 'skip' : 'skips') : ''].filter(Boolean).join(' · ');
  const withdrawing = effective ? pendingRegularSlots(roster, effective, now, quarter)
    .filter(s => target !== effective.user_id || (!stop && excluded.includes(s.event_id))) : [];
  const enabled = !offlineMode && isLeader && user?.id && user.id === profile?.id && profile.org_id === orgId &&
    (stop ? !!current : selected && (current?.user_id !== chosen || datesChanged));
  const back = () => { if (!pending.current) onBack(); };

  async function save() {
    if (!enabled || pending.current || !user) return;
    pending.current = true;
    setSaving(true);
    try {
      const { data, error: failure } = await withSaveTimeout(supabase.rpc('set_sunday_regular', {
        p_role_id: role.id, p_member_id: stop ? null : chosen, p_expected_id: current?.id || null,
        p_quarter_start: quarter, p_expected_default_id: fallback?.id || null, p_excluded_event_ids: stop ? [] : excluded,
      }));
      if (failure || !Number.isInteger(data?.added) || !Number.isInteger(data?.removed) || (stop ? data?.id !== null : !data?.id)) {
        setError(failure?.code === 'P0001' ? failure.message : 'Could not verify this change. Refresh the roster before retrying.');
        return;
      }
      void invalidateDeviceSnapshots(deviceCacheScope(user.id, orgId), ['events:list','dashboard:home',
        ...roster.events.filter(e => e.event_date >= today).map(e => 'events:detail:' + e.id)]);
      dispatchBadgeCountsRefresh();
      const result = role.name + ' · ' + period + (stop ? ' removed.' : ' saved.');
      const added = data.added ? ' ' + data.added + (data.added === 1 ? ' assignment added.' : ' assignments added.') : '';
      toast('success', result + added + (data.removed ? ' ' + data.removed + ' pending withdrawn.' : ''));
      onSaved();
    } catch {
      setError('Save not confirmed. Refresh the roster and check the regular before retrying.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return <Modal open title={role.name + ' · ' + (quarter ? period : 'Sunday regular')} size="lg" mobileView="page" onClose={back}
    closeOnBackdrop={!saving} closeOnEscape={!saving} onBack={back} backLabel="Back to planning"
    dialogClassName="sp-scope sp-dialog sp-assign sp-regular-editor" bodyClassName="sp-body"
    footer={<>
      {error ? <p className="sp-assignment-error" role="alert">{error}</p> :
        <div className="sp-assignment-summary" aria-live="polite">
          <strong>{stop ? (quarter ? 'Remove ' + previous + ' from ' + period + '?' : 'Stop scheduling ' + previous + '?') : selected ? selected.name + ' · ' + period : 'Choose a regular'}</strong>
          <small>{__APP_BUILD_ID__ === 'local-team-review' ? 'Local copy only. No invitations will be sent.' :
            stop ? (fallback ? 'The Every Sunday default will resume.' : 'This regular will no longer be scheduled automatically.') : 'New assignments are pending until confirmed.'}</small>
        </div>}
      <div className="sp-line">
        <button type="button" className="sp-btn" onClick={stop && !error ? () => setStop(false) : back} disabled={saving}>Cancel</button>
        {error ? <button type="button" className="sp-btn sp-primary" onClick={onReload}>Refresh roster</button> :
          <button type="button" className={'sp-btn ' + (stop ? 'sp-stop' : 'sp-primary')} disabled={!enabled || saving} onClick={save}>
            {saving ? 'Saving…' : stop ? 'Remove regular' : <><UserCheck />{quarter ? 'Save ' + period : current ? 'Change regular' : 'Set regular'}</>}
          </button>}
      </div>
    </>}>
    <fieldset className="min-w-0" disabled={saving || !!error}>
      <div className="sp-assignment-service">
        <AreaIcon name={role.name} />
        <div className="sp-row-copy"><strong>{effective ? previous : role.name}</strong>
          <small>{current ? 'Current regular · ' + period : fallback ? 'Every Sunday default' :
            quarter ? 'Sundays from ' + format(parseISO(quarter), 'MMM') + ' through ' + format(addMonths(parseISO(quarter), 2), 'MMM yyyy') :
              'One regular for this role, every Sunday'}</small></div>
        {current && !stop && <button type="button" className="sp-link sp-stop" onClick={() => setStop(true)}>Remove</button>}
      </div>
      {overrides && overrides.length > 0 && <p className="sp-hint"><Info />Your quarterly picks stay in place for {overrides.map(r => quarterLabel(r.quarter_start!)).join(', ')}.</p>}
      {stop && fallback && <p className="sp-hint"><CalendarCheck />{nameFor(roster, fallback.user_id)} will resume as the default for open Sundays in {period}, including skipped dates.</p>}
      {(stop || changed || withdrawing.length > 0) && <p className="sp-hint is-warm"><AlertCircle />
        {withdrawing.length ? 'Up to ' + withdrawing.length + (withdrawing.length === 1 ? ' pending assignment' : ' pending assignments') + ' for ' + previous + ' will be withdrawn. Swaps and separate rehearsal bookings are protected. ' : ''}
        Confirmed and manually assigned dates stay on the schedule.
      </p>}
      {!stop && <>
        <h3 className="sp-heading">{quarter ? 'Choose a player' : current ? 'Change the regular' : 'Choose a member'}</h3>
        <p className="sp-muted sp-assign-info">{quarter ? 'This choice applies to ' + period + ' only. Leave and other bookings are checked for each Sunday.' :
          'One regular role per person. ServeSync checks availability for each service and linked rehearsal.'}</p>
        {!members.length && <p className="sp-empty">No active members with this role. Update member roles in Team.</p>}
        <div className="sp-choose-list" role="group" aria-label="Regular candidates">
          {members.map(m => {
            const selectedHere = chosen === m.id && !m.otherRole;
            const regularRole = roles.find(r => r.id === m.otherRole);
            return <button key={m.id} type="button" className="sp-choice" aria-pressed={selectedHere}
              disabled={!!m.otherRole} onClick={() => choose(m.id)}>
              <Initials name={m.name} />
              <span className="sp-row-copy"><strong>{m.name}</strong>
                {regularRole ? <small>Regular for {regularRole.name}</small> :
                  effective?.user_id === m.id ? <small>{current ? 'Current regular' : 'Every Sunday default'}</small> :
                    available.length === 1 && <small>Only eligible member</small>}
              </span>
              <span className="sp-choice-mark single">{selectedHere && <Check />}</span>
            </button>;
          })}
        </div>
        {selected && <div className="sp-regular-preview">
          <div className="sp-line">
            <h3 className="sp-heading">Upcoming Sundays</h3>
            {(current?.user_id !== chosen || datesChanged) && <span className="sp-flag is-good"><UserPlus />{upcoming.length} to assign</span>}
          </div>
          <p className="sp-muted">
            {!preview.length ? 'No upcoming Sunday services yet. ' : summary && summary + '. '}
            {quarter ? 'New services in ' + period + ' are included automatically.' : 'New Sunday services are included automatically.'}
          </p>
          {quarter && preview.some(row => row.adjustable) && <p className="sp-hint"><Info />Tap Included or Pending to skip a Sunday. Save, then use Coverage to choose a substitute.</p>}
          {!!preview.length && <ul>
            {preview.map(({ event, reason, adjustable, skipped: skip }) => <li key={event.id} className="sp-row">
              <span className="sp-row-copy"><strong>{format(parseISO(event.event_date),'MMM d, yyyy')}</strong>
                <small>{formatTime12Hour(event.start_time)} · {event.title}</small></span>
              {adjustable ? <div className="sp-date-actions">
                {skip && !datesChanged && current?.user_id === chosen &&
                  <button type="button" className="sp-link" onClick={() => onCoverage(event.id)}>Coverage</button>}
                <button type="button" className="sp-date-toggle" data-included={!skip}
                  aria-label={(skip ? 'Include ' : 'Skip ') + format(parseISO(event.event_date), 'MMM d, yyyy') + ' ' + formatTime12Hour(event.start_time)}
                  onClick={() => setExcluded(old => skip ? old.filter(id => id !== event.id) : [...old, event.id])}>
                  {!skip && <Check />}{skip ? 'Undo skip' : reason === 'Already assigned' ? 'Pending' : 'Included'}
                </button>
              </div> : <span className={'sp-flag ' + (!reason ? 'is-good' : reason === 'Already assigned' ? '' : 'is-warm')}>
                {reason === 'Out' ? 'On leave' : reason === 'Scheduled' ? 'Booked elsewhere' : reason || (current?.user_id === chosen ? 'Open' : 'To assign')}
              </span>}
            </li>)}
          </ul>}
        </div>}
      </>}
    </fieldset>
  </Modal>;
}
