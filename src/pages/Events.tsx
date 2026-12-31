import { useDesktopListScroll, useDesktopListState } from '../hooks/useDesktopListState';
import { Capacitor } from '@capacitor/core';
import { PhoneToolbar } from '../components/PhoneToolbar';
import { usePhoneLayout, isDesktopLayout } from '../hooks/usePhoneLayout';
import { rememberGlassOrigin } from '../hooks/useGlassOrigin';
import { isSetlistMeaningfullyCreated } from '../lib/setlistPersistence';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SetlistRequiredToggle } from '../components/SetlistRequiredToggle';
import { InactiveEventAssignmentCard } from '../components/InactiveEventAssignmentCard';
import { useEventAssignmentIssues } from '../hooks/useEventAssignmentIssues';
import type { groupInactiveAssignments } from '../lib/inactiveAssignments';
import type { DeclinedAssignmentGroups, DeclinedMember } from '../lib/declinedAssignments';
import { useLocation, useNavigate } from 'react-router-dom';
import { format, parseISO, startOfDay, differenceInDays, eachDayOfInterval } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { motion, useReducedMotion } from 'framer-motion';
import { PublicSchedule } from '../components/PublicSchedule';
import { Globe2, Calendar, Plus, Search, Users, Trash2, CalendarOff, AlertCircle, Clock, Timer, X, PartyPopper, Heart, Sparkles, List, CheckCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { peekListSnapshot, readDeviceSnapshot, writeDeviceSnapshot, invalidateDeviceSnapshots } from '../lib/deviceCache';
import { prefetchEventDetails } from '../lib/prefetchEventDetails';
import { usesSessionLists } from '../lib/nativePlatform';
import { useToast } from '../contexts/ToastContext';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { DatePicker } from '../components/DatePicker';
import { TimePicker } from '../components/TimePicker';
import { EventsSkeleton } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import { formatTime12Hour } from '../lib/timeFormat';
import { withRequestTimeout } from '../lib/requestTimeout';
import { describeSetlistReviewAge, isSetlistPendingProcess } from '../lib/setlistReviewAge';
import { linkEventCards, shouldReplaceSetlistInfo, type EventCards, type UpcomingPreview,
  type EventSongArtwork, type ArtworkSongRecord, type SetlistInfo } from '../lib/eventCardPreview';
import { EventArtwork } from '../components/EventArtwork';
import { EventTypeLabel } from '../components/EventTypeLabel';
import { EventDateChip } from '../components/EventDateChip';
import { EventLifecycleActionModal, type EventActionAnchorRect, type EventLifecycleDialogMode } from '../components/EventLifecycleActionModal';
import { CalendarGrid } from '../components/CalendarGrid';
import { DesktopPageHeading } from '../components/DesktopPageHeading';
import type { Event } from '../types';
import { hasArtworkArtist } from '../lib/songArtworkEligibility';
import { hasEventScheduleEnded, isEventCompleted } from '../lib/eventLifecycle';
import { hasEventLifecycleAccess } from '../lib/eventLifecycleAccess';
import { loadSyncedPreference, saveSyncedPreference } from '../lib/syncedPreferences';
import { calculatePolicyProposalDueDate, DEFAULT_EVENT_TEMPLATE_POLICIES, eventTemplateFor, normalizeEventTemplatePolicies, type EventTemplatePolicies } from '../lib/eventPolicy';
import { scheduleSearch } from '../lib/scheduleSearch';
import { getEventListItems, splitEventList } from '../lib/eventChronology';
import { getOutMemberIdsForDate, type MemberAvailabilityWindow } from '../lib/memberAvailability';
import { isParticipantRole } from '../lib/eventAssignmentRoles';

interface AssignmentRow { user_id: string; role_id: string; }
const ALL_MEMBERS_USER_ID = '__all_active_members__';
interface CalendarEntry { type: 'birthday' | 'leave'; date: string; name: string; reason?: string; status?: string; userId?: string; }
interface RelatedProfile {
  first_name?: string | null;
  last_name?: string | null;
  gender?: string | null;
}
interface EventMemberSummary { id: string; first_name: string; last_name: string; gender?: string | null; }
interface LinkedAssignmentRow {
  user_id: string;
  role_id: string;
  roles?: {
    name?: string;
    is_leadership?: boolean;
  } | null;
}
interface EventFormState {
  setlist_required: boolean;
  title: string;
  event_date: string;
  start_time: string;
  end_time: string;
  event_type: string;
  description: string;
  song_leader_id: string;
  linked_event_id: string;
}

function emptyListResponse() {
  return { data: [], error: null, count: null, status: 200, statusText: 'OK' };
}

function getRelatedProfile(profile: RelatedProfile | RelatedProfile[] | null | undefined) {
  return Array.isArray(profile) ? profile[0] : profile;
}

const fadeUp = (delay = 0) => isDesktopLayout() ? {} : ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.42, delay, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
});

const publicArtworkCache = new Map<string, string | null>();

function getYouTubeThumbnailUrl(url?: string | null) {
  if (!url) return null;

  const trimmed = url.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /youtube\.com\/.*[?&]v=([A-Za-z0-9_-]{11})/,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match?.[1]) return `https://i.ytimg.com/vi/${match[1]}/hq720.jpg`;
  }

  return null;
}

function normalizeArtworkUrl(url?: string | null) {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\./, '/300x300bb.');
}

function getEventArtworkSong(song: EventSongArtwork) {
  if (!song.songs) return null;
  return Array.isArray(song.songs) ? song.songs[0] || null : song.songs;
}

function hydrateEventArtworkSongs(setlistSongs: EventSongArtwork[] | null | undefined, songsById: Map<string, ArtworkSongRecord>) {
  return (setlistSongs || []).map((song) => {
    if (getEventArtworkSong(song) || !song.song_id) return song;
    const fallbackSong = songsById.get(song.song_id);
    return fallbackSong ? { ...song, songs: fallbackSong } : song;
  });
}

