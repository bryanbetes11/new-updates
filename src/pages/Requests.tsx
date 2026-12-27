import { isDesktopLayout } from '../hooks/usePhoneLayout';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isPastLeave, leaveTypesFilter } from '../lib/leaveQueue';
import { churchToday } from '../lib/workflowDates';
import { dispatchBadgeCountsRefresh } from '../lib/realtimeSignals';
import { format, parseISO } from 'date-fns';
import { motion } from 'framer-motion';
import { Check, X, Shield, MessageSquare, RefreshCw, ClipboardCheck, CalendarDays, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatTime12Hour } from '../lib/timeFormat';
import { getFollowingSunday, getLeavePlanningEvents } from '../lib/leavePlanning';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { PageLoader } from '../components/LoadingSpinner';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { LeadershipHeroCard } from '../components/LeadershipHeroCard';
import type { Profile } from '../types';

interface UnavailabilityRequest {
  id: string;
  user_id: string;
  unavailable_date: string | null;
  reason: string;
  status: string;
  created_at: string;
  is_recurring: boolean;
  recurrence_type: string | null;
  approval_notes: string | null;
  reviewed_at: string | null;
  reviewer?: Pick<Profile, 'first_name' | 'last_name'> | null;
  leave_type: string | null;
  start_date: string | null;
  end_date: string | null;
  profiles: Profile;
}

interface RequestsProps {
  embedded?: boolean;
}

interface LeaveEvent {
  id: string;
  title: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  event_type: string;
}

function getLeaveStart(request: UnavailabilityRequest) {
  return request.leave_type === 'range'
    ? request.start_date
    : request.unavailable_date;
}

function getLeaveEnd(request: UnavailabilityRequest) {
  return request.leave_type === 'range'
    ? request.end_date || request.start_date
    : request.unavailable_date;
}

function formatLeaveDate(request: UnavailabilityRequest) {
  if (request.leave_type === 'range' && request.start_date && request.end_date) {
    const start = parseISO(request.start_date);
    const end = parseISO(request.end_date);
    if (format(start, 'MMM yyyy') === format(end, 'MMM yyyy')) {
      return `${format(start, 'MMM d')}–${format(end, 'd, yyyy')}`;
    }
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
  }
  return request.unavailable_date
    ? format(parseISO(request.unavailable_date), 'EEEE, MMM d, yyyy')
    : '—';
}

function getEventsDuringLeave(request: UnavailabilityRequest, events: LeaveEvent[]) {
  const start = getLeaveStart(request);
  const end = getLeaveEnd(request);
  return getLeavePlanningEvents(events, start, end);
}

function getApprovedLeaveConflicts(target: UnavailabilityRequest, approvedLeaves: UnavailabilityRequest[]) {
  const targetStart = getLeaveStart(target);
  const targetEnd = getLeaveEnd(target);
  if (!targetStart || !targetEnd) return [];

  return approvedLeaves.filter(approvedLeave => {
    if (approvedLeave.user_id === target.user_id) return false;
    const approvedStart = getLeaveStart(approvedLeave);
    const approvedEnd = getLeaveEnd(approvedLeave);
    return Boolean(approvedStart && approvedEnd && approvedStart <= targetEnd && targetStart <= approvedEnd);
  });
}

function groupApprovedLeavesByPeriod(approvedLeaves: UnavailabilityRequest[]) {
  const groups = new Map<string, UnavailabilityRequest[]>();

  approvedLeaves.forEach(request => {
    const start = getLeaveStart(request);
    const end = getLeaveEnd(request);
    const key = start && end ? `${start}:${end}` : request.id;
    const group = groups.get(key);
    if (group) group.push(request);
    else groups.set(key, [request]);
  });

  return [...groups.entries()].map(([key, requests]) => ({ key, requests }));
}

