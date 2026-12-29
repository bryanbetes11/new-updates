import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, ClipboardCheck, Copy, FileText, Music, Users, RefreshCw, Pencil, AlertCircle, CheckCircle, ArrowLeft } from 'lucide-react';
import { meetingSummary, practiceVersion, songPlan, type MeetingEvent } from '../lib/serviceMeeting';
import { ServiceReadiness } from './ServiceReadiness';
import { useToast } from '../contexts/ToastContext';
import type { EventAssignment, Setlist, SetlistSong } from '../types';

function loadChecks(key: string): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Local storage may be unavailable in a private window. */ }
  return {};
}

const setStatus = {
  approved: 'Approved',
  pending_review: 'In review',
  revision_requested: 'Needs revision',
  rejected: 'Rejected',
  draft: 'Draft',
};

interface Props {
  serviceId: string;
  archive: boolean;
  onPlanTeam?: () => void;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  event: MeetingEvent;
  assignments: EventAssignment[];
  out: Set<string>;
  teamCurrent: boolean;
  onRefresh: () => Promise<void>;
  openTab: (tab: 'team' | 'setlist') => void;
  showSongs: boolean;
  setlist: Setlist | null;
  songs: SetlistSong[];
  canPlan: boolean;
  onEdit?: (song: SetlistSong) => void;
  onChart: (song: SetlistSong) => void;
  storageKey: string;
  dueLabel?: string;
  backToDiscussion?: () => void;
}