async function fetchPublicSongArtwork(song: EventSongArtwork) {
  const nestedSong = getEventArtworkSong(song);
  if (!hasArtworkArtist(nestedSong?.artist)) return null;
  const searchTerm = [nestedSong?.title?.trim(), nestedSong?.artist?.trim()].filter(Boolean).join(' ');
  if (!searchTerm) return null;

  const cacheKey = searchTerm.toLowerCase();
  if (publicArtworkCache.has(cacheKey)) return publicArtworkCache.get(cacheKey) || null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1800);

  try {
    const deezerParams = new URLSearchParams({ q: searchTerm, limit: '1' });
    const deezerResponse = await fetch(`https://api.deezer.com/search?${deezerParams.toString()}`, {
      signal: controller.signal,
    });
    if (deezerResponse.ok) {
      const deezerData = await deezerResponse.json() as {
        data?: Array<{ album?: { cover_big?: string; cover_medium?: string; cover_xl?: string } }>;
      };
      const deezerArtwork = deezerData.data?.[0]?.album?.cover_big || deezerData.data?.[0]?.album?.cover_medium || deezerData.data?.[0]?.album?.cover_xl;
      if (deezerArtwork) {
        publicArtworkCache.set(cacheKey, deezerArtwork);
        return deezerArtwork;
      }
    }

    const iTunesParams = new URLSearchParams({
      term: searchTerm,
      entity: 'song',
      media: 'music',
      limit: '1',
    });
    const iTunesResponse = await fetch(`https://itunes.apple.com/search?${iTunesParams.toString()}`, {
      signal: controller.signal,
    });
    if (!iTunesResponse.ok) {
      publicArtworkCache.set(cacheKey, null);
      return null;
    }
    const iTunesData = await iTunesResponse.json() as { results?: Array<{ artworkUrl100?: string; artworkUrl60?: string }> };
    const artworkUrl = normalizeArtworkUrl(iTunesData.results?.[0]?.artworkUrl100 || iTunesData.results?.[0]?.artworkUrl60);
    publicArtworkCache.set(cacheKey, artworkUrl);
    return artworkUrl;
  } catch {
    publicArtworkCache.set(cacheKey, null);
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function getEventSongArtworkUrls(setlistSongs?: EventSongArtwork[] | null) {
  if (!setlistSongs?.length) return [];

  const seen = new Set<string>();
  const orderedSongs = setlistSongs
    .slice()
    .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
    .filter(song => hasArtworkArtist(getEventArtworkSong(song)?.artist))
    .slice(0, 4);

  const artworkUrls = orderedSongs
    .map(song => getYouTubeThumbnailUrl(song.youtube_url || getEventArtworkSong(song)?.youtube_url))
    .filter((url): url is string => {
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    });

  // EventArtwork fills missing tiles on mounted cards. Avoid blocking the list
  // on external artwork requests for every set, including hidden past events.
  if (usesSessionLists() || artworkUrls.length >= 4) return artworkUrls;

  const publicUrls = await Promise.all(orderedSongs.map(fetchPublicSongArtwork));
  publicUrls.forEach((url) => {
    if (url && !seen.has(url)) {
      seen.add(url);
      artworkUrls.push(url);
    }
  });

  return artworkUrls.slice(0, 4);
}

const gatheringPhotos: Record<string, string> = {
  'Sunday Service': 'congregation-small',
  'Prayer Meeting': 'praying',
  'LGTF (Midweek)': 'singing',
  Rehearsal: 'production',
  Rehearsals: 'production',
  'Revamp Session': 'musicians',
};

function EmptyEventArtwork({ type, className }: { type: string; className: string }) {
  const [failed, setFailed] = useState(false);
  const photo = Object.prototype.hasOwnProperty.call(gatheringPhotos, type) ? gatheringPhotos[type] : null;
  return photo && !failed ? (
    <img alt="" className={'object-cover ' + className} src={'/worship/' + photo + '.webp'}
      loading="lazy" decoding="async" onError={() => setFailed(true)} />
  ) : <EventArtwork eventType={type} className={className} />;
}

function PendingSetlistRibbon({ pendingDays, compact = false }: { pendingDays: number; compact?: boolean }) {
  return (
    <span className={`pointer-events-none absolute z-10 inline-flex items-center justify-center gap-0.5 bg-amber-400 font-black text-black shadow-[0_3px_10px_rgba(0,0,0,0.35)] ${compact ? 'left-[-1rem] top-[1.125rem] w-[5.5rem] -rotate-45 py-[3px] text-[9px] tracking-[-0.02em]' : 'left-[-2.15rem] top-[1.05rem] w-[7.5rem] -rotate-45 py-1 text-[9px] tracking-[0.01em]'}`}>
      <Timer className="h-2.5 w-2.5" />
      Pending {pendingDays}d
    </span>
  );
}

function formatSongLeaderName(profile: RelatedProfile) {
  const firstName = profile.first_name?.trim();
  const lastName = profile.last_name?.trim();
  if (!firstName && !lastName) return '';

  const prefix = profile.gender === 'male' ? 'Bro.' : profile.gender === 'female' ? 'Sis.' : '';
  const name = [firstName, lastName].filter(Boolean).join(' ');
  return prefix ? `${prefix} ${name}` : name;
}

type InactiveAssignmentGroups = ReturnType<typeof groupInactiveAssignments>;
type AvailabilityState = 'ready' | 'loading' | 'unavailable';

function EventCard({ event, calendarEntries, songLeaderMap, setlistInfoMap, onEventClick, onLifecycleChange, isPast, inactiveMembers, declinedMembers = [], availabilityState = 'ready', artworkClassName = 'h-16 w-16', variant = 'list' }: {
  event: Event; calendarEntries: CalendarEntry[]; songLeaderMap?: Record<string, string>; setlistInfoMap?: Record<string, SetlistInfo>; onEventClick: (id: string) => void; onLifecycleChange?: (event: Event) => void; isPast?: boolean; inactiveMembers?: { id: string; name: string }[]; artworkClassName?: string; variant?: 'list' | 'featured' | 'directory';
  declinedMembers?: DeclinedMember[]; availabilityState?: AvailabilityState;
}) {
  const dimPastEvent = Boolean(isPast) && Capacitor.getPlatform() === 'android';
  const { user, profile, isOrgAdmin, isAdmin, offlineMode, isViewingAsMember, isViewingAsSongLeader } = useAuth();
  const { toast } = useToast();
  const [lifecycleDialogMode, setLifecycleDialogMode] = useState<EventLifecycleDialogMode | null>(null);
  const [lifecycleAnchorRect, setLifecycleAnchorRect] = useState<EventActionAnchorRect | null>(null);
  const [savingLifecycle, setSavingLifecycle] = useState(false);
  const [leaveReasonsOpen, setLeaveReasonsOpen] = useState(false);
  const eventButtonRef = useRef<HTMLButtonElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const dayEntries = calendarEntries.filter(e => e.date === event.event_date && e.type === 'leave');
  const songLeader = songLeaderMap?.[event.id];
  const showType = event.event_type && (songLeader || event.title.trim().toLowerCase() !== event.event_type.trim().toLowerCase());
  const start = formatTime12Hour(event.start_time);
  const end = event.end_time && formatTime12Hour(event.end_time);
  const timeRange = start ? (
    <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1">
      <span className="whitespace-nowrap">{start}</span>
      {end && <span className="whitespace-nowrap">– {end}</span>}
    </span>
  ) : <span>Time to be arranged</span>;
  const setlistInfo = setlistInfoMap?.[event.id];
  const hasSetlistSongs = (setlistInfo?.songCount ?? 0) > 0;
  const hasApprovedSetlist = setlistInfo?.status === 'approved';
  const now = new Date();
  const proposalDueDate = event.proposal_due_date ? parseISO(event.proposal_due_date) : null;
  const daysUntilDue = proposalDueDate ? differenceInDays(proposalDueDate, now) : null;
  const isDueSoon = daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 3;
  const isOverdue = daysUntilDue !== null && daysUntilDue < 0;
  const pendingReviewAge = isSetlistPendingProcess(setlistInfo?.status)
    ? describeSetlistReviewAge(setlistInfo?.submitted_at)
    : null;
  const scheduleHasEnded = hasEventScheduleEnded(event, now);
  const canManageLifecycle = Boolean(onLifecycleChange) && hasEventLifecycleAccess({
    authenticatedEmail: user?.email,
    isOrgAdmin,
    isAdmin,
    accountOrgId: profile?.id === user?.id ? profile?.org_id : null,
    eventOrgId: event.org_id,
    offline: offlineMode,
    rolePreview: isViewingAsMember || isViewingAsSongLeader,
  }) && (isPast || scheduleHasEnded);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => () => cancelLongPress(), []);

  const openLifecycleDialog = (mode: EventLifecycleDialogMode) => {
    const rect = eventButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setLifecycleAnchorRect({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    setLifecycleDialogMode(mode);
  };

  const triggerLongPress = () => {
    cancelLongPress();
    if (lifecycleDialogMode) return;
    longPressTriggeredRef.current = true;
    rememberGlassOrigin(eventButtonRef.current);
    openLifecycleDialog('options');
    if ('vibrate' in navigator) navigator.vibrate(35);
  };

  const startLongPress = (event: React.PointerEvent<HTMLButtonElement>) => {
    cancelLongPress();
    if (!event.isPrimary || event.button !== 0) return;
    longPressTriggeredRef.current = false;
    if (!canManageLifecycle) return;
    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(triggerLongPress, 600);
  };

  const handleLongPressMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancelLongPress();
  };

  // Visual urgency states (only when proposal is missing)
  const hasSubmittedProposal = Boolean(setlistInfo?.submitted_at) || isSetlistPendingProcess(setlistInfo?.status) || hasApprovedSetlist || setlistInfo?.status === 'rejected';
  const showOverdueStyle = isOverdue && !hasSubmittedProposal && !isPast && !scheduleHasEnded;
  const showDueSoonStyle = isDueSoon && !hasSubmittedProposal && !isPast && !scheduleHasEnded;

  const handleLifecycleChange = async () => {
    if (!user || !canManageLifecycle || savingLifecycle) return;

    setSavingLifecycle(true);
    const nextOverride = isPast ? 'upcoming' : 'completed';
    const { data: updatedEvent, error } = await supabase
      .from('events')
      .update({
        lifecycle_override: nextOverride,
        lifecycle_override_by: user.id,
        lifecycle_override_at: new Date().toISOString(),
      })
      .eq('id', event.id)
      .select('*')
      .maybeSingle();
    setSavingLifecycle(false);

    if (error || !updatedEvent) {
      console.error('Failed to update event lifecycle:', error || 'The event was not updated');
      toast('error', 'Failed to move event');
      return;
    }

    setLifecycleDialogMode(null);
    onLifecycleChange?.(updatedEvent as Event);
    toast('success', isPast ? 'Event moved to Upcoming' : 'Event moved to Past events');
  };

  if (inactiveMembers?.length && !isPast && !scheduleHasEnded) return <InactiveEventAssignmentCard event={event} members={inactiveMembers} declinedCount={declinedMembers.length} onClick={onEventClick} variant={variant} />;

  const availabilityLabel = [declinedMembers.length ? `${declinedMembers.length} declined` : '', dayEntries.length ? `${dayEntries.length} unavailable` : ''].filter(Boolean).join(' · ');
  const availabilityTone = declinedMembers.length ? 'border-red-300/50 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-400/25 dark:bg-red-400/10 dark:text-red-300 dark:hover:bg-red-400/15' : 'border-amber-400/25 bg-amber-400/[0.08] text-amber-800 hover:bg-amber-400/[0.16] dark:text-amber-200';
  const AvailabilityIcon = declinedMembers.length ? AlertCircle : CalendarOff;
  const availabilityBadge = availabilityLabel && (
    <span aria-haspopup="dialog" role="button" tabIndex={0} aria-label={`View availability for ${songLeader || event.title} on ${event.event_date}: ${availabilityLabel}`} onClick={click => { click.stopPropagation(); setLeaveReasonsOpen(true); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setLeaveReasonsOpen(true); } }} className={`mt-1 inline-flex w-fit max-w-full touch-manipulation cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold leading-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${availabilityTone}`}>
      <AvailabilityIcon className="h-3 w-3 shrink-0" /><span>{availabilityLabel}</span>
    </span>
  );

  return (
    <div className={variant === 'featured' ? 'desktop-featured-event relative h-full' : 'relative'}>
      <button
        ref={eventButtonRef}
        aria-haspopup={!isDesktopLayout() && canManageLifecycle ? 'dialog' : undefined}
        data-event-launcher
        onClick={clickEvent => {
          if (longPressTriggeredRef.current || lifecycleDialogMode) {
            clickEvent.preventDefault();
            clickEvent.stopPropagation();
            longPressTriggeredRef.current = false;
            return;
          }
          onEventClick(event.id);
        }}
        onPointerDown={startLongPress}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onPointerLeave={cancelLongPress}
        onPointerMove={handleLongPressMove}
        onContextMenu={pointerEvent => {
          if (!canManageLifecycle) return;
          pointerEvent.preventDefault();
          // Android can deliver contextmenu before the hold timer, followed by
          // pointercancel and a compatibility click when the finger is lifted.
          triggerLongPress();
        }}
        className={`touch-action-pan-y group relative w-full text-left transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e] ${variant === 'featured' ? 'flex h-full flex-col rounded-[1rem] p-1.5' : 'flex min-h-[5.5rem] items-center gap-3 px-0 py-3 focus-visible:ring-inset'} ${lifecycleDialogMode ? 'z-10 bg-[#080d0a]' : variant === 'featured' ? 'bg-white/[0.025] hover:bg-white/[0.06]' : 'bg-transparent hover:bg-white/[0.03]'} ${canManageLifecycle ? 'select-none' : ''}`}
        style={dimPastEvent ? { opacity: 0.62 } : undefined}
        aria-expanded={lifecycleDialogMode ? true : undefined}
      >
      {variant === 'featured' ? (
        <>
          <div className="relative aspect-[3/2] w-full shrink-0 overflow-hidden rounded-[0.72rem] border border-white/[0.08] bg-[#161a18]">
            {setlistInfo?.songCount ? (
              <EventArtwork
                eventType={event.event_type}
                title={event.title}
                artworkUrls={setlistInfo.artworkUrls || []}
                songs={setlistInfo.artworkSongs}
                className="h-full w-full rounded-none border-0"
              />
            ) : (
              <EmptyEventArtwork type={event.event_type} className="h-full w-full rounded-none border-0" />
            )}
            {pendingReviewAge && pendingReviewAge.pendingDays !== null && <PendingSetlistRibbon pendingDays={pendingReviewAge.pendingDays} />}
            <div className="desktop-event-artwork-fade pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 to-transparent" />
            <span className="keep-white absolute left-2 top-2 rounded-md border border-white/10 bg-black/75 px-2 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-white shadow-lg backdrop-blur-sm">
              {format(parseISO(event.event_date), 'EEE, MMM d')}
            </span>
            {(showOverdueStyle || showDueSoonStyle || scheduleHasEnded || isPast) && (
              <span className={`keep-white absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[9px] font-black shadow-lg backdrop-blur-sm ${showOverdueStyle ? 'bg-red-500/85 text-white' : showDueSoonStyle ? 'bg-amber-400/90 text-black' : isPast ? 'bg-black/75 text-white/75' : 'bg-amber-400/90 text-black'}`}>
                {showOverdueStyle ? <AlertCircle className="h-3 w-3" /> : <CheckCircle className="h-3 w-3" />}
                {showOverdueStyle ? 'Overdue' : showDueSoonStyle ? `Due in ${daysUntilDue}d` : isPast ? 'Completed' : 'Finished'}
              </span>
            )}
            {setlistInfo?.songCount ? (
              <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-1 text-[9px] font-bold text-emerald-300 backdrop-blur-sm">
                {setlistInfo.songCount} song{setlistInfo.songCount === 1 ? '' : 's'}
              </span>
            ) : null}
          </div>
          <div className="flex w-full min-w-0 flex-1 flex-col px-1 pb-1 pt-2.5">
            <p className="line-clamp-2 break-words text-[14px] font-extrabold leading-snug text-white" style={{ letterSpacing: '-0.015em' }}>{songLeader || event.title}</p>
            {showType && <div className="mt-1"><EventTypeLabel type={event.event_type} /></div>}
            <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold leading-5 text-slate-600 dark:text-white/75 max-[360px]:text-[11px]">
              <Clock className="h-3.5 w-3.5 shrink-0 max-[360px]:hidden" aria-hidden="true" />
              {timeRange}
            </div>
            {availabilityBadge && <div className="mt-auto pt-1">{availabilityBadge}</div>}
          </div>
        </>
      ) : variant === 'directory' ? <>
      <div className="desktop-event-directory-identity flex min-w-0 items-center gap-3">
        <div className={`event-list-artwork relative shrink-0 overflow-hidden rounded-[0.35rem] ${artworkClassName}`}>
          {hasSetlistSongs ? (
            <EventArtwork eventType={event.event_type} title={event.title} artworkUrls={setlistInfo?.artworkUrls || []} songs={setlistInfo?.artworkSongs} className="h-full w-full rounded-[0.35rem]" />
          ) : <EmptyEventArtwork type={event.event_type} className="h-full w-full" />}
          {pendingReviewAge && pendingReviewAge.pendingDays !== null && <PendingSetlistRibbon compact pendingDays={pendingReviewAge.pendingDays} />}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-black leading-snug text-white">{songLeader || event.title}</p>
          <div className="desktop-event-directory-type mt-0.5 truncate"><EventTypeLabel type={event.event_type} /></div>
        </div>
      </div>
      <div className="desktop-event-directory-schedule min-w-0">
        <span className="block text-[11px] font-bold text-white">{format(parseISO(event.event_date), 'EEEE')}</span>
        <div className="mt-1 flex min-w-0 items-center gap-1 text-[11px] font-semibold text-white/45">
          <Clock className="h-3 w-3 shrink-0" />
          <span className="truncate">{formatTime12Hour(event.start_time || '')}{event.end_time && ` – ${formatTime12Hour(event.end_time)}`}</span>
        </div>
      </div>
      <div className="desktop-event-directory-availability min-w-0">
        {availabilityState !== 'ready' ? <span className="text-[11px] font-semibold text-slate-500 dark:text-white/50">{availabilityState === 'loading' ? 'Checking assignments…' : 'Assignments unavailable'}</span> : !dayEntries.length && !declinedMembers.length && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle className="h-3.5 w-3.5 shrink-0" />No Leave Reported</span>}
      </div>
      <div className="desktop-event-directory-status min-w-0">
        {pendingReviewAge && <span className="mb-1 block text-[11px] font-semibold text-amber-700 dark:text-amber-300" title={pendingReviewAge.submittedDateLabel}>{pendingReviewAge.pendingDaysLabel}</span>}
        {showOverdueStyle || showDueSoonStyle ? <span className={`block text-[10px] font-bold ${showOverdueStyle ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-300'}`}>{showOverdueStyle ? 'Overdue' : `Due in ${daysUntilDue}d`}</span> : null}
        {!canManageLifecycle && <span className={`inline-flex max-w-full rounded-md border px-2 py-1 text-[11px] font-semibold ${hasApprovedSetlist ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700/50 dark:bg-emerald-900/20 dark:text-emerald-300' : isSetlistPendingProcess(setlistInfo?.status) ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700/50 dark:bg-amber-900/20 dark:text-amber-300' : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-white/60'}`}>{hasApprovedSetlist ? 'Ready' : setlistInfo?.status === 'revision_requested' ? 'Revision Requested' : setlistInfo?.status === 'pending_review' ? 'Pending Review' : hasSetlistSongs ? 'Draft' : 'No Songs Yet'}</span>}
      </div>
      <time dateTime={event.event_date} className="desktop-event-directory-date whitespace-nowrap text-right text-[12px] font-bold text-white">{format(parseISO(event.event_date), 'MMM dd, yyyy')}</time>
      </> : <>
      <div className={`relative shrink-0 overflow-hidden rounded-[0.35rem] ${artworkClassName}`}>
        {setlistInfo?.songCount ? (
          <EventArtwork
            eventType={event.event_type}
            title={event.title}
            artworkUrls={setlistInfo.artworkUrls || []}
            songs={setlistInfo.artworkSongs}
            className="h-full w-full rounded-[0.35rem]"
          />
        ) : (
          <EmptyEventArtwork type={event.event_type} className="h-full w-full" />
        )}
        {pendingReviewAge && pendingReviewAge.pendingDays !== null && <PendingSetlistRibbon compact pendingDays={pendingReviewAge.pendingDays} />}
      </div>

      {/* Body */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="line-clamp-2 break-words text-[14px] font-black leading-snug text-white" style={{ letterSpacing: '-0.015em' }}>
            {songLeader || event.title}
          </p>
          {showOverdueStyle && (
            <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-lg bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400">
              <AlertCircle className="h-3 w-3" /> Overdue
            </span>
          )}
          {showDueSoonStyle && (
            <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400">
              <AlertCircle className="h-3 w-3" /> Due in {daysUntilDue}d
            </span>
          )}
          {isPast && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-white/[0.08] px-2 py-0.5 text-[10px] font-black text-white/58">
              <CheckCircle className="h-3 w-3" /> Completed
            </span>
          )}
          {!isPast && scheduleHasEnded && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-400/[0.12] px-2 py-0.5 text-[10px] font-black text-amber-300">
              <Clock className="h-3 w-3" /> Finished
            </span>
          )}
        </div>

        {showType && <div className="mt-1"><EventTypeLabel type={event.event_type} /></div>}
        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-5 text-slate-600 dark:text-white/75">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {timeRange}
        </div>

        {availabilityBadge}
      </div>

      <div className="flex shrink-0 items-center gap-2 lg:gap-3">
        {!canManageLifecycle && (
          <span className={`hidden rounded-full border px-4 py-2 text-[12px] font-bold lg:inline-flex ${hasApprovedSetlist ? 'border-[#22c55e]/20 bg-[#22c55e]/10 text-[#22c55e]' : isSetlistPendingProcess(setlistInfo?.status) ? 'border-amber-400/20 bg-amber-400/10 text-amber-300' : hasSetlistSongs ? 'border-sky-400/20 bg-sky-400/10 text-sky-300' : 'border-white/[0.08] text-white/62'}`}>
            {hasApprovedSetlist ? 'Ready' : setlistInfo?.status === 'revision_requested' ? 'Revision requested' : setlistInfo?.status === 'pending_review' ? 'Pending review' : hasSetlistSongs ? 'Draft' : 'No songs yet'}
          </span>
        )}
        <EventDateChip
          date={event.event_date}
          dim={dimPastEvent}
          tone={showOverdueStyle ? 'danger' : showDueSoonStyle ? 'warning' : 'default'}
          compact
        />
      </div>
      </>}
      </button>

      {variant === 'directory' && (dayEntries.length > 0 || declinedMembers.length > 0) && (
        <div className="desktop-event-availability-action pointer-events-none absolute inset-0 z-10 grid items-center" >
          <button aria-haspopup="dialog" type="button" onClick={() => setLeaveReasonsOpen(true)} className={`pointer-events-auto col-start-3 inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-left text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${availabilityTone}`} aria-label={`View availability for ${songLeader || event.title} on ${event.event_date}: ${availabilityLabel}`}><AvailabilityIcon className="h-3.5 w-3.5 shrink-0" /><span>{availabilityLabel}</span></button>
        </div>
      )}

      {(dayEntries.length > 0 || declinedMembers.length > 0) && (
        <Modal open={leaveReasonsOpen} onClose={() => setLeaveReasonsOpen(false)} title={`Availability for ${format(parseISO(event.event_date), 'MMM d')}`} size="sm" mobileView="dialog" dialogClassName="max-w-[calc(100%-2rem)] sm:max-w-sm">
          <div className="space-y-3">
            <p className="text-sm leading-6 text-gray-500 dark:text-white/55">Declined assignments and approved leave may affect coverage for this event.</p>
            <div className="space-y-2">
              {declinedMembers.map(member => <div key={member.id} className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-400/20 dark:bg-red-400/5">
                <p className="text-sm font-bold text-gray-900 dark:text-white">{member.name}<span className="ml-2 text-xs font-semibold text-red-700 dark:text-red-300">Declined</span></p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-gray-600 dark:text-white/65">{member.reasons.join('\n') || 'No reason provided'}</p>
              </div>)}
              {dayEntries.map((entry, index) => (
                <div key={`${entry.userId || entry.name}-${index}`} className="rounded-xl border border-black/[0.07] bg-gray-50 px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.05]">
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-bold text-gray-900 dark:text-white"><span>{entry.name}</span><span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Approved Leave</span></p>
                  <p className="mt-1 text-sm leading-6 text-gray-600 dark:text-white/65">{entry.reason || 'No reason provided'}</p>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setLeaveReasonsOpen(false)} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white dark:bg-white dark:text-gray-950">Close</button>
          </div>
        </Modal>
      )}

      {canManageLifecycle && variant === 'list' && (
        <button aria-haspopup="dialog"
          type="button"
          onClick={() => openLifecycleDialog('confirm')}
          className="absolute right-[5.5rem] top-1/2 z-20 hidden min-h-9 -translate-y-1/2 items-center gap-1.5 rounded-full border border-emerald-400/25 bg-[#10251a] px-3 text-[11px] font-black text-emerald-300 shadow-lg shadow-black/40 transition-colors hover:bg-[#173523] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e] md:inline-flex lg:right-[6rem]"
          aria-label={isPast ? 'Move event to Upcoming' : 'Move event to Past events'}
        >
          {isPast ? <Calendar className="h-3.5 w-3.5" /> : <CheckCircle className="h-3.5 w-3.5" />}
          <span>{isPast ? 'Move to Upcoming' : 'Move to Past'}</span>
        </button>
      )}

      <EventLifecycleActionModal
        open={lifecycleDialogMode !== null}
        mode={lifecycleDialogMode || 'options'}
        anchorRect={lifecycleAnchorRect}
        eventName={songLeader || event.title}
        eventMeta={`${event.event_type} · ${formatTime12Hour(event.start_time || '')}${event.end_time ? ` – ${formatTime12Hour(event.end_time)}` : ''}`}
        isPast={Boolean(isPast)}
        saving={savingLifecycle}
        onClose={() => { if (!savingLifecycle) setLifecycleDialogMode(null); }}
        onModeChange={setLifecycleDialogMode}
        onOpenEvent={() => {
          setLifecycleDialogMode(null);
          onEventClick(event.id);
        }}
        onConfirm={() => void handleLifecycleChange()}
      />
    </div>
  );
}

function BirthdayCard({ name, date, artworkClassName = 'h-16 w-16', variant = 'list' }: { name: string; date: string; artworkClassName?: string; variant?: 'list' | 'featured' | 'directory' }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [wishing, setWishing] = useState(false);
  const [wished, setWished] = useState(false);
  const [announcementId, setAnnouncementId] = useState<string | null>(null);

  const firstName = name.split(' ')[0];
  const today = startOfDay(new Date());
  const isToday = date === format(today, 'yyyy-MM-dd');
  const daysUntilBirthday = differenceInDays(parseISO(date), today);

  // On mount, check if a birthday announcement already exists today
  // and whether this user has already wished
  useEffect(() => {
    if (!isToday || !user) return;
    (async () => {
      const todayStart = `${date}T00:00:00`;
      const todayEnd = `${date}T23:59:59`;
      const { data } = await supabase
        .from('announcements')
        .select('id, announcement_reactions(user_id, emoji)')
        .like('title', `🎂 Happy Birthday, ${name}%`)
        .gte('created_at', todayStart)
        .lte('created_at', todayEnd)
        .maybeSingle();
      if (data) {
        setAnnouncementId(data.id);
        const alreadyWished = data.announcement_reactions?.some(
          r => r.user_id === user.id
        );
        if (alreadyWished) setWished(true);
      }
    })();
  }, [isToday, user, name, date]);

  const handleWish = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user || wishing || wished) return;
    setWishing(true);

    if (!announcementId) {
      // First person to wish — create the shared birthday announcement
      const { data: newAnn, error } = await supabase
        .from('announcements')
        .insert({
          title: `🎂 Happy Birthday, ${name}!`,
          content: `🎉 Today is ${firstName}'s birthday! Wishing them all of God's blessings on their special day! 🙏`,
          priority: 'normal',
          created_by: user.id,
        })
        .select('id')
        .maybeSingle();
      if (error || !newAnn) { toast('error', 'Could not send birthday wish'); setWishing(false); return; }
      setAnnouncementId(newAnn.id);
      await supabase.from('announcement_reactions').insert({
        announcement_id: newAnn.id,
        user_id: user.id,
        emoji: '🎉',
      });
    } else {
      // Announcement already exists — just add a 🎉 reaction
      await supabase.from('announcement_reactions').insert({
        announcement_id: announcementId,
        user_id: user.id,
        emoji: '🎉',
      });
    }

    setWishing(false);
    toast('success', `Birthday wish sent to ${firstName}! 🎉`);
    setWished(true);
  };

  if (variant === 'featured') return (
    <div className="flex h-full min-w-0 flex-col rounded-[1rem] bg-white/[0.025] p-1.5">
      <div className="relative flex aspect-[4/3] w-full shrink-0 items-center justify-center overflow-hidden rounded-[0.72rem] border border-pink-200/60 bg-gradient-to-br from-pink-100 to-rose-50 dark:border-white/[0.08] dark:from-[#472338] dark:to-[#1e151c]">
        <PartyPopper aria-hidden="true" className="h-8 w-8 text-pink-600 dark:text-pink-200" />
        <time dateTime={date} className="keep-white absolute left-2 top-2 rounded-md border border-white/10 bg-black/75 px-2 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-white shadow-lg">
          {format(parseISO(date), 'MMM dd')}
        </time>
      </div>
      <div className="flex min-w-0 flex-1 flex-col px-1 pb-1 pt-2.5">
        <p className="truncate text-[13px] font-black leading-snug tracking-[-0.015em] text-white" title={name}>{name}</p>
        <p className="mt-1 truncate text-[10px] font-semibold text-white/55">
          <span className="font-bold text-pink-600 dark:text-pink-300">Birthday</span>
          <span className="mx-1.5">·</span>{isToday ? 'Today' : format(parseISO(date), 'EEEE')}
        </p>
        {isToday && <button type="button" onClick={handleWish} disabled={wishing || wished}
          className="mt-auto min-h-11 text-left text-xs font-bold text-pink-700 disabled:opacity-60 dark:text-pink-300">
          {wished ? 'Wished' : wishing ? 'Sending…' : 'Send Birthday Wish'}
        </button>}
      </div>
    </div>
  );

  if (variant === 'directory') return (
    <div className="desktop-event-birthday-directory grid w-full items-center gap-4 py-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className={`flex shrink-0 items-center justify-center rounded-md border border-pink-200 bg-pink-50 text-pink-600 dark:border-pink-900/60 dark:bg-pink-900/20 dark:text-pink-300 ${artworkClassName}`}><PartyPopper className="h-5 w-5" /></span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-black text-white">{name}</p>
          <span className="mt-0.5 block text-[11px] font-bold text-pink-600 dark:text-pink-300">Birthday</span>
          {isToday && <button type="button" onClick={handleWish} disabled={wishing || wished} className="mt-1 text-[11px] font-bold text-pink-700 hover:underline disabled:opacity-60 dark:text-pink-300">{wished ? 'Wished' : wishing ? 'Sending…' : 'Send Birthday Wish'}</button>}
        </div>
      </div>
      <div className="min-w-0"><span className="block text-[11px] font-bold text-white">{format(parseISO(date), 'EEEE')}</span><span className="mt-1 block text-[11px] text-white/45">All Day</span></div>
      <span className="text-[11px] font-semibold text-white/45">Not Applicable</span>
      <span className="text-[11px] font-semibold text-white/45">Not Required</span>
      <time dateTime={date} className="whitespace-nowrap text-right text-[12px] font-bold text-white">{format(parseISO(date), 'MMM dd, yyyy')}</time>
    </div>
  );

  return (
    <div
      className="touch-action-pan-y relative flex w-full items-center gap-3 bg-transparent px-0 py-3 text-left"
    >
      <div className={`relative isolate flex shrink-0 items-center justify-center overflow-hidden rounded-[0.35rem] border border-white/[0.08] bg-[#222222] ${artworkClassName}`}>
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(236,72,153,0.22),transparent_34%)]" />
        <PartyPopper className="relative h-5 w-5 text-pink-200/82" />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-[14px] font-black leading-snug text-white" style={{ letterSpacing: '-0.015em' }}>
            {name}
          </p>
          {isToday ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-lg bg-pink-100 dark:bg-pink-500/20 text-pink-600 dark:text-pink-300">
              <PartyPopper className="h-3 w-3" /> Today!
            </span>
          ) : (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-pink-50 dark:bg-pink-500/[0.12] text-pink-500 dark:text-pink-300">
              Birthday
            </span>
          )}
        </div>
        <p className="mt-1 truncate text-[12px] font-semibold text-white/45">
          {format(parseISO(date), 'EEEE, MMMM d')}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2 lg:gap-3">
        {isToday ? (
          <button
            onClick={handleWish}
            disabled={wishing || wished}
            className={`touch-action-pan-y hidden h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold transition-all active:scale-95 disabled:opacity-60 sm:inline-flex ${
              wished
                ? 'border-[#22c55e]/20 bg-[#22c55e]/10 text-[#22c55e]'
                : 'border-pink-300/20 bg-pink-400/10 text-pink-200'
            }`}
          >
            {wished ? (
              <><Heart className="h-3.5 w-3.5 fill-emerald-500 text-emerald-500" /> Wished</>
            ) : wishing ? (
              '...'
            ) : (
              <><PartyPopper className="h-3.5 w-3.5" /> Greet</>
            )}
          </button>
        ) : (
          <span
            className="hidden h-9 shrink-0 items-center rounded-full border border-pink-300/15 bg-pink-400/10 px-3.5 text-[12px] font-bold text-pink-200/72 sm:inline-flex"
            title={`Greetings open on ${format(parseISO(date), 'MMMM d')}`}
          >
            {daysUntilBirthday === 1 ? '1 day' : `${daysUntilBirthday} days`}
          </span>
        )}
        <EventDateChip date={date} compact tone="danger" />
      </div>
    </div>
  );
}