function LeaveConflictWarning({
  request,
  groupedRequests = [request],
  approvedLeaves,
  events,
  context,
  display = 'panel',
}: {
  request: UnavailabilityRequest;
  groupedRequests?: UnavailabilityRequest[];
  approvedLeaves: UnavailabilityRequest[];
  events: LeaveEvent[];
  context: 'pending' | 'approved';
  display?: 'panel' | 'badge';
}) {
  const [open, setOpen] = useState(false);
  const groupedUserIds = new Set(groupedRequests.map(groupedRequest => groupedRequest.user_id));
  const conflicts = groupedRequests
    .flatMap(groupedRequest => getApprovedLeaveConflicts(groupedRequest, approvedLeaves))
    .filter(conflict => !groupedUserIds.has(conflict.user_id))
    .filter((conflict, index, list) => list.findIndex(candidate => candidate.user_id === conflict.user_id) === index);
  const isSharedPeriod = groupedRequests.length > 1;
  if (!isSharedPeriod && conflicts.length === 0) return null;

  const names = (isSharedPeriod ? [...groupedRequests, ...conflicts] : conflicts)
    .map(conflict => `${conflict.profiles.first_name} ${conflict.profiles.last_name}`.trim())
    .filter(Boolean)
    .filter((name, index, list) => list.indexOf(name) === index);
  const visibleNames = names.slice(0, 2).join(' and ');
  const remainingCount = Math.max(0, names.length - 2);
  const scheduledEvents = getEventsDuringLeave(request, events);
  const eventTypes = [...new Set(scheduledEvents.map(event => event.event_type).filter(Boolean))];
  const includesRehearsal = eventTypes.some(eventType => eventType.toLowerCase().includes('rehearsal'));
  const conflictCount = isSharedPeriod ? names.length : conflicts.length;
  const subject = visibleNames || `${conflictCount} other team member${conflictCount === 1 ? '' : 's'}`;
  const conflictSummary = isSharedPeriod
    ? `${subject}${remainingCount > 0 ? ` and ${remainingCount} more` : ''} have approved leave covering the same ${getLeaveStart(request) === getLeaveEnd(request) ? 'date' : 'period'}.`
    : `${subject}${remainingCount > 0 ? ` and ${remainingCount} more` : ''} ${conflicts.length === 1 ? 'already has' : 'already have'} approved leave overlapping this ${context === 'pending' ? 'request' : 'leave'}.`;
  const suggestion = includesRehearsal
    ? `Consider moving the rehearsal if possible, or arrange coverage ${context === 'pending' ? 'before approving' : 'now'}.`
      : eventTypes.length > 0
      ? `Review coverage for ${eventTypes.join(' and ')}. If a related rehearsal can be moved, consider rescheduling it; otherwise arrange substitutes ${context === 'pending' ? 'before approving' : 'early'}.`
      : `Confirm team coverage ${context === 'pending' ? 'before approving another leave' : 'for all approved leaves'} in this period.`;

  if (display === 'badge') {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 text-[11px] font-bold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/[0.1] dark:text-amber-200 dark:hover:bg-amber-500/[0.16]"
          aria-haspopup="dialog"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Coverage warning</span>
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-200/80 px-1 text-[10px] text-amber-900 dark:bg-amber-400/20 dark:text-amber-100">{conflictCount}</span>
        </button>
        <Modal open={open} onClose={() => setOpen(false)} title="Coverage Warning" size="sm">
          <div className="space-y-3">
            <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/25 dark:bg-amber-500/[0.1]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-6 text-amber-950 dark:text-amber-100">{conflictSummary}</p>
                <p className="mt-2 text-sm leading-6 text-amber-900/75 dark:text-amber-100/70"><span className="font-bold">Plan ahead:</span> {suggestion}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-gray-800 dark:bg-white dark:text-gray-950 dark:hover:bg-gray-100"
            >
              Got it
            </button>
          </div>
        </Modal>
      </>
    );
  }

  return (
    <section className="border-t border-amber-200/80 bg-amber-50/75 px-5 py-3 dark:border-amber-500/20 dark:bg-amber-500/[0.08]" role="alert">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0">
          <p className="text-[11px] font-black uppercase tracking-[0.12em] text-amber-800 dark:text-amber-200">Coverage warning</p>
          <p className="mt-1 text-[11px] font-semibold leading-5 text-amber-900/80 dark:text-amber-100/70">{conflictSummary}</p>
          <p className="mt-1 text-[11px] leading-5 text-amber-800/75 dark:text-amber-200/60"><span className="font-bold">Plan ahead:</span> {suggestion}</p>
        </div>
      </div>
    </section>
  );
}

