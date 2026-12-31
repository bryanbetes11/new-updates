import { useEffect, useMemo, useState, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { AlertCircle, ArrowLeftRight, Calendar, CalendarCheck, ChevronRight, Clock, Search, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { PageLoader } from '../components/LoadingSpinner';
import { useRecoverableDraft } from '../hooks/useRecoverableDraft';
import { draftRecoveryKey } from '../lib/draftRecovery';
import { personalSchedule, assignmentCalendar } from '../lib/personalSchedule';
import { saveBlobFile, isFileSaveCanceled } from '../lib/nativeFiles';
import { assignmentStatus, assignmentView, type StatusFilter } from '../lib/assignmentView';
import './my-assignments.css';
import { formatTime12Hour } from '../lib/timeFormat';
import { SwapRequestModal } from '../components/SwapRequestModal';
import { useToast } from '../contexts/ToastContext';
import { dispatchBadgeCountsRefresh } from '../lib/realtimeSignals';
import { EventTypeLabel } from '../components/EventTypeLabel';
import { EventDateChip } from '../components/EventDateChip';
import { Modal } from '../components/Modal';
import type { EventAssignment, SwapRequest } from '../types';

function ConflictNote({ events }: { events?: NonNullable<EventAssignment['events']>[] }) {
  if (!events?.length) return null;
  return (
    <span className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Overlaps with {events.map(event => `${event.title} (${formatTime12Hour(event.start_time)})`).join(', ')}</span>
    </span>
  );
}

const statuses: StatusFilter[] = ['all', 'pending', 'confirmed', 'declined'];
const statusNames = { all: 'All', pending: 'Pending', confirmed: 'Confirmed', declined: 'Declined' };

export function MyAssignments() {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [assignments, setAssignments] = useState<EventAssignment[]>([]);
  const filter = assignmentStatus(searchParams.get('status'));
  const overlapOnly = searchParams.get('overlap') === '1';
  const [search, setSearch] = useState('');
  const searchBox = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => new Date());
  const { counts, items, overlapCount, schedule, today, total } = useMemo(
    () => assignmentView(assignments, now, filter, search, overlapOnly),
    [assignments, now, filter, search, overlapOnly],
  );
  const hasFilters = !!search.trim() || filter !== 'all' || overlapOnly;

  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(new Date()); };
    const timer = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  const [swapModalAssignment, setSwapModalAssignment] = useState<EventAssignment | null>(null);
  const [sentSwapRequests, setSentSwapRequests] = useState<SwapRequest[]>([]);
  const [cancellingSwap, setCancellingSwap] = useState<string | null>(null);
  const [confirmingAssignmentId, setConfirmingAssignmentId] = useState<string | null>(null);
  const [confirmModalAssignment, setConfirmModalAssignment] = useState<EventAssignment | null>(null);
  const [declineAssignment, setDeclineAssignment] = useState<EventAssignment | null>(null);
  const [declineReason, setDeclineReason, declineRecovery] = useRecoverableDraft(draftRecoveryKey(`decline:${declineAssignment?.id || ''}`, profile?.org_id, user?.id), '', (value): value is string => typeof value === 'string');
  const [declining, setDeclining] = useState(false);
  const decliningRef = useRef(false);
  const handleDecline = async () => {
    if (!user || !declineAssignment || !declineReason.trim() || decliningRef.current) return;
    decliningRef.current = true; setDeclining(true);
    try {
      const { data, error } = await supabase.from('event_assignments')
        .update({ status: 'declined', decline_reason: declineReason.trim(), confirmed_at: null })
        .eq('id', declineAssignment.id).eq('user_id', user.id).eq('status', declineAssignment.status).select('id, status').single();
      if (error || data?.status !== 'declined') throw error;
      setAssignments(current => current.map(item => item.id === declineAssignment.id ? { ...item, status: 'declined', decline_reason: declineReason.trim() } : item));
      declineRecovery.discard(); setDeclineAssignment(null); dispatchBadgeCountsRefresh();
      toast('success', 'Response saved');
    } catch { toast('error', 'Could not save your response. Your reason is kept; please try again.'); }
    finally { decliningRef.current = false; setDeclining(false); }
  };
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    let current = true;
    const load = async () => {
      setLoadError(null);
      setLoading(true);
      setSentSwapRequests([]);
      try {
        const { data, error } = await supabase
          .from('event_assignments')
          .select('*, events(*), roles(*)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false });
        if (error) throw error;

        if (!current) return;
        setAssignments((data || []) as EventAssignment[]);

        const { data: swapData, error: swapError } = await supabase
          .from('user_availability')
          .select(`
            *,
            target:target_id(id, first_name, last_name, nickname, avatar_url),
            requester_assignment:requester_assignment_id(*, events(*), roles(*)),
            target_assignment:target_assignment_id(*, events(*), roles(*))
          `)
          .eq('user_id', user.id)
          .neq('request_type', 'leave')
          .not('status', 'in', '("approved","withdrawn")')
          .order('created_at', { ascending: false });
        if (!current) return;
        if (swapError) throw swapError;
        setSentSwapRequests((swapData || []) as SwapRequest[]);
      } catch {
        if (current) setLoadError('We could not load your assignments. Check your connection and try again.');
      } finally {
        if (current) setLoading(false);
      }
    };
    void load();
    return () => { current = false; };
  }, [user, reloadKey]);

  const handleFilter = (status: StatusFilter, overlaps = overlapOnly) => {
    const next = new URLSearchParams(searchParams);
    if (status === 'all') next.delete('status');
    else next.set('status', status);
    if (overlaps) next.set('overlap', '1');
    else next.delete('overlap');
    setSearchParams(next, { preventScrollReset: true });
  };

  const handleConfirm = async (assignment: EventAssignment) => {
    if (!user?.id || confirmingAssignmentId) return;

    setConfirmingAssignmentId(assignment.id);
    try {
      const { data, error } = await supabase
        .from('event_assignments')
        .update({ status: 'confirmed', confirmed_at: new Date().toISOString(), decline_reason: null })
        .eq('id', assignment.id)
        .eq('user_id', user.id)
        .eq('status', assignment.status)
        .select('id, status')
        .maybeSingle();

      if (error || data?.status !== 'confirmed') {
        toast('error', error ? 'Could not confirm this assignment. Please try again.' : 'This invitation changed. Refresh your assignments to check it.');
        return;
      }

      setAssignments(current => current.map(item => (
        item.id === assignment.id
          ? { ...item, status: 'confirmed', confirmed_at: new Date().toISOString(), decline_reason: '' }
          : item
      )));
      dispatchBadgeCountsRefresh();
      toast('success', 'Assignment confirmed');
      setConfirmModalAssignment(null);
    } catch {
      toast('error', 'Could not confirm this assignment');
    } finally {
      setConfirmingAssignmentId(null);
    }
  };

  const handleCancelSwap = async (swapId: string) => {
    if (cancellingSwap || !user) return;
    setCancellingSwap(swapId);
    try {
      const { data, error } = await supabase.from('user_availability').update({ status: 'withdrawn' }).eq('id', swapId).eq('user_id', user.id).eq('status', 'pending').select('id, status').single();
      if (error || data?.status !== 'withdrawn') throw error;
      setSentSwapRequests(prev => prev.filter(r => r.id !== swapId));
      dispatchBadgeCountsRefresh();
      toast('success', 'Request cancelled');
    } catch {
      toast('error', 'Could not cancel your request. Please try again.');
    } finally { setCancellingSwap(null); }
  };

  if (loading) return <PageLoader />;

  const exportCalendar = async () => {
    try {
      const { confirmed } = personalSchedule(assignments);
      if (!confirmed.length) return toast('info', 'There are no upcoming confirmed dates.');
      await saveBlobFile(new Blob([assignmentCalendar(confirmed)], { type: 'text/calendar;charset=utf-8' }), 'ServeSync-schedule.ics');
      toast('success', 'Open the downloaded file in your calendar. Import again if your schedule changes.');
    } catch (error) {
      if (!isFileSaveCanceled(error)) toast('error', 'Could not save your calendar. Please try again.');
    }
  };

  return (
    <>
    <div className="page-container page-bottom-pad profile-page-scroll assignment-page">
      <div className="assignment-shell">
        <div className="assignment-top">
          <div>
            <h1>My Assignments</h1>
            <p>Manila time · UTC+8</p>
          </div>
          {!loadError && schedule.confirmed.length > 0 && (
            <button type="button" onClick={exportCalendar} className="assignment-export"
              title="Download all upcoming confirmed dates to a calendar file (.ics)"
              aria-label={`Save to calendar · ${schedule.confirmed.length} confirmed dates`}>
              <CalendarCheck size={17} aria-hidden="true" />
              <span>Save <span className="assignment-to-calendar">to calendar</span><span className="assignment-short">dates</span> ({schedule.confirmed.length})</span>
            </button>
          )}
        </div>

        {!loadError && (total > 0 || hasFilters) && (
          <div className="assignment-tools">
            <div role="group" aria-label="Filter assignments by status" className="assignment-filters">
              {statuses.map(key => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => handleFilter(key)}
                  aria-label={statusNames[key] + ' ' + counts[key]}>
                  <span>{statusNames[key]}</span>
                  <strong>{counts[key]}</strong>
                </button>
              ))}
            </div>
            <div className="assignment-find">
              <div className="assignment-search">
                <Search size={17} aria-hidden="true" />
                <input type="search" aria-label="Search by event, role or date" value={search}
                  placeholder="Event, role or date" autoComplete="off" ref={searchBox}
                  onChange={event => setSearch(event.target.value)} />
                {search && <button type="button" aria-label="Clear search" onClick={() => { setSearch(''); searchBox.current?.focus(); }}>
                  <X size={17} aria-hidden="true" />
                </button>}
              </div>
              {(overlapCount > 0 || overlapOnly) && (
                <button type="button" className="assignment-overlap" aria-pressed={overlapOnly}
                  aria-label={`Overlaps · ${overlapCount} assignments`} onClick={() => handleFilter(filter, !overlapOnly)}>
                  <AlertCircle size={16} aria-hidden="true" /> Overlaps {overlapCount}
                </button>
              )}
            </div>
          </div>
        )}

        {loadError ? (
          <div className="assignment-empty" role="alert">
            <AlertCircle className="mx-auto h-7 w-7 text-red-500" />
            <h2>Unable to load assignments</h2>
            <p>{loadError}</p>
            <button type="button" onClick={() => setReloadKey(value => value + 1)}>Try again</button>
          </div>
        ) : (
          <>
            <p className="sr-only" role="status">{items.length} {filter === 'all' ? '' : filter} {items.length === 1 ? 'assignment' : 'assignments'}{overlapOnly ? ' with overlaps' : ''}</p>
            {items.length === 0 ? (
              <div className="assignment-empty">
                <Calendar size={25} className="mx-auto" aria-hidden="true" />
                <h2>{hasFilters ? 'No matching assignments' : 'No assignments yet'}</h2>
                <p>{hasFilters ? 'Try another date or role, or show all assignments.' : 'Your upcoming dates and invitations will appear here.'}</p>
                {hasFilters && <button type="button" onClick={() => { setSearch(''); handleFilter('all', false); }}>Clear filters</button>}
              </div>
            ) : (
              <ul aria-label="Assignments" className="assignment-list">
                {items.map((a, index) => {
                  const event = a.events!;
                  const date = parseISO(event.event_date);
                  const role = a.roles?.name;
                  const isInvitation = role === 'All Members';
                  const isLeader = role === 'Song Leader';
                  const earlier = event.event_date < today;
                  const next = a.status === 'confirmed' && schedule.confirmed[0]?.event.id === event.id;
                  const name = event.title || event.event_type || 'Gathering';
                  const time = formatTime12Hour(event.start_time);
                  const dateText = format(date, 'EEEE, MMMM d, yyyy');
                  const context = [name, dateText, time, role].filter(Boolean).join(', ');
                  const status = next ? 'Next confirmed' : statusNames[a.status];
                  const conflicts = a.status === 'declined' ? undefined : schedule.conflicts.get(a.event_id);
                  const showSwap = a.status !== 'declined' && !isInvitation;
                  return (
                    <li key={a.id}>
                      {earlier && (index === 0 || items[index - 1].events!.event_date >= today) && (
                        <h2 className="assignment-history">Earlier dates awaiting a reply</h2>
                      )}
                      <div className={'assignment-row' + (next ? ' is-next' : '')}>
                        <button type="button" className="assignment-details" onClick={() => navigate(`/events/${a.event_id}`, {
                          state: { returnTo: `${location.pathname}${location.search}` },
                        })} aria-label={`Open ${context}, ${status}${conflicts?.length ? ', overlapping schedule' : ''}`}>
                          <time dateTime={event.event_date} className="assignment-day">
                            <span>{format(date, 'EEE')}</span>
                            <strong>{format(date, 'dd')}</strong>
                            <span>{format(date, today.slice(0, 4) === event.event_date.slice(0, 4) ? 'MMM' : 'MMM ’yy')}</span>
                          </time>
                          <span className="assignment-info">
                            <span className="assignment-status" data-status={a.status}>{status}</span>
                            <strong>{name}</strong>
                            <span className="assignment-role">
                              {role || 'Team'}{event.event_type && event.event_type !== name ? ' · ' + event.event_type : ''}
                            </span>
                            <span className="assignment-time">
                              <Clock size={14} aria-hidden="true" />
                              {time || 'Time to be arranged'}{time && event.end_time && ' – ' + formatTime12Hour(event.end_time)}
                            </span>
                            <ConflictNote events={conflicts} />
                            {a.status === 'declined' && a.decline_reason && (
                              <span className="assignment-reason">{a.decline_reason}</span>
                            )}
                          </span>
                          <ChevronRight className="assignment-arrow" size={17} aria-hidden="true" />
                        </button>
                        {a.status !== 'declined' && <div className="assignment-actions">
                          {a.status === 'pending' && (
                            <button type="button" aria-haspopup="dialog" className="assignment-confirm"
                              onClick={() => setConfirmModalAssignment(a)} disabled={confirmingAssignmentId !== null}
                              aria-label={`Confirm ${context}`}>{confirmingAssignmentId === a.id ? 'Confirming…' : 'Confirm'}</button>
                          )}
                          {(a.status === 'pending' || isInvitation) && (
                            <button type="button" aria-haspopup="dialog" onClick={() => setDeclineAssignment(a)}
                              aria-label={`${isInvitation ? "Can't attend" : 'Decline'} ${context}`}>{isInvitation ? "Can’t attend" : 'Decline'}</button>
                          )}
                          {showSwap && (
                            <button type="button" aria-haspopup="dialog"
                              aria-label={`${isLeader ? 'Swap' : 'Find a sub'} for ${context}`} onClick={() => setSwapModalAssignment(a)}>
                              <ArrowLeftRight size={15} aria-hidden="true" />{isLeader ? 'Swap' : 'Find a sub'}
                            </button>
                          )}
                        </div>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {/* ── Sent Swap Requests ── */}
        {sentSwapRequests.length > 0 && (
          <div className="mt-8 space-y-3">
            <div className="flex items-center gap-2 px-0.5">
              <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
              <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-gray-600 dark:text-white/70">Your Sub & Swap Requests</span>
              <span className="text-[10px] font-mono text-gray-600 dark:text-white/70 tabular-nums ml-auto">{sentSwapRequests.length}</span>
            </div>

            <div
              className="rounded-3xl overflow-hidden border border-gray-200/80 dark:border-white/[0.06]"
              style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 28px -16px rgba(15,23,42,0.12)' }}
            >
              <div className="divide-y divide-gray-100 dark:divide-white/[0.05] bg-white dark:bg-white/[0.025]">
                {sentSwapRequests.map(req => {
                  const targetName = req.target?.nickname || [req.target?.first_name, req.target?.last_name].filter(Boolean).join(' ') || 'Team member';
                  const isTargetResponded = !!req.target_response_at;
                  const isSub = req.request_type === 'sub';
                  const statusConfig: Record<string, { label: string; dot: string; bg: string; text: string; ring: string }> = {
                    pending:      isTargetResponded 
                                    ? { label: 'Pending Approval',  dot: '#f59e0b', bg: 'bg-amber-950/60',  text: 'text-amber-400',  ring: 'ring-amber-700/40'  }
                                    : { label: 'Awaiting Response', dot: '#a78bfa', bg: 'bg-violet-950/60', text: 'text-violet-400', ring: 'ring-violet-700/40' },
                    rejected:     { label: 'Declined',          dot: '#ef4444', bg: 'bg-red-950/60',    text: 'text-red-400',    ring: 'ring-red-700/40'    },
                  };
                  const cfg = statusConfig[req.status];
                  const canCancel = req.status === 'pending';
                  return (
                    <div key={req.id} className="flex items-center gap-4 px-5 py-4">
                      {/* Icon */}
                      <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-indigo-50 dark:bg-indigo-500/[0.10] text-indigo-500 dark:text-indigo-400 shrink-0">
                        <ArrowLeftRight className="h-4 w-4" />
                      </div>

                      {/* Details */}
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-semibold text-gray-900 dark:text-white truncate leading-tight">
                          {isSub ? `Sub request to ${targetName}` : `Swap with ${targetName}`}
                        </p>
                        <p className="text-[11px] text-gray-600 dark:text-white/70 font-mono mt-0.5 truncate">
                          {req.requester_assignment?.events?.title}
                          {!isSub && (
                            <>
                              <span className="text-gray-300 dark:text-white/20 mx-1">↔</span>
                              {req.target_assignment?.events?.title}
                            </>
                          )}
                        </p>
                        <p className="text-[10px] text-gray-600 dark:text-white/70 font-mono mt-0.5">
                          {format(parseISO(req.created_at), 'MMM d, yyyy')}
                        </p>
                      </div>

                      {/* Status + cancel */}
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {cfg && (
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${cfg.bg} ${cfg.text} ${cfg.ring}`}>
                            <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: cfg.dot }} />
                            {cfg.label}
                          </span>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => handleCancelSwap(req.id)}
                            disabled={cancellingSwap === req.id}
                            className="min-h-11 rounded-xl px-3 text-[10px] font-semibold text-red-500 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/[0.1] dark:hover:text-red-300"
                          >
                            {cancellingSwap === req.id ? 'Cancelling…' : 'Cancel'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
      <Modal open={!!declineAssignment} onClose={() => { if (!decliningRef.current) setDeclineAssignment(null); }} title={declineAssignment?.roles?.name === 'All Members' ? "Can't attend" : 'Decline assignment'} size="sm" closeOnBackdrop={!declining} closeOnEscape={!declining}>
        <div className="space-y-4">
          <div>
            <p className="font-bold">{declineAssignment?.events?.title}</p>
            {declineAssignment?.events && <p className="mt-1 text-sm text-gray-600 dark:text-white/80">
              {[declineAssignment.roles?.name, format(parseISO(declineAssignment.events.event_date), 'EEE, MMM d, yyyy'), formatTime12Hour(declineAssignment.events.start_time)].filter(Boolean).join(' · ')}
            </p>}
          </div>
          <label className="block text-sm">Reason<textarea aria-label="Reason for declining" value={declineReason} onChange={event => setDeclineReason(event.target.value)} disabled={declining} className="input-field mt-2 min-h-24" /></label>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            {declineRecovery.restored && <strong>Draft restored. </strong>}
            {declineRecovery.available ? 'Your reason stays on this device until you submit or discard it.' : 'Draft recovery is unavailable. Keep this form open.'}
          </p>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={declining} className="btn-secondary min-h-11" onClick={() => { declineRecovery.discard(); setDeclineAssignment(null); }}>Discard</button><button type="button" disabled={declining || !declineReason.trim()} className="btn-primary min-h-11" onClick={() => void handleDecline()}>{declining ? 'Saving…' : 'Save response'}</button></div>
        </div>
      </Modal>
      <SwapRequestModal
      open={!!swapModalAssignment}
      onClose={() => setSwapModalAssignment(null)}
      myAssignment={swapModalAssignment}
      />
      <Modal
        open={confirmModalAssignment !== null}
        onClose={() => {
          if (!confirmingAssignmentId) setConfirmModalAssignment(null);
        }}
        title="Confirm Assignment"
        size="sm"
        mobileView="dialog"
        closeOnBackdrop={!confirmingAssignmentId}
        closeOnEscape={!confirmingAssignmentId}
        footer={confirmModalAssignment ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmModalAssignment(null)}
              disabled={confirmingAssignmentId !== null}
              className="h-11 flex-1 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50 dark:border-white/[0.08] dark:text-white/70 dark:hover:bg-white/[0.05]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirm(confirmModalAssignment)}
              disabled={confirmingAssignmentId !== null}
              className="h-11 flex-[1.25] rounded-xl bg-emerald-700 text-sm font-bold text-white transition hover:bg-emerald-800 dark:bg-emerald-400 dark:text-gray-950 disabled:cursor-wait disabled:opacity-60"
            >
              {confirmingAssignmentId ? 'Confirming…' : 'Confirm Assignment'}
            </button>
          </div>
        ) : undefined}
      >
        {confirmModalAssignment?.events && (
          <div className="space-y-4">
            <ConflictNote events={schedule.conflicts.get(confirmModalAssignment.event_id)} />
            <div className="flex items-center gap-4 rounded-2xl border border-gray-200/80 bg-gray-50/70 p-4 dark:border-white/[0.07] dark:bg-white/[0.035]">
              <EventDateChip date={confirmModalAssignment.events.event_date} />
              <div className="min-w-0 flex-1">
                <p className="text-base font-black leading-tight text-gray-900 dark:text-white">
                  {confirmModalAssignment.events.title}
                </p>
                <div className="mt-2">
                  <EventTypeLabel type={confirmModalAssignment.events.event_type} filled />
                </div>
              </div>
            </div>

            <dl className="divide-y divide-gray-100 rounded-2xl border border-gray-200/80 px-4 dark:divide-white/[0.06] dark:border-white/[0.07]">
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs font-semibold text-gray-600 dark:text-white/70">Your role</dt>
                <dd className="text-right text-sm font-bold text-gray-900 dark:text-white">{confirmModalAssignment.roles?.name}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs font-semibold text-gray-600 dark:text-white/70">Date</dt>
                <dd className="text-right text-sm font-bold text-gray-900 dark:text-white">
                  {format(parseISO(confirmModalAssignment.events.event_date), 'EEEE, MMMM d, yyyy')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-xs font-semibold text-gray-600 dark:text-white/70">Manila time</dt>
                <dd className="text-right text-sm font-bold text-gray-900 dark:text-white">
                  {formatTime12Hour(confirmModalAssignment.events.start_time) || 'Time to be arranged'}
                  {confirmModalAssignment.events.start_time && confirmModalAssignment.events.end_time ? ` – ${formatTime12Hour(confirmModalAssignment.events.end_time)}` : ''}
                </dd>
              </div>
            </dl>

            <p className="mx-auto max-w-[19rem] text-balance text-center text-xs leading-relaxed text-gray-600 dark:text-white/70">
              {confirmModalAssignment.roles?.name === 'All Members' ? 'Confirming means you plan to attend this event.' : 'Confirming means you are available and committed to serve in this role.'}
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}