const itemAnim = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] as [number,number,number,number] } } };

const createEmptyEventForm = (eventDate = ''): EventFormState => ({
  setlist_required: true,
  title: '',
  event_date: eventDate,
  start_time: '',
  end_time: '',
  event_type: '',
  description: '',
  song_leader_id: '',
  linked_event_id: '',
});

type EventListItem = ReturnType<typeof getEventListItems<Event>>[number];

function EventList({ items: merged, calendarEntries, songLeaderMap, setlistInfoMap, onEventClick, onLifecycleChange, showPast, inactiveAssignments, declinedAssignments, availabilityState, animateItems = true, layout = 'list' }: {
  items: EventListItem[]; calendarEntries: CalendarEntry[]; songLeaderMap?: Record<string, string>; setlistInfoMap?: Record<string, SetlistInfo>; onEventClick: (id: string) => void; onLifecycleChange?: (event: Event) => void; showPast?: boolean; inactiveAssignments?: InactiveAssignmentGroups; animateItems?: boolean; layout?: 'list' | 'grid';
  declinedAssignments?: DeclinedAssignmentGroups; availabilityState?: AvailabilityState;
}) {
  if (merged.length === 0) return null;
  const { featuredItems, remainingItems } = splitEventList(merged);

  const renderItem = (item: EventListItem, featured = false) => (
    item.kind === 'event' ? (
      <EventCard event={item.event} calendarEntries={calendarEntries} songLeaderMap={songLeaderMap} setlistInfoMap={setlistInfoMap} onEventClick={onEventClick} onLifecycleChange={onLifecycleChange} isPast={showPast} inactiveMembers={inactiveAssignments?.[item.event.id]} declinedMembers={declinedAssignments?.[item.event.id]} availabilityState={availabilityState} variant={featured ? 'featured' : 'list'} />
    ) : (
      <BirthdayCard name={item.entry.name} date={item.entry.date} variant={featured ? 'featured' : 'list'} />
    )
  );

  if (!animateItems) {
    if (layout === 'grid') {
      return (
        <div className="touch-action-pan-y grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {merged.map(item => <div key={item.key}>{renderItem(item)}</div>)}
        </div>
      );
    }
    return (
      <div className="touch-action-pan-y space-y-3">
        {featuredItems.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 border-b border-white/[0.08] pb-4 lg:grid-cols-4">
            {featuredItems.map(item => <div key={item.key} className="min-w-0">{renderItem(item, true)}</div>)}
          </div>
        ) : null}
        {remainingItems.length > 0 ? (
          <div className="divide-y divide-white/[0.08]">
            {remainingItems.map(item => <div key={item.key} className="touch-action-pan-y">{renderItem(item)}</div>)}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <motion.div
      initial={isDesktopLayout() ? false : "hidden"}
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
      className="touch-action-pan-y space-y-3"
    >
      {layout === 'grid' ? (
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {merged.map(item => <motion.div key={item.key} variants={itemAnim}>{renderItem(item)}</motion.div>)}
        </div>
      ) : <>
        {featuredItems.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 border-b border-white/[0.08] pb-4 lg:grid-cols-4">
            {featuredItems.map(item => <motion.div key={item.key} variants={itemAnim} className="min-w-0">{renderItem(item, true)}</motion.div>)}
          </div>
        ) : null}
        {remainingItems.length > 0 ? (
          <div className="divide-y divide-white/[0.08]">
            {remainingItems.map(item => <motion.div key={item.key} variants={itemAnim}>{renderItem(item)}</motion.div>)}
          </div>
        ) : null}
      </>}
    </motion.div>
  );
}

function groupEventItemsByMonth(items: EventListItem[]) {
  const groups = new Map<string, EventListItem[]>();
  items.forEach((item) => {
    const key = format(parseISO(item.sortDate), 'MMMM yyyy');
    const current = groups.get(key) || [];
    current.push(item);
    groups.set(key, current);
  });
  return Array.from(groups.entries()).map(([month, monthItems]) => ({ month, items: monthItems }));
}

function EventDesktopCardGroups({ items, calendarEntries, songLeaderMap, setlistInfoMap, onEventClick, onLifecycleChange, showPast, inactiveAssignments, declinedAssignments, availabilityState }: {
  items: EventListItem[];
  calendarEntries: CalendarEntry[];
  songLeaderMap?: Record<string, string>;
  setlistInfoMap?: Record<string, SetlistInfo>;
  onEventClick: (id: string) => void;
  onLifecycleChange?: (event: Event) => void;
  showPast?: boolean;
  inactiveAssignments?: InactiveAssignmentGroups;
  declinedAssignments?: DeclinedAssignmentGroups;
  availabilityState?: AvailabilityState;
}) {
  const monthGroups = groupEventItemsByMonth(items);

  return (
    <motion.div
      initial={isDesktopLayout() ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="desktop-event-directory"
    >
      {monthGroups.map((group) => (
        <section key={group.month} className="desktop-event-month">
          <div className="desktop-event-month-heading flex items-center gap-3">
            <h2 className="text-[22px] font-black text-white" style={{ letterSpacing: '-0.025em' }}>{group.month}</h2>
            <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-black text-white/58">{group.items.length} {group.items.length === 1 ? 'item' : 'items'}</span>
          </div>
          <div className="desktop-event-month-body">
          <div className="desktop-event-column-head" aria-hidden="true"><span>Event</span><span>Schedule</span><span>Availability</span><span>Setlist</span><span>Date</span></div>
          <div className="desktop-event-rows divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {group.items.map((item) => {
              if (item.kind === 'birthday') {
                return (
                  <div
                    key={`desktop-bday-${item.entry.name}-${item.entry.date}`}
                    className="desktop-event-row desktop-event-row-birthday transition-colors hover:bg-white/[0.035]"
                  >
                    <BirthdayCard name={item.entry.name} date={item.entry.date} artworkClassName="h-12 w-12" variant="directory" />
                  </div>
                );
              }

              return (
                <div
                  key={item.event.id}
                  className="desktop-event-row transition-colors hover:bg-white/[0.035]"
                  data-event-type={item.event.event_type.toLowerCase()}
                  data-needs-replacement={Boolean(inactiveAssignments?.[item.event.id]?.length)}
                >
                  <EventCard
                    event={item.event}
                    calendarEntries={calendarEntries}
                    songLeaderMap={songLeaderMap}
                    setlistInfoMap={setlistInfoMap}
                    onEventClick={onEventClick}
                    onLifecycleChange={onLifecycleChange}
                    isPast={showPast}
                    inactiveMembers={inactiveAssignments?.[item.event.id]}
                    declinedMembers={declinedAssignments?.[item.event.id]}
                    availabilityState={availabilityState}
                    artworkClassName="event-list-artwork h-12 w-12"
                    variant="directory"
                  />
                </div>
              );
            })}
          </div>
          </div>
        </section>
      ))}
    </motion.div>
  );
}