function EventScheduleDuringLeave({
  request,
  events,
  loadError,
  separated = true,
}: {
  request: UnavailabilityRequest;
  events: LeaveEvent[];
  loadError: boolean;
  separated?: boolean;
}) {
  const scheduledEvents = getEventsDuringLeave(request, events);
  const showEventDate = getLeaveStart(request) !== getLeaveEnd(request);
  const followingSunday = getFollowingSunday(getLeaveEnd(request));
  const hasRelatedSunday = scheduledEvents.some(event => event.event_date === followingSunday);

  return (
    <section className={`${separated ? 'border-t border-black/[0.06] dark:border-white/[0.07]' : ''} px-4 py-3`}>
      <div className="flex items-center gap-2">
        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
        <p className="flex-1 text-[10px] font-black uppercase tracking-[0.12em] text-sky-800 dark:text-sky-200">{hasRelatedSunday ? 'Events & Sunday coverage' : 'Events during this leave'}</p>
        {!loadError && scheduledEvents.length > 0 && (
          <span className="text-[10px] font-black text-sky-700 dark:text-sky-300">
            {scheduledEvents.length}
          </span>
        )}
      </div>

      <div className="pt-2.5">
        {loadError ? (
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Event schedule could not be loaded.</p>
        ) : scheduledEvents.length === 0 ? (
          <p className="text-[11px] font-semibold text-sky-800/65 dark:text-sky-200/50">No church events are scheduled during this leave.</p>
        ) : (
          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {scheduledEvents.map(event => {
              const time = event.start_time ? formatTime12Hour(event.start_time) : '';
              const isRelatedSunday = event.event_date === followingSunday;
              return (
                <div key={event.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-500/15">
                    <CalendarDays className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-gray-900 dark:text-white">{event.title}</p>
                      <p className="mt-0.5 text-[10px] font-semibold text-gray-500 dark:text-white/40">{event.event_type}</p>
                      {isRelatedSunday && <p className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Following Sunday · potentially affected</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      {(showEventDate || isRelatedSunday) && (
                        <p className="text-[10px] font-bold text-sky-700 dark:text-sky-300">{format(parseISO(event.event_date), 'EEE, MMM d')}</p>
                      )}
                      <p className={`${showEventDate ? 'mt-1' : 'mt-0.5'} text-[10px] font-semibold text-gray-500 dark:text-white/45`}>{time || 'Time TBA'}</p>
                    </div>
                  </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!loadError && hasRelatedSunday && <p className="mt-3 text-[11px] leading-relaxed text-sky-800/75 dark:text-sky-200/65">Confirm Sunday preparation and service coverage. Sunday is outside the requested leave dates; do not assume the member is unavailable.</p>}
      </div>
    </section>
  );
}

const historyPageSize = 25;
type QueueView = 'pending' | 'past' | 'history';
const outcomes: Record<string, string> = {
  approved: 'Approved',
  rejected: 'Denied',
  resolved_in_person: 'Resolved in person',
};

function LeaveHistory({ revision }: { revision: number }) {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<UnavailabilityRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const offset = page * historyPageSize;
    setFailed(false);
    setRows(null);
    void supabase.from('user_availability')
      .select('id, status, reason, leave_type, unavailable_date, start_date, end_date, reviewed_at, profiles!user_availability_user_id_fkey(first_name,last_name), reviewer:profiles!user_availability_approved_by_fkey(first_name,last_name)')
      .or(leaveTypesFilter)
      .in('status', ['approved', 'rejected', 'resolved_in_person'])
      .order('reviewed_at', { ascending: false, nullsFirst: false })
      .order('id')
      .range(offset, offset + historyPageSize)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setFailed(true);
        else setRows((data || []) as unknown as UnavailabilityRequest[]);
      });
    return () => { active = false; };
  }, [page, revision]);

  if (failed) return <p role="alert">Could not load history. Refresh the queue to try again.</p>;
  if (!rows) return <p role="status" className="text-sm">Loading history…</p>;
  return <section aria-label="Leave history" className="space-y-3">
    {!rows.length && <p className="py-6 text-center text-sm">No reviewed requests yet.</p>}
    <div className="divide-y divide-gray-200 overflow-hidden rounded-2xl bg-white dark:divide-white/10 dark:bg-white/[0.055]">
      {rows.slice(0, historyPageSize).map(row => (
        <article key={row.id} className="grid items-center gap-2 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_170px_minmax(0,0.75fr)] lg:gap-5">
          <div className="min-w-0">
            <h3 className="text-sm font-bold">{row.profiles?.first_name || 'Member'} {row.profiles?.last_name}</h3>
            <p className="mt-1 text-sm text-gray-600 dark:text-white/70">{formatLeaveDate(row)}</p>
            {row.reason && <details className="mt-1 text-xs text-gray-600 dark:text-white/65">
              <summary className="cursor-pointer py-1 font-semibold">Reason</summary>
              <p className="break-words py-1 leading-5">{row.reason}</p>
            </details>}
          </div>
          <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${row.status === 'approved'
            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300'
            : row.status === 'rejected' ? 'bg-red-50 text-red-800 dark:bg-red-400/10 dark:text-red-300'
              : 'bg-sky-50 text-sky-800 dark:bg-sky-400/10 dark:text-sky-300'}`}>{outcomes[row.status]}</span>
          <div className="text-xs leading-5 text-gray-600 dark:text-white/70">
            <p>{row.reviewer ? `Reviewed by ${row.reviewer.first_name} ${row.reviewer.last_name}` : 'Reviewer not recorded'}</p>
            {row.reviewed_at && <time dateTime={row.reviewed_at}>{format(parseISO(row.reviewed_at), "MMM d, yyyy 'at' h:mm a")}</time>}
          </div>
        </article>
      ))}
    </div>
    {(page > 0 || rows.length > historyPageSize) && <div className="flex items-center justify-between">
      <button type="button" className="btn-secondary" disabled={!page} onClick={() => setPage(page - 1)}>Newer</button>
      <button type="button" className="btn-secondary" disabled={rows.length <= historyPageSize} onClick={() => setPage(page + 1)}>Older</button>
    </div>}
  </section>;
}

export function Requests({ embedded }: RequestsProps = {}) {
  const { canApproveLeave, user, profile } = useAuth();
  return <LeaveQueue key={`${user?.id}:${profile?.org_id}:${canApproveLeave}`} embedded={embedded} />;
}

function LeaveQueue({ embedded }: RequestsProps) {
  const { canApproveLeave } = useAuth();
  const { toast } = useToast();
  const [pending, setRequests] = useState<UnavailabilityRequest[]>([]);
  const [view, setView] = useState<QueueView>('pending');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const requestSequence = useRef({ value: 0 });
  const today = churchToday();
  const requests = pending.filter(row => !isPastLeave(row, today));
  const past = pending.filter(row => isPastLeave(row, today));
  const [approvedUpcoming, setApprovedUpcoming] = useState<UnavailabilityRequest[]>([]);
  const [leaveEvents, setLeaveEvents] = useState<LeaveEvent[]>([]);
  const [eventScheduleError, setEventScheduleError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [approvalModal, setApprovalModal] = useState<{ request: UnavailabilityRequest; approved: boolean } | null>(null);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchRequests = useCallback(async () => {
    if (!canApproveLeave) { setLoading(false); return; }
    const sequence = ++requestSequence.current.value;
    const today = churchToday();
    const [pendingResult, approvedResult, eventsResult] = await Promise.all([
      supabase
        .from('user_availability')
        .select('*, profiles!user_availability_user_id_fkey(first_name,last_name,avatar_url,nickname)')
        .eq('status', 'pending')
        .or(leaveTypesFilter)
        .order('created_at', { ascending: true }),
      supabase
        .from('user_availability')
        .select('*, profiles!user_availability_user_id_fkey(first_name,last_name,avatar_url,nickname)')
        .eq('status', 'approved')
        .or(leaveTypesFilter)
        .or(`unavailable_date.gte.${today},end_date.gte.${today}`),
      supabase
        .from('events')
        .select('id,title,event_date,start_time,end_time,event_type')
        .gte('event_date', today)
        .order('event_date', { ascending: true }),
    ]);

    if (sequence !== requestSequence.current.value) return;
    setLoadFailed(Boolean(pendingResult.error || approvedResult.error));
    setRevision(previous => previous + 1);
    if (pendingResult.error) {
      console.error('Error fetching requests:', pendingResult.error);
    }
    if (approvedResult.error) {
      console.error('Error fetching approved upcoming leave:', approvedResult.error);
    }
    if (eventsResult.error) console.error('Error fetching events for leave planning:', eventsResult.error);

    setRequests((pendingResult.data || []) as UnavailabilityRequest[]);
    setApprovedUpcoming(((approvedResult.data || []) as UnavailabilityRequest[]).sort((a, b) => {
      const aDate = a.leave_type === 'range' ? a.start_date : a.unavailable_date;
      const bDate = b.leave_type === 'range' ? b.start_date : b.unavailable_date;
      return String(aDate || '').localeCompare(String(bDate || ''));
    }));

    const events = (eventsResult.data || []) as LeaveEvent[];
    setLeaveEvents(events);
    setEventScheduleError(Boolean(eventsResult.error));
    setLoading(false);
  }, [canApproveLeave]);

  useEffect(() => {
    void fetchRequests();
    if (!canApproveLeave) return;
    const sequence = requestSequence.current;
    const refresh = () => { if (document.visibilityState === 'visible') void fetchRequests(); };
    document.addEventListener('visibilitychange', refresh);
    const channel = supabase
      .channel('user_availability_changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_availability' }, fetchRequests)
      .subscribe();

    return () => {
      sequence.value++;
      document.removeEventListener('visibilitychange', refresh);
      void supabase.removeChannel(channel);
    };
  }, [canApproveLeave, fetchRequests]);

  // Keep an open queue current across midnight in the church time zone.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (churchToday() !== today) void fetchRequests();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [today, fetchRequests]);

  const resolvePast = async (id: string) => {
    if (saving || confirming !== id) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('resolve_past_leave', { p_request_id: id });
      if (error) throw error;
      if (!data) {
        toast('error', 'This request changed or is no longer eligible. Check the refreshed queue.');
      } else {
        setRequests(rows => rows.filter(row => row.id !== id));
        toast('success', 'Resolved in person and saved to History.');
        dispatchBadgeCountsRefresh();
      }
      setConfirming(null);
      void fetchRequests();
    } catch {
      toast('error', 'Could not confirm the resolution. Refresh the queue before trying again.');
    } finally {
      setSaving(false);
    }
  };

  const openApprovalModal = (request: UnavailabilityRequest, approved: boolean) => {
    setApprovalNotes('');
    setApprovalModal({ request, approved });
  };

  const handleApproval = async () => {
    if (!approvalModal || saving) return;
    if (isPastLeave(approvalModal.request)) {
      setApprovalModal(null);
      setView('past');
      toast('error', 'These dates have passed. Check Past Requests.');
      void fetchRequests();
      return;
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setSaving(true);
    const { data, error } = await supabase
      .from('user_availability')
      .update({
        status: approvalModal.approved ? 'approved' : 'rejected',
        approved_by: user.id,
        reviewed_at: new Date().toISOString(),
        approval_notes: approvalNotes || null,
      })
      .eq('id', approvalModal.request.id)
      .eq('status', 'pending')
      .or(leaveTypesFilter)
      .select('id').maybeSingle();

    if (error || !data) {
      toast('error', error ? 'Failed to update request' : 'Request already reviewed. Refresh the queue.');
      void fetchRequests();
      setSaving(false);
      return;
    }

    toast('success', approvalModal.approved ? 'Request approved' : 'Request denied');
    setSaving(false);
    setApprovalModal(null);
    dispatchBadgeCountsRefresh();
    fetchRequests();
  };

  if (loading) return <PageLoader />;

  if (!canApproveLeave) {
    return (
      <div className={embedded ? '' : 'page-container page-bottom-pad'}>
        <div className={embedded ? '' : 'relative max-w-2xl lg:max-w-6xl xl:max-w-[1560px] mx-auto pt-4 sm:pt-5 pb-6 px-4 sm:px-6 lg:px-8'}>
          <div className="rounded-3xl border border-gray-200/80 dark:border-white/[0.06] bg-white dark:bg-white/[0.025] p-12 text-center" style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 6px 20px -12px rgba(15,23,42,0.10)' }}>
            <div
              className="relative h-14 w-14 rounded-2xl flex items-center justify-center mx-auto mb-4"
              style={{ background: 'linear-gradient(145deg, #94a3b8, #64748b)', boxShadow: '0 4px 14px rgba(100,116,139,0.25)' }}
            >
              <Shield className="h-6 w-6 text-white" />
            </div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white" style={{ letterSpacing: '-0.02em' }}>Access Restricted</h2>
            <p className="text-sm text-gray-500 dark:text-white/45 mt-1">Only authorized leaders can manage leave requests.</p>
          </div>
        </div>
      </div>
    );
  }

  const approvedLeaveGroups = groupApprovedLeavesByPeriod(approvedUpcoming);

  const content = (
    <>
    <div className={embedded ? 'desktop-leave-directory space-y-5' : 'desktop-leave-directory space-y-5 sm:space-y-6'}>
        {!embedded && (
          <LeadershipHeroCard
            tone="amber"
            icon={ClipboardCheck}
            eyebrow="Leadership"
            title="Leave Requests"
            description="Review upcoming leave, close past requests and check previous decisions."
            action={(
              <button
                onClick={fetchRequests}
                className="inline-flex items-center justify-center h-11 w-11 rounded-full text-gray-600 dark:text-white/55 bg-white/78 dark:bg-white/[0.05] border border-black/[0.06] dark:border-white/[0.08] hover:bg-white dark:hover:bg-white/[0.08] active:scale-[0.95] transition-colors shrink-0"
                title="Refresh"
                aria-label="Refresh leave requests"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
          />
        )}
        {embedded && (
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Leave Requests</h2>
            <button
              onClick={fetchRequests}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-black/[0.06] bg-white/70 text-gray-500 transition-colors hover:bg-white active:scale-[0.95] dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/45 dark:hover:bg-white/[0.07]"
              title="Refresh"
              aria-label="Refresh leave requests"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        )}

        <div role="group" aria-label="Leave queue filters" className="grid grid-cols-[1fr_1fr_auto] items-center gap-1.5 sm:flex sm:gap-2">
          {([
            ['pending', 'Pending Review', requests.length],
            ['past', 'Past Requests', past.length],
            ['history', 'History', null],
          ] as const).map(([key, label, count]) => (
            <button type="button" key={key} aria-pressed={view === key} disabled={saving}
              aria-label={count === null ? label : label + ' ' + count}
              onClick={() => { setView(key); setConfirming(null); }}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-semibold sm:px-4 sm:text-sm ${view === key
                ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-white/[0.13]'}`}>
              <span className="sm:hidden">{key === 'pending' ? 'Pending' : key === 'past' ? 'Past' : label}</span>
              <span className="hidden sm:inline">{label}</span>
              {count !== null && <span className="tabular-nums">{count}</span>}
            </button>
          ))}
        </div>
        {view === 'history' ? <LeaveHistory revision={revision} /> : loadFailed ? (
          <p role="alert" className="text-sm">Could not load leave requests. <button className="font-semibold underline" onClick={fetchRequests}>Try again</button></p>
        ) : view === 'past' ? (
          <section aria-label="Past requests" className="space-y-3">
            {past.length === 0 ? <p className="py-8 text-center text-sm text-gray-600 dark:text-white/70">No past requests to resolve.</p> : (
              <p className="text-sm leading-5 text-gray-600 dark:text-white/70">These dates have passed. Only mark a request as resolved if leadership handled it in person.</p>
            )}
            {past.map(row => (
              <article key={row.id} className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.055] sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <Avatar src={row.profiles?.avatar_url} firstName={row.profiles?.first_name || 'Member'} lastName={row.profiles?.last_name} size="md" className="shrink-0" />
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-bold">{row.profiles?.first_name || 'Member'} {row.profiles?.last_name}</h3>
                      <p className="text-sm font-semibold">{formatLeaveDate(row)}</p>
                      {row.reason && <p className="max-w-2xl break-words text-sm leading-5 text-gray-600 dark:text-white/70">{row.reason}</p>}
                      <p className="pt-1 text-xs text-gray-500 dark:text-white/55">Submitted {format(parseISO(row.created_at), "MMM d, yyyy 'at' h:mm a")}</p>
                    </div>
                  </div>
                  {confirming !== row.id && <button type="button" className="btn-secondary min-h-11 shrink-0" disabled={saving} onClick={() => setConfirming(row.id)}>
                    <Check className="h-4 w-4" /> Mark as Resolved
                  </button>}
                </div>
                {confirming === row.id && (
                  <div className="mt-4 flex flex-col gap-3 border-t border-gray-200 pt-4 dark:border-white/10 lg:flex-row lg:items-center">
                    <p role="status" className="flex-1 text-sm leading-5">Confirm this was handled in person. History will show your name and the time. No notification will be sent.</p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button type="button" disabled={saving} className="btn-secondary min-h-11" onClick={() => setConfirming(null)}>Cancel</button>
                      <button type="button" disabled={saving} className="btn-primary min-h-11" onClick={() => resolvePast(row.id)}>{saving ? 'Saving…' : 'Confirm resolution'}</button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </section>
        ) : requests.length === 0 ? (
          <motion.div
            initial={isDesktopLayout() ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-3xl bg-white dark:bg-white/[0.025] border border-gray-200/80 dark:border-white/[0.06] p-12 text-center"
            style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 6px 20px -12px rgba(15,23,42,0.10)' }}
          >
            <div
              className="relative h-14 w-14 rounded-2xl flex items-center justify-center mx-auto mb-4"
              style={{ background: 'linear-gradient(145deg,#16a34a,#15803d)', boxShadow: '0 4px 14px rgba(22,163,74,0.3)' }}
            >
              <Check className="h-6 w-6 text-white" />
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white" style={{ letterSpacing: '-0.02em' }}>All Caught Up</h2>
            <p className="text-sm text-gray-400 dark:text-white/40 mt-1">No current or upcoming requests to review.</p>
          </motion.div>
        ) : (
          <motion.div
            initial={isDesktopLayout() ? false : "hidden"}
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
            className="space-y-2.5"
          >
            {requests.map((request) => (
              <motion.div
                key={request.id}
                variants={{ hidden: { opacity: 0, y: 10, filter: 'blur(4px)' }, show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] } } }}
                className="relative rounded-3xl overflow-hidden bg-white dark:bg-white/[0.025] border border-gray-200/80 dark:border-white/[0.06] transition-all duration-200"
                style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 6px 20px -12px rgba(15,23,42,0.10)' }}
              >
                <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-black/[0.06] dark:via-white/[0.12] to-transparent" />

                <div className="grid lg:grid-cols-[minmax(0,1.1fr)_minmax(290px,0.75fr)_minmax(190px,0.45fr)]">
                  <div className="relative flex items-start gap-3.5 px-5 py-4">
                    <Avatar src={request.profiles.avatar_url} firstName={request.profiles.first_name} lastName={request.profiles.last_name} size="md" className="shrink-0 mt-0.5 ring-1 ring-black/[0.06] dark:ring-white/[0.08]" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start gap-2 flex-wrap">
                        <p className="text-[14px] font-bold text-gray-900 dark:text-white" style={{ letterSpacing: '-0.015em' }}>
                          {request.profiles.first_name} {request.profiles.last_name}
                        </p>
                        {request.is_recurring && request.recurrence_type && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/[0.12] text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/25">
                            Recurring: {request.recurrence_type}
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-gray-700 dark:text-white/65 mt-1 font-medium">
                        Unavailable <span className="font-bold text-gray-900 dark:text-white">{formatLeaveDate(request)}</span>
                      </p>
                      {request.reason && (
                        <div className="mt-2.5 px-3 py-2.5 rounded-2xl bg-gray-50 dark:bg-white/[0.03] border border-black/[0.05] dark:border-white/[0.06]">
                          <p className="text-[12px] text-gray-600 dark:text-white/55 leading-relaxed">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-white/30 block mb-1">Reason</span>
                            {request.reason}
                          </p>
                        </div>
                      )}
                      <p className="text-[11px] font-mono text-gray-400 dark:text-white/30 mt-2 tracking-wide">
                        Submitted {format(parseISO(request.created_at), "MMM d 'at' h:mm a")}
                      </p>
                    </div>
                  </div>
                  <div className="border-t border-black/[0.06] dark:border-white/[0.07] lg:border-l lg:border-t-0">
                    <EventScheduleDuringLeave
                      request={request}
                      events={leaveEvents}
                      loadError={eventScheduleError}
                      separated={false}
                    />
                  </div>
                  <div className="flex flex-col justify-center gap-2 border-t border-black/[0.06] p-4 dark:border-white/[0.07] lg:border-l lg:border-t-0">
                    <LeaveConflictWarning
                      request={request}
                      approvedLeaves={approvedUpcoming}
                      events={leaveEvents}
                      context="pending"
                      display="badge"
                    />
                    <div className="flex gap-2 lg:flex-col">
                      <button aria-haspopup="dialog"
                        onClick={() => openApprovalModal(request, false)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-[12px] font-semibold text-red-700 transition-colors hover:bg-red-100 active:scale-[0.97] dark:border-red-500/25 dark:bg-red-500/[0.12] dark:text-red-300 dark:hover:bg-red-500/[0.18]"
                      >
                        <X className="h-3.5 w-3.5" /> Deny
                      </button>
                      <button aria-haspopup="dialog"
                        onClick={() => openApprovalModal(request, true)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold text-white transition-all active:scale-[0.97]"
                        style={{ background: 'linear-gradient(135deg,#16a34a,#15803d)', boxShadow: '0 3px 10px rgba(22,163,74,0.3)' }}
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}

        {!embedded && !loadFailed && view === 'pending' && (
          <section className="pt-2 sm:pt-3">
            <div className="mb-3 flex items-end justify-between gap-3 px-1">
              <div>
                <p className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <CalendarDays className="h-4 w-4 text-emerald-500" />
                  Approved Upcoming Leaves
                </p>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-white/40">Review upcoming absences and overlapping leave dates.</p>
              </div>
              <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 px-2 text-xs font-bold text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/[0.12] dark:text-emerald-300">
                {approvedUpcoming.length}
              </span>
            </div>

            {approvedUpcoming.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-200 px-4 py-6 text-center dark:border-white/[0.08]">
                <p className="text-sm font-semibold text-gray-700 dark:text-white/65">No approved upcoming leave</p>
                <p className="mt-1 text-xs text-gray-500 dark:text-white/35">Approved requests will appear here.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {approvedLeaveGroups.map(group => {
                  const request = group.requests[0];
                  const isSharedPeriod = group.requests.length > 1;
                  return (
                    <div
                      key={group.key}
                      className={`overflow-hidden rounded-2xl border bg-white shadow-[0_8px_24px_-16px_rgba(15,23,42,0.35)] dark:bg-[#111418] dark:shadow-[0_12px_32px_-18px_rgba(0,0,0,0.9)] ${isSharedPeriod ? 'border-amber-300/80 dark:border-amber-400/35' : 'border-gray-300/90 dark:border-white/[0.14]'}`}
                    >
                      <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${isSharedPeriod ? 'border-amber-200/80 bg-amber-50/55 dark:border-amber-400/25 dark:bg-amber-500/[0.06]' : 'border-gray-200/90 bg-gray-50 dark:border-white/[0.1] dark:bg-white/[0.045]'}`}>
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-500/[0.14]">
                            <CalendarDays className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-black tracking-[-0.01em] text-gray-950 dark:text-white sm:text-base">{formatLeaveDate(request)}</p>
                            <p className="mt-0.5 text-[11px] font-semibold text-gray-500 dark:text-white/45">{isSharedPeriod ? 'Shared leave coverage' : 'Leave coverage'}</p>
                          </div>
                        </div>
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${isSharedPeriod ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/[0.12] dark:text-amber-200' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/[0.12] dark:text-emerald-300'}`}>
                          {group.requests.length} {group.requests.length === 1 ? 'member' : 'members'} away
                        </span>
                      </div>
                      <div className={`grid divide-y divide-black/[0.05] dark:divide-white/[0.06] ${isSharedPeriod ? 'sm:grid-cols-2 sm:divide-x sm:divide-y-0' : ''}`}>
                        {group.requests.map(groupedRequest => (
                          <div key={groupedRequest.id} className="flex items-start gap-3 px-4 py-3">
                            <Avatar src={groupedRequest.profiles.avatar_url} firstName={groupedRequest.profiles.first_name} lastName={groupedRequest.profiles.last_name} size="sm" className="ring-1 ring-black/[0.06] dark:ring-white/[0.08]" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <p className="truncate text-sm font-bold text-gray-900 dark:text-white">{groupedRequest.profiles.first_name} {groupedRequest.profiles.last_name}</p>
                                <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-500/[0.12] dark:text-emerald-300">Approved</span>
                              </div>
                              {groupedRequest.reason && <p className="mt-1 line-clamp-2 text-xs leading-5 text-gray-500 dark:text-white/40">{groupedRequest.reason}</p>}
                            </div>
                          </div>
                        ))}
                      </div>
                      <EventScheduleDuringLeave
                        request={request}
                        events={leaveEvents}
                        loadError={eventScheduleError}
                      />
                      <LeaveConflictWarning
                        request={request}
                        groupedRequests={group.requests}
                        approvedLeaves={approvedUpcoming}
                        events={leaveEvents}
                        context="approved"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      <Modal
        open={!!approvalModal}
        onClose={() => setApprovalModal(null)}
        title={approvalModal?.approved ? 'Approve Request' : 'Deny Request'}
        size="sm"
      >
        {approvalModal && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {approvalModal.approved ? 'Approving' : 'Denying'} leave request for{' '}
              <span className="font-medium text-gray-900 dark:text-white">
                {approvalModal.request.profiles.first_name} {approvalModal.request.profiles.last_name}
              </span>{' '}
              on {
                approvalModal.request.leave_type === 'range' && approvalModal.request.start_date && approvalModal.request.end_date
                  ? `${format(parseISO(approvalModal.request.start_date), 'MMM d')} – ${format(parseISO(approvalModal.request.end_date), 'MMM d, yyyy')}`
                  : approvalModal.request.unavailable_date
                    ? format(parseISO(approvalModal.request.unavailable_date), 'MMM d, yyyy')
                    : '—'
              }.
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                <span className="flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Note to member (optional)
                </span>
              </label>
              <textarea
                value={approvalNotes}
                onChange={e => setApprovalNotes(e.target.value)}
                className="input-field min-h-[72px] resize-none"
                placeholder={approvalModal.approved ? 'e.g., Thank you for letting us know.' : 'e.g., We need you for this service.'}
                autoFocus
              />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
              <button onClick={() => setApprovalModal(null)} className="btn-secondary min-h-11 justify-center">Cancel</button>
              <button
                onClick={handleApproval}
                disabled={saving}
                className={`btn-primary min-h-11 justify-center ${approvalModal.approved ? '' : 'bg-red-600 hover:bg-red-700 ring-red-300'}`}
              >
                {saving ? 'Saving...' : approvalModal.approved ? 'Approve' : 'Deny'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );

  if (embedded) return content;

  return (
    <div className="page-container page-bottom-pad">
      <div className="app-content-shell relative pb-6 pt-4 sm:pt-5">
        {content}
      </div>
    </div>
  );
}
