import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, AlertCircle, Check, CheckCircle, ClipboardCheck, FileCheck, History, Info, ListMusic, Lock, MessageCircle, Music, Save, Users } from 'lucide-react';
import { Initials } from './PlanningUI';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { supabase } from '../lib/supabase';
import { confirmedTeam, isMeetingPlan, meetingChanges, meetingPlan, planVersion, teamReadiness, type MeetingPlan, type Readiness, type Response } from '../lib/meetingPlan';
import type { EventAssignment, Setlist, SetlistSong } from '../types';

interface Props {
  children: ReactNode;
  eventId: string;
  setlist: Setlist | null;
  songs: SetlistSong[];
  assignments: EventAssignment[];
  out: Set<string>;
  archive: boolean;
  fresh: boolean;
  refresh: number;
}

type Reference = { plan: MeetingPlan; updated_at: string; approved: boolean };
const label = { reviewed: 'Reviewed', practiced: 'Practiced', needs_help: 'Need help', waiting: 'No reply', changed: 'Recheck' };
const actions = { reviewed: FileCheck, practiced: Music, needs_help: MessageCircle };
const replyPriority = { needs_help: 0, changed: 1, waiting: 2, reviewed: 3, practiced: 4 };

export function ServiceReadiness({ eventId, setlist, songs, assignments, out, archive, fresh, refresh, children }: Props) {
  const [tab, setTab] = useState<'plan' | 'changes' | 'readiness'>('plan');
  const { profile, user, isLeader, isOrgAdmin, offlineMode, isViewingAsMember, isViewingAsSongLeader } = useAuth();
  const { toast } = useToast();
  const orgId = profile?.id === user?.id ? profile?.org_id : undefined;
  const userId = user?.id;
  const approved = setlist?.status === 'approved';
  const id = setlist?.id;
  const team = confirmedTeam(assignments, out);
  const self = team.find(person => person.id === userId);
  const canLead = isLeader || isOrgAdmin || !!self?.roles.includes('Song Leader');
  const plan = useMemo(() => meetingPlan(songs), [songs]);
  const version = planVersion(plan);
  const [reference, setReference] = useState<Reference | null>(null);
  const [responses, setResponses] = useState<Response[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [saving, setSaving] = useState(false);
  const [replace, setReplace] = useState(false);
  const linked = !!setlist && setlist.event_id !== eventId;
  const accessible = !offlineMode && !linked && !!id && !!orgId && fresh && (canLead || (approved && !!self));
  const canWrite = !archive && !isViewingAsMember && !isViewingAsSongLeader && accessible && state === 'ready';

  useEffect(() => {
    setState('loading');
    setReplace(false);
    if (!accessible || !id || !orgId) return;
    let current = true;
    async function load() {
      const [snapshot, replies] = await Promise.all([
        supabase.from('meeting_setlists').select('plan,updated_at,approved').eq('org_id', orgId).eq('event_id', eventId).eq('setlist_id', id).maybeSingle(),
        approved ? supabase.from('member_setlist_readiness').select('user_id,readiness,version')
          .eq('org_id', orgId).eq('event_id', eventId).eq('setlist_id', id) : { data: [], error: null },
      ]);
      if (snapshot.error || replies.error || !replies.data || (snapshot.data && !isMeetingPlan(snapshot.data.plan))) {
        throw new Error('Meeting unavailable');
      }
      if (!current) return;
      setReference(snapshot.data as Reference | null);
      setResponses(replies.data as Response[]);
      setState('ready');
    }
    load().catch(() => { if (current) setState('error'); });
    return () => { current = false; };
  }, [accessible, id, orgId, eventId, approved, userId, refresh, canLead]);

  const unavailable = linked ? 'Open the main service to see the shared setlist.' :
    offlineMode || !fresh ? 'Refresh the team before checking shared updates.' :
    !id || !songs.length ? 'Add songs to the service before saving a comparison.' :
    !canLead && !self ? 'Confirm your serving assignment to share your practice status.' :
    !accessible || state === 'error' ? 'Shared updates unavailable. Refresh team & songs to try again.' :
    state === 'loading' ? 'Checking team readiness…' : '';
  const changes = !unavailable && reference ? meetingChanges(reference.plan, plan) : [];
  const people = teamReadiness(team, responses, version)
    .sort((a, b) => replyPriority[a.status] - replyPriority[b.status]);
  const mine = people.find(p => p.id === userId)?.status;
  const reviewed = people.filter(p => p.status === 'reviewed' || p.status === 'practiced').length;
  const practiced = people.filter(p => p.status === 'practiced').length;
  const help = people.filter(p => p.status === 'needs_help').length;
  const changed = people.filter(p => p.status === 'changed').length;

  async function saveReference() {
    if (!canLead || !canWrite || !id || !orgId || saving || !plan.length) return;
    setSaving(true);
    try {
      const snapshot = { plan, updated_at: new Date().toISOString(), approved };
      const result = await supabase.from('meeting_setlists').upsert({
        setlist_id: id, event_id: eventId, org_id: orgId, ...snapshot,
      }, { onConflict: 'setlist_id' });
      if (result.error) throw result.error;
      setReference(snapshot);
      setReplace(false);
      toast('success', 'Meeting plan saved for comparison.');
    } catch { toast('error', 'Could not save the plan. Refresh and try again.'); }
    finally { setSaving(false); }
  }

  async function respond(readiness: Readiness) {
    if (!canWrite || !approved || !self || !userId || !orgId || !id || !version || saving) return;
    setSaving(true);
    try {
      const response = { user_id: userId, readiness, version };
      const result = await supabase.from('member_setlist_readiness').upsert({
        org_id: orgId, setlist_id: id, event_id: eventId, ...response, updated_at: new Date().toISOString(),
      }, { onConflict: 'setlist_id,user_id' });
      if (result.error) throw result.error;
      setResponses(list => [...list.filter(r => r.user_id !== userId), response]);
      toast('success', 'Practice status shared with leaders.');
    } catch { toast('error', 'Could not update your status. Refresh and try again.'); }
    finally { setSaving(false); }
  }

  const locked = !approved && tab === 'readiness';
  const info = locked ? 'Practice replies open once the reviewer approves this setlist.' :
    !approved && !canLead ? 'After approval you can compare the set with the saved meeting plan.' : unavailable;
  const canCompare = canLead && canWrite && !!plan.length;
  const recheck = approved && !unavailable && (canLead ? changed + help : Number(mine === 'changed'));

  return <>
    <div className="sp-tabs" role="group" aria-label="Meeting views">
      <button type="button" aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}><ListMusic />Team &amp; songs</button>
      <button type="button" aria-pressed={tab === 'changes'} onClick={() => setTab('changes')}><History />What changed?
        {!!changes.length && <span className="sp-count">{changes.length}</span>}
      </button>
      <button type="button" aria-pressed={tab === 'readiness'} onClick={() => setTab('readiness')}><ClipboardCheck />Readiness
        {!!recheck && <span className="sp-count">{recheck}</span>}
      </button>
    </div>
    {tab === 'plan' && children}
    {tab !== 'plan' && info && <div role="status" className="sp-state">
      <span className={'sp-glyph ' + (locked ? 'sp-followUps' : 'sp-rotation')}>{locked ? <Lock /> : <Info />}</span>
      <div><h4>{locked ? 'Awaiting approval' : tab === 'changes' ? 'Meeting comparison' : 'Team readiness'}</h4>
        <p className="sp-muted">{info}</p>
        {locked && <p className="sp-muted">Confirmed members can then choose Reviewed, Practiced or Need help.</p>}
      </div>
    </div>}
    {tab === 'changes' && !info && <>
      <div className="sp-state">
        <span className={'sp-glyph ' + (changes.length ? 'sp-followUps' : 'sp-coverage')}>
          {!reference ? <Save /> : changes.length ? <History /> : <CheckCircle />}
        </span>
        <div className="sp-row-copy">
          <h4>{reference ? changes.length ? changes.length + (changes.length === 1 ? ' song changed' : ' songs changed') : 'No changes' :
            canCompare ? 'Save the current set for comparison' : 'No meeting plan saved'}</h4>
          <p className="sp-muted">{reference
            ? (reference.approved ? 'Meeting plan' : 'Draft comparison · Leaders only') + ' · ' +
              new Date(reference.updated_at).toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
            : canCompare ? 'Save the agreed keys, arrangements and order. Later edits will appear here.' : 'A leader can save a plan during a team meeting.'}</p>
          {!approved && canCompare && <p className="sp-muted">Only leaders see draft comparisons. Approval and the deadline stay the same.</p>}
        </div>
      </div>
      {!!changes.length && <ul className="sp-changes">
        {changes.map((change, i) => <li className="sp-row" key={i}><span className="sp-glyph sp-followUps"><Music /></span>
          <div className="sp-row-copy"><strong>{change.title}</strong>
            {change.descriptions.map(detail => <p key={detail}>{detail}</p>)}
          </div>
        </li>)}
      </ul>}
      {canCompare && (!reference || !!changes.length || approved !== reference.approved) &&
        (replace ? <div className="sp-replace">
          <p>Compare future edits with this version? This replaces the previous meeting plan.</p>
          <div className="sp-group">
            <button type="button" disabled={saving} className="sp-btn" onClick={() => setReplace(false)}>Cancel</button>
            <button type="button" disabled={saving} className="sp-btn sp-primary" onClick={saveReference}>Replace plan</button>
          </div>
        </div> : <button type="button" className="sp-btn sp-primary" disabled={saving} onClick={() => reference ? setReplace(true) : saveReference()}>
          <Save />{reference ? 'Update meeting plan' : approved ? 'Save meeting plan' : 'Save draft for comparison'}
        </button>)}
    </>}
    {tab === 'readiness' && !info && <>
      {!!self && canWrite && <div className="sp-share">
        <h4>My practice status</h4>
        <p className="sp-muted">Only leaders see your reply. Your individual song checks stay private.</p>
        {mine === 'changed' && <p className="sp-hint is-warm"><AlertCircle />The set changed. Check it again before updating your status.</p>}
        <div className="sp-answer" role="group" aria-label="My readiness">
          {(['reviewed', 'practiced', 'needs_help'] as const).map(value => {
            const Icon = mine === value ? Check : actions[value];
            return <button key={value} type="button" aria-pressed={mine === value} disabled={saving} onClick={() => respond(value)}>
              <Icon />{label[value]}
            </button>;
          })}
        </div>
      </div>}
      {canLead && <>
        <div className="sp-line sp-ready-summary">
          <h4><Users />Team readiness</h4>
          <span className="sp-flag is-good"><Activity />{reviewed}/{people.length} reviewed · {practiced} practiced</span>
        </div>
        {!!help && <p className="sp-hint is-warm"><MessageCircle />{help} {help === 1 ? 'member asked' : 'members asked'} for help.</p>}
        {!!changed && <p className="sp-hint is-warm"><History />{changed} {changed === 1 ? 'person needs' : 'people need'} to recheck the updated set.</p>}
        {archive && !responses.length && <p className="sp-muted">No practice replies were recorded for this service.</p>}
        {!people.length && <p className="sp-empty">Members will appear here when they confirm their assignments.</p>}
        <ul className="sp-ready-people">
          {people.map(p => <li key={p.id} className="sp-row">
            <Initials name={p.name} />
            <div className="sp-row-copy"><strong>{p.name}</strong><small>{p.roles.join(', ')}</small></div>
            <span className={'sp-flag ' + (p.status === 'practiced' ? 'is-good' : p.status === 'reviewed' ? 'is-blue' :
              p.status === 'waiting' ? '' : 'is-warm')}>{p.status === 'needs_help' ? 'Needs help' : label[p.status]}</span>
          </li>)}
        </ul>
        {!!people.length && <p className="sp-muted">Confirmed members only. Practiced counts as reviewed. Refresh to see new replies.</p>}
      </>}
      {archive && !canLead && mine && <p className="sp-muted">Your status · {label[mine]}</p>}
    </>}
  </>;
}