export function Events() {
  const { user, organization, isLeader, isOrgAdmin, roles, profile, loading: authLoading, offlineMode } = useAuth();
  const phone = usePhoneLayout();
  const reduceMotion = useReducedMotion();
  const [widePhone, setWidePhone] = useState(() => phone && window.matchMedia('(min-width: 768px)').matches);
  useEffect(() => {
    if (!phone) return;
    const width = window.matchMedia('(min-width: 768px)');
    const update = () => setWidePhone(width.matches);
    update();
    width.addEventListener('change', update);
    return () => width.removeEventListener('change', update);
  }, [phone]);
  const canCreateEvent = isLeader || isOrgAdmin;
  const viewScope = !authLoading && user?.id && profile?.id === user.id && profile.org_id ? JSON.stringify([user.id, profile.org_id]) : null;
  const cacheScope = viewScope;
  const activeScopeRef = useRef(viewScope);
  activeScopeRef.current = viewScope;
  const fetchSequenceRef = useRef(0);
  const networkAppliedRef = useRef(false);
  const networkFailedRef = useRef(false);
  const [visibleScope, setVisibleScope] = useState<string | null>(null);
  const [cacheState, setCacheState] = useState<'loading' | 'saved' | 'fresh' | 'offline'>('loading');
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const canShareSchedule = canCreateEvent && !offlineMode && organization?.slug === 'mcjc-church'
    && profile?.org_id === organization.id && profile.ministry_status === 'active';
  const [publicOpen, setPublicOpen] = useState(() => new URLSearchParams(location.search).get('welcome') === '1');
  const closePublicSchedule = () => {
    setPublicOpen(false);
    const params = new URLSearchParams(location.search);
    if (params.has('welcome')) {
      params.delete('welcome');
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
    }
  };
  const scheduleButton = canShareSchedule && (
    <button type="button" aria-haspopup="dialog" onClick={() => setPublicOpen(true)}
      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-[12px] font-bold text-emerald-800 hover:bg-emerald-50 dark:border-white/15 dark:bg-white/[0.06] dark:text-emerald-300">
      <Globe2 size={16} /> Public schedule
    </button>
  );
  const openEvent = useCallback((id: string, tab?: 'team') => {
    const desktop = window.matchMedia('(min-width: 1024px)').matches;
    navigate(`/events/${id}${tab ? `?tab=${tab}` : ''}`, desktop
      ? { state: { fromList: true, returnTo: `${location.pathname}${location.search}` } }
      : undefined);
  }, [location, navigate]);
  const [events, setEvents] = useState<Event[]>([]);
  const { groups: inactiveAssignments, declined: declinedAssignments, availabilityState: assignmentState, unavailable: inactiveChecksUnavailable } = useEventAssignmentIssues(events);
  const [leaveState, setLeaveState] = useState<AvailabilityState>('loading');
  const availabilityState = leaveState === 'ready' ? assignmentState : leaveState;
  const openListedEvent = (eventId: string) => openEvent(eventId, inactiveAssignments[eventId]?.length ? 'team' : undefined);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useDesktopListState<string>('search', '');
  useDesktopListScroll(!loading && visibleScope === viewScope);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [members, setMembers] = useState<EventMemberSummary[]>([]);
  const [memberRoles, setMemberRoles] = useState<{ user_id: string; role_id: string }[]>([]);
  const [assignmentRows, setAssignmentRows] = useState<AssignmentRow[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<CalendarEntry[]>([]);
  const [songLeaderMap, setSongLeaderMap] = useState<Record<string, string>>({});
  const [setlistInfoMap, setSetlistInfoMap] = useState<Record<string, SetlistInfo>>({});
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past'>(() => {
    const s = localStorage.getItem('eventsActiveTab'); return (s === 'upcoming' || s === 'past') ? s : 'upcoming';
  });
  const [desktopView, setDesktopView] = useState<'list' | 'calendar'>(() => {
    const storedView = localStorage.getItem('eventsView') ?? sessionStorage.getItem('eventsDesktopView');
    return storedView === 'calendar' ? 'calendar' : 'list';
  });
  const [form, setForm] = useState<EventFormState>(() => createEmptyEventForm());
  const [customName, setCustomName] = useState('');
  const [sundayServices, setSundayServices] = useState<Event[]>([]);
  const [lifecycleNow, setLifecycleNow] = useState(() => new Date());
  const [eventTemplates, setEventTemplates] = useState<EventTemplatePolicies | null>(null);
  const availableEventTypes = Object.keys(eventTemplates || DEFAULT_EVENT_TEMPLATE_POLICIES);

  useEffect(() => {
    if (!profile?.org_id) return;
    let active = true;
    void supabase.from('organization_policy_settings').select('event_templates').eq('org_id', profile.org_id).maybeSingle()
      .then(({ data }) => { if (active) setEventTemplates(normalizeEventTemplatePolicies(data?.event_templates)); });
    return () => { active = false; };
  }, [profile?.org_id]);

  const fetchEvents = useCallback(async (invalidateFirst = false) => {
    const requestedScope = viewScope;
    const sequence = ++fetchSequenceRef.current;
    let primaryApplied = false;
    if (invalidateFirst) await invalidateDeviceSnapshots(cacheScope, ['events:list']).catch(() => {});
    try {
      const [eventsRes, membersRes, userRolesRes, leaveRes, songLeadersRes, setlistsRes] = await Promise.all([
        withRequestTimeout(supabase.from('events').select('*').order('event_date', { ascending: false }), { ...emptyListResponse(), status: 0 }, 'Events list').then(result => {
          // The list can appear while members, assignments and sets are loading.
          // Keep editing disabled until the full refresh below has completed.
          if (usesSessionLists() && !invalidateFirst && !result.error && result.status !== 0 &&
              activeScopeRef.current === requestedScope && sequence === fetchSequenceRef.current) {
            networkAppliedRef.current = true;
            setEvents(result.data || []);
            void writeDeviceSnapshot(cacheScope, 'events:list', result.data || []);
            setVisibleScope(requestedScope);
            setLoading(false);
          }
          return result;
        }),
        withRequestTimeout(supabase.from('profiles').select('id, first_name, last_name, gender, birthday'), emptyListResponse(), 'Event members list'),
        withRequestTimeout(supabase.from('user_roles').select('user_id, role_id'), emptyListResponse(), 'Event member roles'),
        withRequestTimeout(supabase.from('user_availability').select('user_id, request_type, leave_type, unavailable_date, start_date, end_date, status, reason, profiles!user_availability_user_id_fkey(first_name, last_name)').eq('status', 'approved'), { ...emptyListResponse(), status: 0 }, 'Approved leave list'),
        withRequestTimeout(supabase.from('event_assignments').select('event_id, profiles(first_name, last_name, gender), roles!inner(name)').eq('roles.name', 'Song Leader'), emptyListResponse(), 'Song leader list'),
        withRequestTimeout(
          supabase
            .from('setlists')
            .select('event_id, status, created_at, submitted_at, setlist_songs(id, song_id, position, youtube_url, songs(id, title, artist, youtube_url))'),
          emptyListResponse(),
          'Event setlist statuses',
        ),
      ]);
      if (activeScopeRef.current !== requestedScope || sequence !== fetchSequenceRef.current) return;
      if (eventsRes.error || eventsRes.status === 0) throw eventsRes.error || new Error('Events list unavailable');
      setEvents(eventsRes.data || []);
      primaryApplied = true;
      setVisibleScope(requestedScope);
      setLoading(false);
      setCacheState('fresh');
      networkAppliedRef.current = true;
      networkFailedRef.current = false;
      if (!usesSessionLists() || invalidateFirst) void writeDeviceSnapshot(cacheScope, 'events:list', eventsRes.data || []);
      if (!usesSessionLists()) void prefetchEventDetails(cacheScope, user?.id, eventsRes.data || []).catch(() => undefined);
      setMembers(membersRes.data || []);
      setMemberRoles(userRolesRes.data || []);
      const today = new Date().toISOString().slice(0, 10);
      setSundayServices((eventsRes.data || []).filter((event: Event) =>
        event.event_type === 'Sunday Service' && event.event_date >= today
      ).reverse());

      const slMap: Record<string, string> = {};
      (songLeadersRes.data || []).forEach(assignment => {
        const profile = getRelatedProfile(assignment.profiles);
        if (profile) {
          const name = formatSongLeaderName(profile);
          if (name) slMap[assignment.event_id] = name;
        }
      });

      const memberNameById = new Map(
        ((membersRes.data || []) as EventMemberSummary[])
          .map(member => [member.id, formatSongLeaderName(member)])
          .filter((entry): entry is [string, string] => Boolean(entry[1]))
      );
      (eventsRes.data || []).forEach((event: Event) => {
        if (!slMap[event.id] && event.song_leader_id) {
          const directLeaderName = memberNameById.get(event.song_leader_id);
          if (directLeaderName) slMap[event.id] = directLeaderName;
        }
      });
      (eventsRes.data || []).forEach((event: Event) => {
        if (!slMap[event.id] && event.linked_event_id && slMap[event.linked_event_id]) {
          slMap[event.id] = slMap[event.linked_event_id];
        }
      });
      setSongLeaderMap(slMap);

      const setlistRows = (setlistsRes.data || []).filter(isSetlistMeaningfullyCreated);
      const songIds = Array.from(new Set(
        setlistRows.flatMap(setlist =>
          (setlist.setlist_songs || [])
            .filter((song: EventSongArtwork) => !getEventArtworkSong(song))
            .map((song: EventSongArtwork) => song.song_id)
            .filter((id: string | null | undefined): id is string => Boolean(id))
        )
      ));
      const songsById = new Map<string, ArtworkSongRecord>();
      if (songIds.length > 0) {
        const songsRes = await withRequestTimeout(
          supabase.from('songs').select('id, title, artist, youtube_url').in('id', songIds),
          emptyListResponse(),
          'Event artwork song fallback',
        );
        (songsRes.data || []).forEach((song: ArtworkSongRecord) => {
          if (song.id) songsById.set(song.id, song);
        });
      }

      const setlistMap: Record<string, SetlistInfo> = {};
      await Promise.all(setlistRows.map(async setlist => {
        const setlistSongs = hydrateEventArtworkSongs(setlist.setlist_songs, songsById);
        const artworkUrls = await getEventSongArtworkUrls(setlistSongs);
        const artworkSongs = setlistSongs
          .slice()
          .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
          .slice(0, 4);
        const nextInfo: SetlistInfo = {
          status: setlist.status,
          created_at: setlist.created_at,
          submitted_at: setlist.submitted_at,
          artworkUrls,
          artworkSongs,
          songCount: setlist.setlist_songs?.length || 0,
        };
        if (shouldReplaceSetlistInfo(setlistMap[setlist.event_id], nextInfo)) {
          setlistMap[setlist.event_id] = nextInfo;
        }
      }));
      if (activeScopeRef.current !== requestedScope || sequence !== fetchSequenceRef.current) return;
      linkEventCards(eventsRes.data || [], setlistMap);
      setSetlistInfoMap(setlistMap);
      if (usesSessionLists() && !setlistsRes.error && !songLeadersRes.error) {
        void writeDeviceSnapshot(cacheScope, 'events:cards', { leaders: slMap, sets: setlistMap });
      }

      const entries: CalendarEntry[] = [];
      (membersRes.data || []).forEach(profile => {
        if (profile.birthday) {
          const thisYear = new Date().getFullYear();
          entries.push({ type: 'birthday', date: `${thisYear}-${profile.birthday.slice(5)}`, name: `${profile.first_name} ${profile.last_name}` });
        }
      });
      (leaveRes.data || []).forEach(availability => {
        if (availability.request_type && availability.request_type !== 'leave') return;
        const profile = getRelatedProfile(availability.profiles);
        const name = `${profile?.first_name} ${profile?.last_name}`;
        if (availability.leave_type === 'range' && availability.start_date && availability.end_date) {
          eachDayOfInterval({ start: parseISO(availability.start_date), end: parseISO(availability.end_date) }).forEach(day => {
            entries.push({ type: 'leave', date: format(day, 'yyyy-MM-dd'), name, reason: availability.reason || undefined, status: availability.status, userId: availability.user_id });
          });
        } else if (availability.unavailable_date) {
          entries.push({ type: 'leave', date: availability.unavailable_date, name, reason: availability.reason || undefined, status: availability.status, userId: availability.user_id });
        }
      });
      setCalendarEntries(entries);
      setLeaveState(leaveRes.error || leaveRes.status === 0 ? 'unavailable' : 'ready');
    } catch (error) {
      console.error('Fetch events error:', error);
      if (activeScopeRef.current === requestedScope && sequence === fetchSequenceRef.current) {
        networkFailedRef.current = true;
        setLeaveState('unavailable');
        setVisibleScope(requestedScope);
        setCacheState(primaryApplied ? 'fresh' : 'offline');
      }
    } finally {
      if (activeScopeRef.current === requestedScope && sequence === fetchSequenceRef.current) setLoading(false);
    }
  }, [cacheScope, viewScope, user?.id]);

  useLayoutEffect(() => {
    networkAppliedRef.current = false;
    networkFailedRef.current = false;
    setLoading(true);
    setCacheState('loading');
    setVisibleScope(null);
    setEvents([]);
    const cards = peekListSnapshot<EventCards>(cacheScope, 'events:cards');
    const home = peekListSnapshot<UpcomingPreview>(cacheScope, 'events:home');
    setSongLeaderMap(cards?.leaders ?? home?.leaders ?? {});
    setSetlistInfoMap(cards?.sets ?? home?.sets ?? {});
    setCalendarEntries([]);
    setLeaveState(offlineMode ? 'unavailable' : 'loading');
    if (!viewScope) return;
    let active = true;
    const saved = peekListSnapshot<Event[]>(cacheScope, 'events:list');
    if (saved) {
      setEvents(saved);
      setVisibleScope(viewScope);
      setCacheState(offlineMode ? 'offline' : 'saved');
      setLoading(false);
    } else void readDeviceSnapshot<Event[]>(cacheScope, 'events:list').then(snapshot => {
      if (!active || networkAppliedRef.current || activeScopeRef.current !== viewScope) return;
      if (!snapshot) {
        if (offlineMode) {
          setVisibleScope(viewScope);
          setCacheState('offline');
          setLoading(false);
        }
        return;
      }
      setEvents(snapshot.value);
      setVisibleScope(viewScope);
      setCacheState(networkFailedRef.current ? 'offline' : 'saved');
      setLoading(false);
    });
    if (!offlineMode) void fetchEvents();
    return () => { active = false; fetchSequenceRef.current += 1; };
  }, [cacheScope, viewScope, fetchEvents, offlineMode]);
  const openCreateEvent = useCallback((eventDate = '') => {
    if (cacheState !== 'fresh') return;
    setForm(createEmptyEventForm(eventDate));
    setAssignmentRows([]);
    setCustomName('');
    setShowCreate(true);
  }, [cacheState]);

  useEffect(() => {
    const state = location.state as { deletedEventId?: string; refreshEventsAt?: number; openModal?: string } | null;
    if (state?.openModal === 'schedule-event' && cacheState !== 'fresh') return;
    if (state?.openModal === 'schedule-event') openCreateEvent();
    if (!state?.deletedEventId && !state?.refreshEventsAt && !state?.openModal) return;

    const deletedEventId = state.deletedEventId;
    if (deletedEventId) {
      setEvents(prev => prev.filter(event => event.id !== deletedEventId));
      setSundayServices(prev => prev.filter(event => event.id !== deletedEventId));
      setSongLeaderMap(prev => {
        const next = { ...prev };
        delete next[deletedEventId];
        return next;
      });
      setSetlistInfoMap(prev => {
        const next = { ...prev };
        delete next[deletedEventId];
        return next;
      });
    }

    fetchEvents(Boolean(deletedEventId || state.refreshEventsAt));
    navigate(location.pathname, { replace: true, state: null });
  }, [cacheState, fetchEvents, location.key, location.pathname, location.state, navigate, openCreateEvent]);
  useEffect(() => { localStorage.setItem('eventsActiveTab', activeTab); }, [activeTab]);
  useEffect(() => {
    void loadSyncedPreference<'list' | 'calendar'>(user?.id, 'events.view').then(value => {
      if (value === 'list' || value === 'calendar') setDesktopView(value);
    });
  }, [user?.id]);
  useEffect(() => {
    localStorage.setItem('eventsView', desktopView);
    void saveSyncedPreference(user?.id, 'events.view', desktopView);
  }, [desktopView, user?.id]);
  useEffect(() => {
    const refreshLifecycle = () => setLifecycleNow(new Date());
    const interval = window.setInterval(refreshLifecycle, 30_000);
    window.addEventListener('focus', refreshLifecycle);
    document.addEventListener('visibilitychange', refreshLifecycle);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshLifecycle);
      document.removeEventListener('visibilitychange', refreshLifecycle);
    };
  }, []);

  const closeCreateEvent = () => {
    setShowCreate(false);
    setForm(createEmptyEventForm());
    setAssignmentRows([]);
    setCustomName('');
  };

  const addAssignmentRow = () => setAssignmentRows(prev => [...prev, { user_id: '', role_id: '' }]);

  const updateAssignmentRow = (index: number, field: keyof AssignmentRow, value: string) => {
    setAssignmentRows(prev => prev.map((row, i) => {
      if (i !== index) return row;
      if (field === 'role_id') {
        return {
          ...row,
          role_id: value,
          user_id: '',
        };
      }
      return { ...row, [field]: value };
    }));
  };

  const getMembersForRole = (roleId: string) => {
    if (!roleId) return members;
    const role = roles.find(candidate => candidate.id === roleId);
    if (isParticipantRole(role?.name)) return members;
    const userIds = memberRoles.filter(ur => ur.role_id === roleId).map(ur => ur.user_id);
    return members.filter(m => userIds.includes(m.id));
  };

  const removeAssignmentRow = (index: number) => setAssignmentRows(prev => prev.filter((_, i) => i !== index));

  const calculateProposalDueDate = (eventDate: string, eventType: string): string | null => calculatePolicyProposalDueDate(eventDate, eventType, eventTemplates);

  const getDefaultTimes = (eventType: string) => {
    const template = eventTemplateFor(eventType, eventTemplates);
    return { start: template.start_time, end: template.end_time };
  };

  const handleEventTypeChange = (newType: string) => {
    const times = getDefaultTimes(newType);
    setForm(prev => ({ ...prev, event_type: newType, start_time: times.start, end_time: times.end, song_leader_id: '', linked_event_id: '' }));
  };

  const handleDateChange = (newDate: string) => setForm(prev => ({ ...prev, event_date: newDate }));

  const getSongLeaders = () => {
    const r = roles.find(r => r.name === 'Song Leader');
    if (!r) return [];
    const ids = memberRoles.filter(ur => ur.role_id === r.id).map(ur => ur.user_id);
    return members.filter(m => ids.includes(m.id));
  };

  const formAvailability = calendarEntries
    .filter(entry => entry.type === 'leave' && entry.userId)
    .map(entry => ({
      user_id: entry.userId!,
      status: entry.status || 'approved',
      request_type: 'leave',
      leave_type: 'single',
      unavailable_date: entry.date,
    })) satisfies MemberAvailabilityWindow[];
  const outMemberIdsForFormDate = getOutMemberIdsForDate(formAvailability, form.event_date);
  const selectedAssignmentUserIds = new Set(assignmentRows.flatMap(assignment => {
    if (!assignment.user_id || !assignment.role_id) return [];
    const isAllMembers = roles.some(role => role.id === assignment.role_id && role.name === 'All Members');
    return isAllMembers && assignment.user_id === ALL_MEMBERS_USER_ID
      ? members.map(member => member.id)
      : [assignment.user_id];
  }));
  if (form.song_leader_id) selectedAssignmentUserIds.add(form.song_leader_id);
  const createEventConflictMembers = members.filter(member => (
    selectedAssignmentUserIds.has(member.id) && outMemberIdsForFormDate.has(member.id)
  ));
  const hasCreateEventAvailabilityConflict = createEventConflictMembers.length > 0;

  const generateEventTitle = async (): Promise<string> => {
    if (form.event_type === 'Custom') return customName.trim() || 'Custom Event';
    if (form.song_leader_id.trim()) {
      const sl = members.find(m => m.id === form.song_leader_id);
      if (sl) {
        return formatSongLeaderName(sl);
      }
    }
    return form.event_type;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cacheState !== 'fresh') return;
    if (!user) return;
    if (!form.event_type) { toast('error', 'Please select an event type'); return; }
    if (hasCreateEventAvailabilityConflict) {
      toast('error', 'Replace or remove every member marked Out before creating the event');
      return;
    }
    setCreating(true);
    let eventWasCreated = false;
    try {
      const draft = { ...form };
      const draftAssignments = [...assignmentRows];
      const title = await generateEventTitle();
      const allMembersRoleIds = new Set(roles.filter(role => role.name === 'All Members').map(role => role.id));
      const validAssignments = draftAssignments
        .filter(assignment => assignment.user_id && assignment.role_id)
        .flatMap(assignment => (
          allMembersRoleIds.has(assignment.role_id) && assignment.user_id === ALL_MEMBERS_USER_ID
            ? members.map(member => ({ user_id: member.id, role_id: assignment.role_id }))
            : [assignment]
        ));
      if (draft.song_leader_id) {
        const slRole = roles.find(r => r.name === 'Song Leader');
        if (slRole) validAssignments.push({ user_id: draft.song_leader_id, role_id: slRole.id });
      }
      const eventValues = {
        title, event_date: draft.event_date, start_time: draft.start_time || null, end_time: draft.end_time || null,
        event_type: draft.event_type, description: draft.description || null, created_by: user.id,
        setlist_required: draft.setlist_required,
        proposal_due_date: draft.setlist_required ? calculateProposalDueDate(draft.event_date, draft.event_type) : null,
        song_leader_id: draft.song_leader_id || null, linked_event_id: draft.linked_event_id || null,
      };
      // The deferred regulars trigger must see the leader's manual picks first.
      const saveTeamTogether = draft.event_type === 'Sunday Service' && isLeader && validAssignments.length > 0;
      const { data: newEvent, error } = saveTeamTogether
        ? await supabase.rpc('create_sunday_service', { p_service: eventValues, p_assignments: validAssignments })
        : await supabase.from('events').insert(eventValues).select('*').maybeSingle();
      if (error || !newEvent) { toast('error', 'Failed to create event'); setCreating(false); return; }

      const newEventRecord = newEvent as Event;
      closeCreateEvent();
      setEvents(prev => [newEventRecord, ...prev.filter(event => event.id !== newEventRecord.id)]);
      if (newEventRecord.event_type === 'Sunday Service' && parseISO(newEventRecord.event_date) >= today) {
        setSundayServices(prev => [newEventRecord, ...prev.filter(event => event.id !== newEventRecord.id)]);
      }
      if (draft.song_leader_id) {
        setSongLeaderMap(prev => ({ ...prev, [newEventRecord.id]: title }));
      }
      setCreating(false);
      toast('success', 'Event created');
      eventWasCreated = true;

      if (!saveTeamTogether && validAssignments.length > 0) {
        const { error: teamError } = await supabase.from('event_assignments').insert(validAssignments.map(a => ({
          event_id: newEventRecord.id, user_id: a.user_id, role_id: a.role_id,
        })));
        if (teamError) toast('error', 'Event created, but the selected team could not be saved. Review the team.');
      }

      fetchEvents(true);
    } catch (error) {
      console.error('Create event error:', error);
      setCreating(false);
      if (eventWasCreated) {
        fetchEvents(true);
        return;
      }
      toast('error', 'Failed to create event');
    }
  };

  const handleEventDateChange = async (eventId: string, newDate: string) => {
    if (cacheState !== 'fresh') return;
    const movingEvent = events.find(event => event.id === eventId);
    if (!movingEvent || movingEvent.event_date === newDate) return;
    if (!window.confirm(`Reschedule ${movingEvent.title} to ${format(parseISO(newDate), 'MMM d, yyyy')}? Assigned members will be notified and must confirm their availability again.`)) return;
    const { data, error } = await supabase.from('events').update({ event_date: newDate, proposal_due_date: calculateProposalDueDate(newDate, movingEvent.event_type) }).eq('id', eventId).eq('event_date', movingEvent.event_date).select('id');
    if (error) { toast('error', 'Failed to move event'); return; }
    if (!data?.length) { toast('error', 'The event changed or you no longer have permission. Refresh and try again.'); return; }
    setEvents(prev => prev.map(e => e.id === eventId ? { ...e, event_date: newDate } : e));
    void invalidateDeviceSnapshots(cacheScope, ['events:list']).catch(() => {});
    toast('success', 'Event rescheduled. Members must confirm again.');
  };

  const handleEventLifecycleChange = (updatedEvent: Event) => {
    setEvents(prev => prev.map(event => event.id === updatedEvent.id ? updatedEvent : event));
    void invalidateDeviceSnapshots(cacheScope, ['events:list']).catch(() => {});
    setSundayServices(prev => prev.map(event => event.id === updatedEvent.id ? updatedEvent : event));
  };

  const homePreview = (loading || (cacheState === 'offline' && !events.length)) && !offlineMode && activeTab === 'upcoming' && desktopView === 'list'
    ? peekListSnapshot<UpcomingPreview>(cacheScope, 'events:home') : undefined;
  const displayedEvents = homePreview?.events ?? events;
  const today = startOfDay(lifecycleNow);
  const upcomingEvents = displayedEvents.filter(e => !isEventCompleted(e));
  const pastEvents = events.filter(e => isEventCompleted(e));
  const approvedLeaveToday = calendarEntries.filter(e => e.type === 'leave' && e.date === format(today, 'yyyy-MM-dd')).length;

  const matchesSearch = scheduleSearch(search);
  const filtered = displayedEvents.filter(event =>
    (activeTab === 'upcoming' ? !isEventCompleted(event) : isEventCompleted(event)) && matchesSearch(event));
  const calendarEvents = events.filter(event => matchesSearch(event));
  // Preserve the saved desktop preference without applying a hidden calendar
  // to portrait search results.
  const showCalendar = desktopView === 'calendar' && (!phone || widePhone);
  const listItems = getEventListItems(filtered, calendarEntries, format(today, 'yyyy-MM-dd'), activeTab === 'past', search);
  const hasResults = showCalendar ? calendarEvents.length > 0 : listItems.length > 0;
  const phoneViews = [
    { id: 'upcoming', label: 'Upcoming', count: upcomingEvents.length },
    { id: 'past', label: 'Past events', count: pastEvents.length },
    ...(widePhone ? [{ id: 'calendar' as const, label: 'Calendar', count: calendarEvents.length }] : []),
  ] as const;

  const showingPreview = Boolean(homePreview && filtered.length && !showCalendar);
  if (!showingPreview && (loading || visibleScope !== viewScope)) return <div className="page-container"><EventsSkeleton /></div>;

  return (
    <div className="events-theme page-container page-bottom-pad relative overflow-hidden bg-[#f6f8fb] text-slate-900 dark:bg-[#050505] dark:text-white">
      <div className="events-desktop-content relative mx-auto max-w-2xl space-y-5 px-4 pb-6 pt-4 sm:space-y-6 sm:px-6 sm:pt-5 md:max-w-[860px] md:px-8 lg:max-w-6xl xl:max-w-[1560px]">

        {cacheState === 'offline' && (
          <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
            {displayedEvents.length ? 'Showing saved events. The latest schedule is unavailable.' : 'The schedule could not be loaded.'}
            {!offlineMode && <button type="button" className="ml-2 font-bold" onClick={() => void fetchEvents()}>Retry</button>}
          </p>
        )}
        <DesktopPageHeading eyebrow="Schedule" title="Events" description="Plan services, review setlists, and see who is available." action={canCreateEvent ? (
          <div className="flex items-center gap-2">
            {scheduleButton}
            <button aria-haspopup="dialog" type="button" onClick={() => openCreateEvent()} className="desktop-create-event inline-flex h-10 items-center gap-2 px-4 text-[12px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
              <Plus className="h-4 w-4" /> Create Event
            </button>
          </div>
        ) : undefined} />
        {canShareSchedule && publicOpen && <PublicSchedule key={viewScope} events={events} onClose={closePublicSchedule} />}

        {/* ── Toolbar ── */}
        {phone ? (
          <div className="space-y-3">
            <div role="group" aria-label="Event timeframe" className="phone-timeframe">
              <motion.span
                aria-hidden="true"
                className="library-selection"
                style={{ width: `calc((100% - 6px) / ${phoneViews.length})` }}
                initial={false}
                animate={{ x: showCalendar ? '200%' : activeTab === 'upcoming' ? '0%' : '100%' }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 480, damping: 27, mass: 0.82 }}
              />
              {phoneViews.map(view => (
                <button key={view.id} type="button"
                  aria-pressed={showCalendar ? view.id === 'calendar' : view.id === activeTab}
                  onClick={() => {
                    if (view.id === 'calendar') setDesktopView('calendar');
                    else {
                      if (showCalendar) setDesktopView('list');
                      setActiveTab(view.id);
                    }
                  }}>
                  {view.label} <span>{view.count}</span>
                </button>
              ))}
            </div>
            <PhoneToolbar
              placeholder="Event, type or date"
              search={search}
              onSearch={setSearch}
              action={canCreateEvent && (
                <button type="button" className="phone-action" aria-label="New Event" aria-haspopup="dialog" onClick={() => openCreateEvent()}>
                  <Plus className="size-4" /> Add
                </button>
              )}
            />
            {scheduleButton}
            {widePhone && approvedLeaveToday > 0 && (
              <p className="text-xs text-orange-800 dark:text-orange-300">
                {approvedLeaveToday} team member{approvedLeaveToday === 1 ? '' : 's'} unavailable today.
              </p>
            )}
          </div>
        ) : (
          <motion.div
            {...fadeUp(0)}
            className="events-desktop-toolbar relative z-20 flex flex-col gap-3"
          >
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar max-[410px]:gap-1.5 max-[410px]:[&>button]:px-2 max-[410px]:[&>button]:gap-1" role="group" aria-label="Event timeframe">
              {(['upcoming', 'past'] as const).map(tab => {
                const active = activeTab === tab;
                const count = tab === 'upcoming' ? upcomingEvents.length : pastEvents.length;
                return (
                  <button
                    type="button"
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    aria-pressed={active}
                    className={`relative z-10 inline-flex h-11 shrink-0 touch-manipulation items-center justify-center gap-2 rounded-full px-4 text-[12px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] ${
                      desktopView === 'calendar' ? 'md:hidden' : ''
                    } ${
                      active
                        ? 'filter-selected'
                        : 'bg-white/[0.10] text-white hover:bg-white/[0.16]'
                    }`}
                  >
                    {tab === 'upcoming' ? 'Upcoming' : 'Past events'}
                    {count > 0 && (
                      <span className={`pointer-events-none text-[11px] px-1.5 py-0.5 rounded-md font-black ${
                        active
                          ? 'bg-black/15'
                          : 'bg-white/[0.10] text-white/58'
                      }`}>{count}</span>
                    )}
                  </button>
                );
              })}
              <span
                className={`hidden h-11 shrink-0 items-center justify-center gap-2 rounded-full filter-selected px-4 text-[12px] font-black ${
                  desktopView === 'calendar' ? 'md:inline-flex' : ''
                }`}
              >
                All events
                <span className="rounded-md bg-black/15 px-1.5 py-0.5 text-[11px] font-black">{calendarEvents.length}</span>
              </span>
              {canCreateEvent && (
                <button aria-haspopup="dialog"
                  onClick={() => openCreateEvent()}
                  className="desktop-create-event inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white/[0.10] px-4 text-[12px] font-black text-white transition-colors hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e] active:scale-[0.97] lg:hidden"
                >
                  <Plus className="h-3.5 w-3.5 max-[349px]:h-5 max-[349px]:w-5" /><span className="max-[349px]:sr-only">New Event</span>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {canShareSchedule && <div className="lg:hidden">{scheduleButton}</div>}
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500/80 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Event, type or date"
                  aria-label="Search events"
                  className="h-11 w-full rounded-[0.7rem] border border-white/[0.08] bg-[#101010] pl-10 pr-10 text-[13px] font-semibold text-white outline-none transition-all placeholder:text-white/65 focus:border-[#22c55e]/50 focus:bg-[#151515] focus:ring-4 focus:ring-emerald-500/10"
                />
                {search && (
                  <button onClick={() => setSearch('')} aria-label="Clear event search" className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-black/[0.04] hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e] dark:hover:bg-white/[0.06] dark:hover:text-gray-300">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="hidden shrink-0 items-center gap-1 rounded-[0.7rem] bg-white/[0.07] p-1 md:flex">
                {([
                  { value: 'list' as const, label: 'List', icon: List },
                  { value: 'calendar' as const, label: 'Calendar', icon: Calendar },
                ]).map(option => {
                  const Icon = option.icon;
                  const active = desktopView === option.value;
                  return (
                    <button
                      key={option.value}
                    type="button"
                    onClick={() => setDesktopView(option.value)}
                    aria-pressed={active}
                      className={`inline-flex h-9 items-center gap-2 rounded-[0.55rem] px-3 text-[12px] font-black transition-colors ${
                        active
                          ? 'bg-[#22c55e] text-black'
                          : 'text-white/58 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {(upcomingEvents.length === 0 || approvedLeaveToday > 0) && (
              <div className="hidden rounded-[0.75rem] bg-white/[0.045] px-3 py-2 text-[12px] font-semibold text-white/62 sm:block">
                {upcomingEvents.length === 0 && <span>No upcoming events are scheduled yet.</span>}
                {approvedLeaveToday > 0 && (
                  <span className="text-orange-800 dark:text-orange-300">
                    {approvedLeaveToday} team member{approvedLeaveToday === 1 ? '' : 's'} unavailable today.
                  </span>
                )}
              </div>
            )}
          </motion.div>
        )}
        {/* ── Content ── */}
        <div>
        {inactiveChecksUnavailable && activeTab === 'upcoming' && <p role="status" className="mb-3 text-xs text-amber-700 dark:text-amber-300">Inactive-member assignment checks are unavailable. Reconnect or return to this page to retry.</p>}
        {!hasResults ? (
          <EmptyState
            icon={<Calendar className="h-8 w-8" />}
            title="No events found"
            description={search ? 'Try a title, gathering type or date, such as Jan 3.' : activeTab === 'past' ? 'Completed events will appear here.' : 'Upcoming gatherings will appear here once scheduled.'}
            action={search
              ? <button type="button" className="btn-secondary min-h-11" onClick={() => setSearch('')}>Reset search</button>
              : canCreateEvent && cacheState === 'fresh' && activeTab !== 'past'
                ? <button type="button" aria-haspopup="dialog" onClick={() => openCreateEvent()} className="btn-primary"><Plus className="h-4 w-4" /> Create Event</button>
                : undefined}
          />
        ) : (
          <>
            {showCalendar ? (
              <motion.div {...fadeUp(0.1)} className="desktop-event-calendar hidden md:block">
                <CalendarGrid
                  events={calendarEvents}
                  searching={Boolean(search.trim())}
                  calendarEntries={calendarEntries}
                  songLeaderMap={songLeaderMap}
                  setlistInfoMap={setlistInfoMap}
                  onEventClick={openListedEvent}
                  onCreateEvent={canCreateEvent && cacheState === 'fresh' ? openCreateEvent : undefined}
                  onEventDateChange={canCreateEvent && cacheState === 'fresh' ? handleEventDateChange : undefined}
                />
              </motion.div>
            ) : (
              <motion.div {...fadeUp(0.1)} className="hidden lg:block">
                <EventDesktopCardGroups
                  items={listItems}
                  calendarEntries={calendarEntries}
                  songLeaderMap={songLeaderMap}
                  setlistInfoMap={setlistInfoMap}
                  onEventClick={openListedEvent}
                  onLifecycleChange={cacheState === 'fresh' ? handleEventLifecycleChange : undefined}
                  showPast={activeTab === 'past'}
                  inactiveAssignments={inactiveAssignments}
                  declinedAssignments={declinedAssignments}
                  availabilityState={availabilityState}
                />
              </motion.div>
            )}
            <div className={`touch-action-pan-y ${showCalendar ? 'md:hidden' : 'lg:hidden'}`}>
              <EventList items={listItems} calendarEntries={calendarEntries} songLeaderMap={songLeaderMap} setlistInfoMap={setlistInfoMap} onEventClick={openListedEvent} onLifecycleChange={cacheState === 'fresh' ? handleEventLifecycleChange : undefined} showPast={activeTab === 'past'} inactiveAssignments={inactiveAssignments} declinedAssignments={declinedAssignments} availabilityState={availabilityState} animateItems={false} />
            </div>
          </>
        )}
        </div>
      </div>

      {/* ── Create Modal ── */}
      <Modal open={showCreate} onClose={closeCreateEvent} title="Create Event" size="lg" hideHeader bodyClassName="!overflow-hidden !p-0 flex min-h-0 flex-col">
        <form onSubmit={handleCreate} className="flex min-h-0 flex-1 flex-col">
          <div className="relative shrink-0 overflow-hidden px-5 pt-6 pb-5 border-b border-black/[0.05] dark:border-white/[0.06]">
            <div
              className="pointer-events-none absolute inset-0 opacity-90"
              style={{
                background: 'linear-gradient(135deg, rgba(22,163,74,0.13), rgba(20,184,166,0.06) 42%, transparent 78%)',
              }}
            />
            <div className="relative flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="relative shrink-0">
                  <div
                    className="absolute inset-0 rounded-2xl"
                    style={{ background: 'radial-gradient(circle, rgba(22,163,74,0.34), transparent 70%)', filter: 'blur(10px)', transform: 'scale(1.45)' }}
                  />
                  <div
                    className="relative h-11 w-11 rounded-2xl flex items-center justify-center"
                    style={{ background: 'linear-gradient(145deg,#16a34a,#15803d)', boxShadow: '0 4px 14px rgba(22,163,74,0.35)' }}
                  >
                    <Calendar className="h-5 w-5 text-white" />
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-mono font-medium uppercase tracking-[0.22em] text-emerald-600 dark:text-emerald-400/80 mb-0.5">
                    Schedule
                  </p>
                  <h2 className="text-[1.35rem] font-black text-gray-900 dark:text-white leading-tight" style={{ letterSpacing: '-0.03em' }}>
                    Create Event
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCreateEvent}
                className="shrink-0 p-2 -mr-1 rounded-xl text-gray-400 hover:bg-white/70 dark:hover:bg-white/[0.07] hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-5 space-y-5 scrollbar-thin overscroll-contain">
            <section className="space-y-3.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 ring-1 ring-emerald-200/70 dark:ring-emerald-500/20">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <p className="section-label">Event Basics</p>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">Type</label>
                <Select value={form.event_type} onChange={handleEventTypeChange} options={availableEventTypes.map(t => ({ value: t, label: t }))} placeholder="Select type" />
              </div>

              {form.event_type === 'Custom' && (
                <div>
                  <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">Event Name</label>
                  <input
                    type="text"
                    value={customName}
                    onChange={e => setCustomName(e.target.value)}
                    placeholder="Enter event name"
                    className="input-field"
                    required
                  />
                </div>
              )}

              {['Sunday Service', 'LGTF (Midweek)', 'Prayer Meeting', 'Youth Recharge'].includes(form.event_type) && (
                <div>
                  <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">Song Leader</label>
                  <Select value={form.song_leader_id} onChange={v => setForm({ ...form, song_leader_id: v })} options={getSongLeaders().map(m => ({ value: m.id, label: `${m.first_name} ${m.last_name}${outMemberIdsForFormDate.has(m.id) ? ' — OUT' : ''}` }))} placeholder="Select song leader" />
                  {form.song_leader_id && outMemberIdsForFormDate.has(form.song_leader_id) && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-600 dark:text-red-300"><CalendarOff className="h-3.5 w-3.5" /> This song leader is Out on the event date.</p>
                  )}
                </div>
              )}

              {form.event_type === 'Sunday Service' && form.event_date && parseISO(form.event_date).getDay() === 0 && (
                <p className="text-xs text-gray-600 dark:text-gray-300">Your selections take priority. Available Sunday regulars fill remaining roles after you save.</p>
              )}

              {form.event_type === 'Rehearsals' && (
                <div>
                  <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">For Sunday Service</label>
                  <Select value={form.linked_event_id} onChange={async (v) => {
                    setForm({ ...form, linked_event_id: v });
                    if (v) {
                      const { data: la } = await supabase.from('event_assignments').select('user_id, role_id, roles(name, is_leadership)').eq('event_id', v);
                      const linkedAssignments = (la || []) as LinkedAssignmentRow[];
                      if (linkedAssignments.length > 0) {
                        setAssignmentRows(linkedAssignments
                          .filter(a => !a.roles?.is_leadership && a.roles?.name !== 'Song Leader')
                          .map(a => ({ user_id: a.user_id, role_id: a.role_id })));
                      }
                    } else { setAssignmentRows([]); }
                  }} options={sundayServices.map(e => ({ value: e.id, label: `${format(parseISO(e.event_date), 'MMM d, yyyy')} - ${e.title}` }))} placeholder="Select Sunday Service" />
                  {form.linked_event_id && assignmentRows.length > 0 && <p className="text-xs text-blue-600 dark:text-blue-400 mt-1.5">Team assignments auto-filled from the linked Sunday Service.</p>}
                </div>
              )}

              <div>
                <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">Date</label>
                <DatePicker value={form.event_date} onChange={handleDateChange} required />
              </div>

              <div>
                {['Rehearsals', 'Revamp Session', 'Custom'].includes(form.event_type) ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">Start Time</label>
                      <TimePicker value={form.start_time} onChange={v => setForm({ ...form, start_time: v })} required />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">End Time</label>
                      <TimePicker value={form.end_time} onChange={v => setForm({ ...form, end_time: v })} />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">Start Time</label>
                      <input type="text" value={form.start_time ? formatTime12Hour(form.start_time) : 'Auto-filled'} className="input-field bg-gray-50 dark:bg-white/[0.04] text-gray-500 dark:text-white/40" disabled />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-gray-600 dark:text-white/55 mb-1.5">End Time</label>
                      <input type="text" value={form.end_time ? formatTime12Hour(form.end_time) : 'Auto-filled'} className="input-field bg-gray-50 dark:bg-white/[0.04] text-gray-500 dark:text-white/40" disabled />
                    </div>
                  </div>
                )}
              </div>

              <SetlistRequiredToggle checked={form.setlist_required} onChange={setlist_required => setForm(previous => ({ ...previous, setlist_required }))} />
              {form.setlist_required && form.event_date && ['Sunday Service', 'LGTF (Midweek)', 'Prayer Meeting', 'Youth Recharge'].includes(form.event_type) && (
                <div className="rounded-2xl px-3.5 py-3 bg-sky-50 dark:bg-sky-500/[0.12] ring-1 ring-sky-200/80 dark:ring-sky-400/20">
                  <p className="text-[12px] font-medium text-sky-700 dark:text-sky-200">
                    <span className="font-black">Proposal Due:</span> {formatInTimeZone(parseISO(calculateProposalDueDate(form.event_date, form.event_type) || ''), 'Asia/Manila', "MMMM d, yyyy 'at' h:mm a")}
                  </p>
                </div>
              )}

            </section>

            <section className="pt-5 border-t border-black/[0.05] dark:border-white/[0.06]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-gray-100 dark:bg-white/[0.06] text-gray-500 dark:text-white/45 ring-1 ring-black/[0.04] dark:ring-white/[0.06]">
                    <Users className="h-3.5 w-3.5" />
                  </span>
                  <p className="section-label">Team Assignments</p>
                </div>
                <button type="button" onClick={addAssignmentRow} className="btn-ghost text-xs px-2.5 py-1.5"><Plus className="h-3.5 w-3.5" /> Add Member</button>
              </div>
              {assignmentRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-200 dark:border-white/[0.09] bg-gray-50/70 dark:bg-white/[0.03] py-6 text-center">
                  <p className="text-xs font-medium text-gray-400 dark:text-white/30">No team members assigned yet.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {assignmentRows.map((row, i) => {
                    const isAllMembersRole = roles.find(role => role.id === row.role_id)?.name === 'All Members';
                    return (
                    <div
                      key={i}
                      className="grid grid-cols-[minmax(0,1fr)_3rem] gap-2 rounded-2xl border border-gray-200/80 bg-white/70 p-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                    >
                      <div className="min-w-0 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Select value={row.role_id} onChange={v => updateAssignmentRow(i, 'role_id', v)} options={roles.filter(r => !r.is_leadership).map(r => ({ value: r.id, label: isParticipantRole(r.name) ? 'Participant' : r.name }))} placeholder="Select role" />
                        <Select
                          value={row.user_id}
                          onChange={v => updateAssignmentRow(i, 'user_id', v)}
                          options={isAllMembersRole
                            ? [{ value: ALL_MEMBERS_USER_ID, label: `All active members (${members.length})` }, ...members.map(m => ({ value: m.id, label: `${m.first_name} ${m.last_name}${outMemberIdsForFormDate.has(m.id) ? ' — OUT' : ''}` }))]
                            : getMembersForRole(row.role_id).map(m => ({ value: m.id, label: `${m.first_name} ${m.last_name}${outMemberIdsForFormDate.has(m.id) ? ' — OUT' : ''}` }))}
                          placeholder={row.role_id ? 'Select member' : 'Pick role first'}
                        />
                        {row.user_id === ALL_MEMBERS_USER_ID && isAllMembersRole && createEventConflictMembers.length > 0 ? (
                          <p className="sm:col-span-2 flex items-center gap-1.5 text-xs font-bold text-red-600 dark:text-red-300"><CalendarOff className="h-3.5 w-3.5" /> All Members includes {createEventConflictMembers.length} unavailable {createEventConflictMembers.length === 1 ? 'person' : 'people'}.</p>
                        ) : row.user_id && outMemberIdsForFormDate.has(row.user_id) ? (
                          <p className="sm:col-span-2 flex items-center gap-1.5 text-xs font-bold text-red-600 dark:text-red-300"><CalendarOff className="h-3.5 w-3.5" /> This member is Out on the event date.</p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeAssignmentRow(i)}
                        className="inline-flex min-h-[5.875rem] w-12 items-center justify-center rounded-xl bg-red-50 text-red-500 ring-1 ring-red-100 transition-colors hover:bg-red-100 hover:text-red-600 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/15 dark:hover:bg-red-500/15 sm:min-h-11"
                        aria-label={`Remove assignment ${i + 1}`}
                        title="Remove this assignment"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="sr-only">Remove this role and member assignment</span>
                      </button>
                    </div>
                    );
                  })}
                </div>
              )}
            </section>

            {hasCreateEventAvailabilityConflict && (
              <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-300 bg-red-50 p-3.5 text-red-800 dark:border-red-400/20 dark:bg-red-500/[0.09] dark:text-red-200">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-500/10"><CalendarOff className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <p className="text-sm font-black">Cannot create event with unavailable members</p>
                  <p className="mt-0.5 text-xs leading-relaxed opacity-80">{createEventConflictMembers.map(member => `${member.first_name} ${member.last_name}`).join(', ')} {createEventConflictMembers.length === 1 ? 'is' : 'are'} marked Out. Change the assignment to continue.</p>
                </div>
              </div>
            )}
          </div>

          <div
            className="z-20 flex shrink-0 items-center justify-center border-t border-black/[0.05] bg-gray-50/95 px-4 py-3 shadow-[0_-14px_28px_-24px_rgba(15,23,42,0.55)] backdrop-blur-xl dark:border-white/[0.06] dark:bg-[#1c1b1e]/95 sm:justify-end sm:px-5 sm:py-4"
            style={{ gap: '0.625rem', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
          >
            <button type="button" onClick={closeCreateEvent} className="btn-secondary h-12 flex-1 max-w-[10.75rem] sm:h-auto sm:flex-none sm:min-w-24">Cancel</button>
            <button
              type="submit"
              disabled={creating || hasCreateEventAvailabilityConflict}
              className="btn-primary h-12 flex-1 max-w-[10.75rem] disabled:cursor-not-allowed disabled:opacity-45 sm:h-auto sm:flex-none sm:min-w-32"
              style={{ backgroundColor: '#15803d' }}
            >
              {creating ? 'Creating...' : 'Create Event'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