export function ServiceMeeting({ serviceId, archive, onPlanTeam, expanded, onExpand, event, assignments, out, teamCurrent, onRefresh, openTab, showSongs,
  setlist, songs, canPlan, onEdit, onChart, storageKey, dueLabel, backToDiscussion }: Props) {
  const { toast } = useToast();
  const [checks, setChecks] = useState(() => loadChecks(storageKey));
  const [personal, setPersonal] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const approved = setlist?.status === 'approved';
  const visible = showSongs && (approved || canPlan);
  const plan = useMemo(() => visible ? songs.map(song => ({ song, ...songPlan(song), version: practiceVersion(song) })) : [], [songs, visible]);
  const needsReply = assignments.filter(a => a.status !== 'confirmed' || out.has(a.user_id) || a.profiles?.ministry_status === 'inactive');
  const meeting = canPlan && !personal;
  const checkKey = (id: string) => meeting ? `meeting:${id}` : id;
  const done = plan.filter(p => checks[checkKey(p.song.id)] === p.version).length;
  const status = setlist ? setStatus[setlist.status] : 'No setlist yet';
  const onlyLeader = assignments.length > 0 && assignments.every(a => a.roles?.name === 'Song Leader');
  const teamLabel = !teamCurrent ? 'Check availability' : onlyLeader ? 'Song leader only' : assignments.length ? `${assignments.length - needsReply.length}/${assignments.length} confirmed` : 'No team assigned';
  const songLabel = !showSongs ? '' : !archive && approved && plan.length ? `${done}/${plan.length} ${meeting ? 'reviewed' : 'practiced'}` : status;

  function toggle(id: string, version: string) {
    const next = { ...checks };
    if (next[id] === version) delete next[id];
    else next[id] = version;
    setChecks(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { toast('info', 'Checks are only available while this page stays open.'); }
  }

  async function copyPlan() {
    const summary = meetingSummary(event, songs);
    try {
      await navigator.clipboard.writeText(summary);
      setCopyFallback(false);
      toast('success', 'Copied song order, keys and arrangements.');
    } catch { setCopyFallback(true); }
  }

  const agenda = <>
    <div className="sp-line">
      <button type="button" onClick={() => openTab('team')} className="sp-section-title"><Users />Availability <ChevronRight /></button>
      {!archive && onPlanTeam && <button type="button" onClick={onPlanTeam} className="sp-link">Coverage &amp; rotation</button>}
    </div>
    {!teamCurrent ? <p className="sp-hint is-warm" role="status"><AlertCircle />Refresh before confirming availability.</p>
      : <>
        {onlyLeader && <p className="sp-hint is-warm"><AlertCircle />Only the song leader is assigned. Check the band, backup vocals and production.</p>}
        {!!needsReply.length && <ul className="sp-replies">
          {needsReply.map(a => <li key={a.id}>
            <span>{[a.profiles?.first_name, a.profiles?.last_name].filter(Boolean).join(' ') || 'Member'} · {a.roles?.name || 'Team'}</span>
            <span className="sp-flag is-warm">{a.profiles?.ministry_status === 'inactive' ? 'Inactive' : out.has(a.user_id) ? 'Out' : a.status === 'declined' ? 'Declined' : 'Pending'}</span>
          </li>)}
        </ul>}
        {!needsReply.length && !onlyLeader && <p className="sp-muted">{assignments.length ? 'All assigned roles confirmed.' : 'No team assigned yet.'}</p>}
      </>}
    {showSongs && <div className="sp-song-plan">
      <div className="sp-line">
        <button type="button" onClick={() => openTab('setlist')} className="sp-section-title"><Music />Keys &amp; arrangements <ChevronRight /></button>
        <span className={'sp-flag ' + (approved ? 'is-good' : 'is-warm')}>{approved && <CheckCircle />}{status}</span>
      </div>
      {!archive && approved && canPlan && plan.length > 0 && <div role="group" aria-label="Song checklist" className="sp-toggle">
        {['Meeting check', 'My practice'].map((name, i) => <button type="button" key={name}
          aria-pressed={personal === Boolean(i)} onClick={() => setPersonal(Boolean(i))}>{name}</button>)}
      </div>}
      {!archive && <p className="sp-muted">{approved ?
        meeting ? 'Check each song once the team agrees on its key and arrangement. Checks stay on this device.' :
          'Check off songs as you practice. Share your status under Readiness.' :
        (dueLabel ? dueLabel + '. ' : '') + 'Practice replies open after approval.'}</p>}
      {plan.length > 0 && <p className="sp-plan-count">{plan.filter(p => p.hasKey).length}/{plan.length} team keys set · {plan.filter(p => p.hasChart).length}/{plan.length} charts available</p>}
      {plan.some(p => p.hasChart && !p.canOpenChart) && <p className="sp-muted">Chart text and lyrics are omitted from this copy.</p>}
      {approved && !plan.length && <p className="sp-empty">No songs available.</p>}
      <ol className="sp-agenda">
        {plan.map(({ song, title, key, hasKey, order, hasChart, canOpenChart, version }, index) => {
          const id = checkKey(song.id);
          const checked = checks[id] === version;
          return <li key={song.id} className="sp-row">
            {!archive && approved ? <button type="button" aria-pressed={checked} onClick={() => toggle(id, version)} className="sp-song-check"
              aria-label={meeting ? 'Reviewed key and arrangement for ' + title : 'Practiced ' + title}>
              <span>{checked ? <Check /> : index + 1}</span>
            </button> : <span className="sp-song-index">{index + 1}</span>}
            <div className="sp-row-copy">
              <strong>{title}</strong>
              <div className="sp-key-row"><span className={'sp-flag ' + (hasKey ? 'is-good' : 'is-warm')}>{key}</span>
                <small>{order}{!hasChart && ' · No chart'}</small>
              </div>
              {song.notes?.trim() && <p className="sp-song-note">{song.notes}</p>}
              {!archive && checks[id] && !checked && <small className="sp-person-state">{meeting ? 'Changed since meeting' : 'Changed since practice'}</small>}
            </div>
            <div className="sp-song-actions">
              {!archive && meeting && onEdit && <button type="button" onClick={() => onEdit(song)} aria-label={'Edit key for ' + title} className="sp-btn"><Pencil /><span>Edit</span></button>}
              {canOpenChart && <button type="button" onClick={() => onChart(song)} aria-label={'Open chart and arrangement for ' + title} className="sp-btn"><FileText /><span>Chart</span></button>}
            </div>
          </li>;
        })}
      </ol>
      {approved && plan.length > 0 && <button type="button" className="sp-link" onClick={copyPlan}><Copy />Copy practice plan</button>}
      {approved && copyFallback && <textarea readOnly aria-label="Practice plan to copy" className="input-field mt-2 text-xs" rows={5} value={meetingSummary(event, songs)} onFocus={e => e.target.select()} />}
    </div>}
  </>;

  return (
    <section className="sp-scope sp-meeting" aria-label="Team meeting">
      <div className="sp-meeting-head">
        <button type="button" onClick={() => onExpand(!expanded)} aria-expanded={expanded} className="sp-meeting-toggle">
          <span className="sp-glyph sp-coverage"><ClipboardCheck /></span>
          <span className="sp-row-copy">
            <strong>{archive ? 'Meeting recap' : approved && plan.length > 0 ? 'Team meeting & practice' : 'Team meeting'}</strong>
            <small>{[teamLabel, songLabel].filter(Boolean).join(' · ')}</small>
          </span>
          <ChevronDown className={expanded ? 'rotate-180' : ''} />
        </button>
        {expanded && <button type="button" className="sp-btn" disabled={refreshing} aria-label="Refresh team & songs" title="Refresh team & songs"
          onClick={async () => {
            setRefreshing(true);
            try { await onRefresh(); setRefresh(n => n + 1); }
            finally { setRefreshing(false); }
          }}><RefreshCw className={refreshing ? 'animate-spin' : ''} /></button>}
      </div>
      {expanded && <div className="sp-meeting-body">
        {backToDiscussion && <button type="button" className="sp-link" onClick={backToDiscussion}><ArrowLeft />Back to service discussion</button>}
        {showSongs ? <ServiceReadiness eventId={serviceId} archive={archive} refresh={refresh} fresh={teamCurrent} setlist={setlist}
          songs={visible ? songs : []} assignments={assignments} out={out}>{agenda}</ServiceReadiness> : agenda}
      </div>}
    </section>
  );
}
