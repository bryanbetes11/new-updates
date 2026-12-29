import { useDesktopListScroll, useDesktopListState } from '../hooks/useDesktopListState';
import { ServicePrep } from '../components/ServicePrep';
import { TeamPlanning } from '../components/TeamPlanning';
import { ServiceFollowUps } from '../components/ServiceFollowUps';
import { DesktopAgenda } from '../components/DesktopAgenda';
import { isDesktopLayout, useDesktopLayout } from '../hooks/usePhoneLayout';
import { useEffect, useState, useCallback, useRef } from 'react';
import { MESSENGER_ENABLED } from '../lib/features';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { format, formatDistanceToNow, parseISO } from 'date-fns';
import { motion, type Variants } from 'framer-motion';
import { Calendar, Clock, Music, ChevronRight, Megaphone, Trash2, ListChecks, ArrowLeftRight, Check, X, RefreshCw, MoreHorizontal, Upload, UserPlus, MessageCircle, UserX, Shield, AlertCircle, CheckCircle2, type LucideIcon } from 'lucide-react';
import { activeLeaveFilter, leaveTypesFilter } from '../lib/leaveQueue';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { DashboardSkeleton } from '../components/LoadingSpinner';
import { formatTime12Hour } from '../lib/timeFormat';
import { Modal } from '../components/Modal';
import { EventLandscape, ShortcutArt } from '../components/DashboardArtwork';
import { EventArtwork } from '../components/EventArtwork';
import { SongArtwork } from '../components/SongArtwork';
import { Avatar } from '../components/Avatar';
import { HomeAppUpdateCard } from '../components/HomeAppUpdateCard';
import { hasArtworkArtist } from '../lib/songArtworkEligibility';
import { usesSessionLists } from '../lib/nativePlatform';
import { linkEventCards, shouldReplaceSetlistInfo, warmCardImages, type EventCards } from '../lib/eventCardPreview';
import { deviceCacheScope, listCacheScope, readDeviceSnapshot, writeDeviceSnapshot } from '../lib/deviceCache';
import { getEventPreparationHighlight, type EventPreparationHighlight, type EventPreparationInput } from '../lib/eventPreparation';
import { isSetlistMeaningfullyCreated } from '../lib/setlistPersistence';
import { getAnnouncementPreview } from '../lib/announcementPreview';
import { describeSetlistReviewAge } from '../lib/setlistReviewAge';
import type { Event, EventAssignment, Setlist, Announcement, UserAvailability, SwapRequest } from '../types';


const container: Variants = {
  initial: {},
  animate: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
};
const item: Variants = {
  initial: { opacity: 0, y: 12 },
  animate: {
    opacity: 1, y: 0,
    transition: { duration: 0.42, ease: [0.16, 1, 0.3, 1] },
  },
};

const MANILA_TIMEZONE = 'Asia/Manila';
const DASHBOARD_REQUEST_TIMEOUT_MS = 8000;
type DashboardEventCard = Pick<Event, 'title' | 'event_date' | 'start_time' | 'event_type' | 'id'> & { location?: string };
type DashboardHubFilter = 'all' | 'week' | 'serving' | 'team';
type DashboardMemberSummary = { id: string; first_name?: string | null; last_name?: string | null; gender?: string | null };
type DashboardLeaderProfile = Omit<DashboardMemberSummary, 'id'>;
type DashboardSongLeaderAssignment = {
  event_id: string;
  profiles?: DashboardLeaderProfile | DashboardLeaderProfile[] | null;
};
type DashboardSongArtwork = {
  id: string;
  song_id?: string | null;
  position?: number | null;
  youtube_url?: string | null;
  songs?: {
    id?: string | null;
    title?: string | null;
    artist?: string | null;
    youtube_url?: string | null;
  } | Array<{
    id?: string | null;
    title?: string | null;
    artist?: string | null;
    youtube_url?: string | null;
  }> | null;
};
type DashboardArtworkSongRecord = {
  id?: string | null;
  title?: string | null;
  artist?: string | null;
  youtube_url?: string | null;
};
type DashboardSetlistArtwork = {
  created_at: string;
  submitted_at: string | null;
  event_id?: string | null;
  status?: string | null;
  setlist_songs?: DashboardSongArtwork[] | null;
};
type DashboardPreparationAssignment = {
  event_id: string;
  status: EventAssignment['status'];
  roles?: { name?: string | null } | Array<{ name?: string | null }> | null;
};
type DashboardWeekSong = {
  key: string;
  title: string;
  artist: string;
  youtubeUrl?: string | null;
  song: DashboardSongArtwork;
};
type PendingReviewSetlist = Setlist & {
  events?: Pick<Event, 'id' | 'title' | 'event_date' | 'event_type'>;
  setlist_songs?: Array<DashboardSongArtwork>;
};

type DashboardDataSection = 'events' | 'assignments' | 'setlists' | 'announcements' | 'availability';

type DashboardAttentionItem = {
  id: string;
  title: string;
  detail: string;
  path: string;
  detailPath?: string;
  icon: LucideIcon;
  urgent?: boolean;
};

type DashboardSnapshot = {
  cachedAt: number;
  upcomingEvents: Event[];
  eventLeaderMap: Record<string, string>;
  eventArtworkMap: Record<string, string[]>;
  eventArtworkSongsMap: Record<string, DashboardSongArtwork[]>;
  eventPreparationSourceMap: Record<string, EventPreparationInput>;
  myAssignments: EventAssignment[];
  pendingSetlists: PendingReviewSetlist[];
  recentAnnouncements: Announcement[];
  unavailableMembers: UserAvailability[];
  pendingLeaveCount: number;
  stats: { total: number; confirmed: number; pending: number };
};

const DASHBOARD_CACHE_TTL_MS = 2 * 60_000;
const dashboardSnapshotCache = new Map<string, DashboardSnapshot>();

function readDismissedSwapIds(storageKey: string | null) {
  if (!storageKey || typeof window === 'undefined') return new Set<string>();
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
    return new Set<string>(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set<string>();
  }
}

function getDashboardSnapshot(cacheKey: string | null) {
  if (!cacheKey) return null;
  const snapshot = dashboardSnapshotCache.get(cacheKey);
  if (!snapshot) return null;
  if (Date.now() - snapshot.cachedAt > DASHBOARD_CACHE_TTL_MS) {
    dashboardSnapshotCache.delete(cacheKey);
    return null;
  }
  return snapshot;
}

function SwapOutcomeBoard({
  isSub,
  requesterName,
  targetName,
  requesterAssignment,
  targetAssignment,
}: {
  isSub: boolean;
  requesterName: string;
  targetName: string;
  requesterAssignment?: (EventAssignment & { events?: Event; roles?: { name?: string | null } }) | null;
  targetAssignment?: (EventAssignment & { events?: Event; roles?: { name?: string | null } }) | null;
}) {
  const requesterRole = requesterAssignment?.roles?.name || 'Team';
  const requesterDate = requesterAssignment?.events?.event_date ? format(parseISO(requesterAssignment.events.event_date), 'MMM d') : 'Date TBD';
  const targetRole = targetAssignment?.roles?.name || 'Team';
  const targetDate = targetAssignment?.events?.event_date ? format(parseISO(targetAssignment.events.event_date), 'MMM d') : 'Date TBD';

  return (
    <div className="mb-3 rounded-[0.7rem] border border-[#1DB954]/15 bg-black/25 px-3 py-2.5">
      <p className="mb-2 text-[8px] font-black uppercase tracking-[0.18em] text-[#1DB954]">Final schedule</p>
      <div className={`grid gap-2 ${isSub ? 'grid-cols-1' : 'grid-cols-2'}`}>
        <div className="min-w-0 rounded-[0.6rem] border border-white/[0.07] bg-[#202020] px-3 py-2">
          <p className="text-[9px] font-black uppercase tracking-[0.12em] text-white/35">{requesterDate}</p>
          <p className="mt-1 truncate text-[14px] font-black leading-tight text-white">{targetName}</p>
          <p className="mt-0.5 truncate text-[10px] font-semibold text-[#1DB954]">{requesterRole}</p>
        </div>
        {!isSub && (
          <div className="min-w-0 rounded-[0.6rem] border border-[#1DB954]/20 bg-[#1DB954]/[0.08] px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[#1DB954]">{targetDate}</p>
            <p className="mt-1 truncate text-[14px] font-black leading-tight text-white">{requesterName}</p>
            <p className="mt-0.5 truncate text-[10px] font-semibold text-[#1DB954]">{targetRole}</p>
          </div>
        )}
      </div>
    </div>
  );
}

async function withDashboardTimeout<T>(request: PromiseLike<T>, fallback: T, label: string, onFailure?: () => void): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timeoutId = setTimeout(() => {
      console.warn(`[Dashboard] ${label} timed out; rendering with fallback data.`);
      onFailure?.();
      resolve(fallback);
    }, DASHBOARD_REQUEST_TIMEOUT_MS);
  });

  try {
    return await Promise.race([Promise.resolve(request), timeout]);
  } catch (error) {
    console.error(`[Dashboard] ${label} failed:`, error);
    onFailure?.();
    return fallback;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function DashboardEmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}) {
  return (
    <div className={`flex w-full flex-col items-center justify-center text-center ${compact ? 'px-3 py-5' : 'px-5 py-8'}`}>
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] text-[#22c55e]">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-3 text-[13px] font-black text-white">{title}</p>
      <p className="mt-1 max-w-[280px] text-[11px] font-semibold leading-relaxed text-white/45">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-3 inline-flex min-h-9 items-center justify-center rounded-full border border-[#22c55e]/25 bg-[#22c55e]/10 px-4 text-[11px] font-black text-[#22c55e] transition-colors hover:bg-[#22c55e]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e]"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function DashboardAttentionPanel({
  items,
  onNavigate,
  className = '',
}: {
  items: DashboardAttentionItem[];
  onNavigate: (path: string) => void;
  className?: string;
}) {
  return (
    <section aria-label="Needs your attention" className={`min-w-0 ${className}`}>
      <h2 className="mb-1 flex min-h-11 items-center text-[18px] font-black text-slate-900 dark:text-white">
        Needs Your Attention
      </h2>
      {items.length > 0 ? (
        <ul>
          {items.map(({ id, path, icon: Icon, title, detail, urgent }) => (
            <li key={id} className="group">
              <button
                type="button"
                onClick={() => onNavigate(path)}
                className="flex w-full items-center gap-3 !bg-none text-left transition-opacity active:opacity-60 focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${urgent
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300'}`}>
                  <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2 border-b border-slate-200 py-3.5 group-last:border-transparent dark:border-white/10 dark:group-last:border-transparent">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold leading-5 text-slate-900 dark:text-white">{title}</span>
                    <span className="mt-1 block text-[12px] font-medium leading-4 text-slate-600 dark:text-slate-400">{detail}</span>
                  </span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 dark:text-slate-500" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <DashboardEmptyState
          icon={CheckCircle2}
          title="You're all caught up"
          description="New confirmations and approvals will appear here."
          compact
        />
      )}
    </section>
  );
}

function getManilaTodayKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function getManilaEventDateTime(eventDate: string, timeValue: string | null | undefined) {
  if (!timeValue) return new Date(`${eventDate}T23:59:59+08:00`);
  return new Date(`${eventDate}T${timeValue}+08:00`);
}

function compareEventsByDateTime(a: Event, b: Event) {
  return getManilaEventDateTime(a.event_date, a.start_time).getTime() - getManilaEventDateTime(b.event_date, b.start_time).getTime();
}

function compareAssignmentsByEventDateTime(a: EventAssignment, b: EventAssignment) {
  if (!a.events || !b.events) return 0;
  return compareEventsByDateTime(a.events, b.events);
}

function formatDashboardLeaderName(profile: { first_name?: string | null; last_name?: string | null; gender?: string | null }) {
  const firstName = profile.first_name?.trim();
  const lastName = profile.last_name?.trim();
  if (!firstName && !lastName) return '';

  const prefix = profile.gender === 'male' ? 'Bro.' : profile.gender === 'female' ? 'Sis.' : '';
  const name = [firstName, lastName].filter(Boolean).join(' ');
  return prefix ? `${prefix} ${name}` : name;
}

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

function getDashboardArtworkSong(song: DashboardSongArtwork) {
  if (!song.songs) return null;
  return Array.isArray(song.songs) ? song.songs[0] || null : song.songs;
}

function hydrateDashboardArtworkSongs(setlistSongs: DashboardSongArtwork[] | null | undefined, songsById: Map<string, DashboardArtworkSongRecord>) {
  return (setlistSongs || []).map((song) => {
    if (getDashboardArtworkSong(song) || !song.song_id) return song;
    const fallbackSong = songsById.get(song.song_id);
    return fallbackSong ? { ...song, songs: fallbackSong } : song;
  });
}

function getSongListenUrl(song: DashboardSongArtwork) {
  const nestedSong = getDashboardArtworkSong(song);
  const youtubeUrl = song.youtube_url || nestedSong?.youtube_url;
  if (youtubeUrl?.trim()) return youtubeUrl.trim();

  const searchTerm = [nestedSong?.title?.trim(), nestedSong?.artist?.trim()].filter(Boolean).join(' ');
  if (!searchTerm) return '/songs';
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}`;
}

async function fetchPublicSongArtwork(song: DashboardSongArtwork) {
  const nestedSong = getDashboardArtworkSong(song);
  const title = nestedSong?.title?.trim();
  const artist = nestedSong?.artist?.trim();
  if (!title || !hasArtworkArtist(artist)) return null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1800);

  try {
    const searchTerm = [title, artist].filter(Boolean).join(' ');
    const deezerParams = new URLSearchParams({ q: searchTerm, limit: '1' });
    const deezerResponse = await fetch(`https://api.deezer.com/search?${deezerParams.toString()}`, {
      signal: controller.signal,
    });
    if (deezerResponse.ok) {
      const deezerData = await deezerResponse.json() as {
        data?: Array<{ album?: { cover_big?: string; cover_medium?: string; cover_xl?: string } }>;
      };
      const deezerArtwork = deezerData.data?.[0]?.album?.cover_big || deezerData.data?.[0]?.album?.cover_medium || deezerData.data?.[0]?.album?.cover_xl;
      if (deezerArtwork) return deezerArtwork;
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
    if (!iTunesResponse.ok) return null;
    const iTunesData = await iTunesResponse.json() as { results?: Array<{ artworkUrl100?: string; artworkUrl60?: string }> };
    return normalizeArtworkUrl(iTunesData.results?.[0]?.artworkUrl100 || iTunesData.results?.[0]?.artworkUrl60);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function getSongArtworkUrls(setlistSongs?: DashboardSongArtwork[] | null) {
  if (!setlistSongs) return [];

  const seen = new Set<string>();
  const orderedSongs = setlistSongs
    .slice()
    .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
    .filter(song => hasArtworkArtist(getDashboardArtworkSong(song)?.artist))
    .slice(0, 4);

  const youtubeUrls = orderedSongs
    .map(song => getYouTubeThumbnailUrl(song.youtube_url || getDashboardArtworkSong(song)?.youtube_url))
    .filter((url): url is string => {
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    });

  if (usesSessionLists() || youtubeUrls.length >= 4) return youtubeUrls;

  const publicUrls = await Promise.all(orderedSongs.map(fetchPublicSongArtwork));
  publicUrls.forEach((url) => {
    if (url && !seen.has(url)) {
      seen.add(url);
      youtubeUrls.push(url);
    }
  });

  return youtubeUrls.slice(0, 4);
}

export function Dashboard() {
  const { user, profile } = useAuth();
  return <AccountDashboard key={`${user?.id || ''}:${profile?.org_id || ''}`} />;
}

function AccountDashboard() {
  const desktop = useDesktopLayout();
  const { user, profile, offlineMode, isLeader, canApproveLeave, isOrgAdmin, isPlatformOwner, isProductionDirector, capabilities } = useAuth();
  const cacheScope = deviceCacheScope(user?.id, profile?.org_id);
  const listScope = listCacheScope(user?.id, profile?.org_id);
  const dashboardKey = user?.id && profile?.org_id ? `${user.id}:${profile.org_id}` : null;
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  // The dashboard has two slots for ServicePrep. Keep its portaled dialog mounted
  // while planning so a resize or tablet rotation doesn't discard a selection.
  const planningOpen = new URLSearchParams(location.search).has('planning');
  const [prepOnDesktop, setPrepOnDesktop] = useState(desktop);
  useEffect(() => {
    if (!planningOpen) setPrepOnDesktop(desktop);
  }, [desktop, planningOpen]);
  const openDesktopDetail = (path: string) => navigate(path, { state: { fromList: true, returnTo: '/dashboard', backgroundLocation: location } });
  const cachedDashboard = getDashboardSnapshot(dashboardKey);
  const hadCachedDashboardRef = useRef(Boolean(cachedDashboard));
  const [loading, setLoading] = useState(!cachedDashboard);
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>(() => cachedDashboard?.upcomingEvents || []);
  const [eventLeaderMap, setEventLeaderMap] = useState<Record<string, string>>(() => cachedDashboard?.eventLeaderMap || {});
  const [eventArtworkMap, setEventArtworkMap] = useState<Record<string, string[]>>(() => cachedDashboard?.eventArtworkMap || {});
  const [eventArtworkSongsMap, setEventArtworkSongsMap] = useState<Record<string, DashboardSongArtwork[]>>(() => cachedDashboard?.eventArtworkSongsMap || {});
  const [eventPreparationSourceMap, setEventPreparationSourceMap] = useState<Record<string, EventPreparationInput>>(() => cachedDashboard?.eventPreparationSourceMap || {});
  const [myAssignments, setMyAssignments] = useState<EventAssignment[]>(() => cachedDashboard?.myAssignments || []);
  const [pendingSetlists, setPendingSetlists] = useState<PendingReviewSetlist[]>(() => cachedDashboard?.pendingSetlists || []);
  const [recentAnnouncements, setRecentAnnouncements] = useState<Announcement[]>(() => cachedDashboard?.recentAnnouncements || []);
  const [unavailableMembers, setUnavailableMembers] = useState<UserAvailability[]>(() => cachedDashboard?.unavailableMembers || []);
  const [pendingLeaveCount, setPendingLeaveCount] = useState(() => cachedDashboard?.pendingLeaveCount || 0);
  const [stats, setStats] = useState(() => cachedDashboard?.stats || { total: 0, confirmed: 0, pending: 0 });
  const [incomingSwapRequests, setIncomingSwapRequests] = useState<SwapRequest[]>([]);
  const [leadershipSwapRequests, setLeadershipSwapRequests] = useState<SwapRequest[]>([]);
  const [sentSwapRequests, setSentSwapRequests] = useState<SwapRequest[]>([]);
  const dismissedSwapStorageKey = user ? `servesync_dashboard_dismissed_swaps_${user.id}` : null;
  const [dismissedSwapIds, setDismissedSwapIds] = useState<Set<string>>(() => readDismissedSwapIds(dismissedSwapStorageKey));
  const dismissedSwapIdsRef = useRef(dismissedSwapIds);
  const [respondingSwap, setRespondingSwap] = useState<string | null>(null);
  const [remindingSwap, setRemindingSwap] = useState<string | null>(null);
  const [selectedUnavailability, setSelectedUnavailability] = useState<UserAvailability | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [now, setNow] = useState(new Date());
  const [pullRefreshDistance, setPullRefreshDistance] = useState(0);
  const [isRefreshingApp, setIsRefreshingApp] = useState(false);
  const [activeHubFilter, setActiveHubFilter] = useDesktopListState<DashboardHubFilter>('filter', 'all');
  useDesktopListScroll(!loading);
  const [dashboardLoadIssues, setDashboardLoadIssues] = useState<Set<DashboardDataSection>>(() => new Set());

  useEffect(() => {
    if (!offlineMode || !cacheScope) return;
    let active = true;
    void readDeviceSnapshot<DashboardSnapshot>(cacheScope, 'dashboard:home').then(saved => {
      if (!active) return;
      if (saved) {
        const value = saved.value;
        setUpcomingEvents(value.upcomingEvents);
        setEventLeaderMap(value.eventLeaderMap);
        setEventArtworkMap(value.eventArtworkMap);
        setEventArtworkSongsMap(value.eventArtworkSongsMap);
        setEventPreparationSourceMap(value.eventPreparationSourceMap);
        setMyAssignments(value.myAssignments);
        setPendingSetlists(value.pendingSetlists);
        setRecentAnnouncements(value.recentAnnouncements);
        setUnavailableMembers(value.unavailableMembers);
        setPendingLeaveCount(value.pendingLeaveCount);
        setStats(value.stats);
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [cacheScope, offlineMode]);
  const pullRefreshDistanceRef = useRef(0);
  const refreshInFlightRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const next = readDismissedSwapIds(dismissedSwapStorageKey);
    dismissedSwapIdsRef.current = next;
    setDismissedSwapIds(next);
  }, [dismissedSwapStorageKey]);

  const fetchIncomingSwaps = useCallback(async () => {
    if (!user) return;
    const shouldLoadLeadershipApprovals = isLeader || isOrgAdmin;
    const incomingPromise = supabase
      .from('user_availability')
      .select(`
        *,
        requester:user_id(id, first_name, last_name, nickname, gender, avatar_url),
        requester_assignment:requester_assignment_id(*, events(*), roles(*)),
        target_assignment:target_assignment_id(*, events(*), roles(*))
      `)
      .eq('target_id', user.id)
      .in('request_type', ['sub', 'swap'])
      .eq('status', 'pending')
      .is('target_response_at', null)
      .order('created_at', { ascending: false });

    const leadershipPromise = shouldLoadLeadershipApprovals
      ? supabase
          .from('user_availability')
          .select(`
            *,
            requester:user_id(id, first_name, last_name, nickname, gender, avatar_url),
            target:target_id(id, first_name, last_name, nickname, gender, avatar_url),
            requester_assignment:requester_assignment_id(*, events(*), roles(*)),
            target_assignment:target_assignment_id(*, events(*), roles(*))
          `)
          .in('request_type', ['sub', 'swap'])
          .eq('status', 'pending')
          .not('target_response_at', 'is', null)
          .order('created_at', { ascending: true })
          .limit(3)
      : Promise.resolve({ data: [] });

    const sentPromise = supabase
      .from('user_availability')
      .select(`
        *,
        target:target_id(id, first_name, last_name, nickname, gender, avatar_url),
        requester_assignment:requester_assignment_id(*, events(*), roles(*)),
        target_assignment:target_assignment_id(*, events(*), roles(*))
      `)
      .eq('user_id', user.id)
      .in('request_type', ['sub', 'swap'])
      .is('requester_dashboard_dismissed_at', null)
      .order('created_at', { ascending: false })
      .limit(8);

    const [incomingRes, leadershipRes, sentRes] = await Promise.all([incomingPromise, leadershipPromise, sentPromise]);
    setIncomingSwapRequests((incomingRes.data || []) as SwapRequest[]);
    setLeadershipSwapRequests((leadershipRes.data || []) as SwapRequest[]);
    setSentSwapRequests(((sentRes.data || []) as SwapRequest[]).filter(req => !dismissedSwapIdsRef.current.has(req.id)));
  }, [user, isLeader, isOrgAdmin]);

  const loadDashboardData = useCallback(async (options?: { silent?: boolean }) => {
    if (!user) return;
    const today = getManilaTodayKey();
    const silent = options?.silent ?? false;

    if (!silent) setLoading(true);

    try {
      const loadIssues = new Set<DashboardDataSection>();
      const markIssue = (section: DashboardDataSection) => () => loadIssues.add(section);
      const emptyList = {
        data: [],
        error: null,
        count: 0,
        status: 200,
        statusText: 'OK',
      };
      const [eventsRes, assignRes, setlistsRes, announcementsRes, unavailableRes, pendingLeaveRes, songLeadersRes, membersRes] = await Promise.all([
        withDashboardTimeout(
          supabase.from('events').select('*').gte('event_date', today).order('event_date').limit(12),
          emptyList,
          'Upcoming events',
          markIssue('events'),
        ),
        withDashboardTimeout(
          supabase.from('event_assignments').select('*, events(*), roles(*)').eq('user_id', user.id).order('created_at', { ascending: false }),
          emptyList,
          'My assignments',
          markIssue('assignments'),
        ),
        withDashboardTimeout(
          supabase
            .from('setlists')
            .select('*, events(id, title, event_date, event_type), setlist_songs(id, song_id, position, youtube_url, songs(id, title, artist, youtube_url))')
            .eq('status', 'pending_review')
            .order('created_at', { ascending: false }),
          emptyList,
          'Pending setlists',
          markIssue('setlists'),
        ),
        withDashboardTimeout(
          supabase.from('announcements').select('*, profiles!announcements_created_by_fkey(first_name, last_name, avatar_url)').order('created_at', { ascending: false }).limit(3),
          emptyList,
          'Recent announcements',
          markIssue('announcements'),
        ),
        withDashboardTimeout(
          supabase.from('user_availability').select('*, profiles!user_availability_user_id_fkey(first_name, last_name, nickname, avatar_url)').eq('status', 'approved').or(`unavailable_date.gte.${today},end_date.gte.${today}`).order('created_at', { ascending: true }),
          emptyList,
          'Unavailable members',
          markIssue('availability'),
        ),
        canApproveLeave
          ? withDashboardTimeout(
              supabase.from('user_availability').select('id', { count: 'exact', head: true }).eq('status', 'pending').or(leaveTypesFilter).or(activeLeaveFilter()),
              emptyList,
              'Pending leave count',
            )
          : Promise.resolve({ count: 0 }),
        withDashboardTimeout(
          supabase.from('event_assignments').select('event_id, profiles(first_name, last_name, gender), roles!inner(name)').eq('roles.name', 'Song Leader'),
          emptyList,
          'Dashboard song leaders',
        ),
        withDashboardTimeout(
          supabase.from('profiles').select('id, first_name, last_name, gender'),
          emptyList,
          'Dashboard member names',
        ),
      ]);

      if (eventsRes.error) loadIssues.add('events');
      if (assignRes.error) loadIssues.add('assignments');
      if (setlistsRes.error) loadIssues.add('setlists');
      if (announcementsRes.error) loadIssues.add('announcements');
      if (unavailableRes.error) loadIssues.add('availability');
      setDashboardLoadIssues(new Set(loadIssues));

      const events = ((eventsRes.data || []) as Event[]).slice().sort(compareEventsByDateTime);
      setUpcomingEvents(events);

      const leaderMap: Record<string, string> = {};
      ((songLeadersRes.data || []) as DashboardSongLeaderAssignment[]).forEach((assignment) => {
        const profile = Array.isArray(assignment.profiles) ? assignment.profiles[0] : assignment.profiles;
        const name = profile ? formatDashboardLeaderName(profile) : '';
        if (name) leaderMap[assignment.event_id] = name;
      });

      const memberNameById = new Map(
        ((membersRes.data || []) as DashboardMemberSummary[])
          .map(member => [member.id, formatDashboardLeaderName(member)])
          .filter((entry): entry is [string, string] => Boolean(entry[1]))
      );
      events.forEach(event => {
        if (!leaderMap[event.id] && event.song_leader_id) {
          const directLeaderName = memberNameById.get(event.song_leader_id);
          if (directLeaderName) leaderMap[event.id] = directLeaderName;
        }
      });
      events.forEach(event => {
        if (!leaderMap[event.id] && event.linked_event_id && leaderMap[event.linked_event_id]) {
          leaderMap[event.id] = leaderMap[event.linked_event_id];
        }
      });
      setEventLeaderMap(leaderMap);

      const assignments = (assignRes.data || []) as EventAssignment[];
      const nowForAssignments = new Date();
      const upcomingAssignments = assignments.filter(a => a.events && getManilaEventDateTime(a.events.event_date, a.events.start_time) >= nowForAssignments);
      upcomingAssignments.sort(compareAssignmentsByEventDateTime);
      setMyAssignments(upcomingAssignments);
      setPendingSetlists((setlistsRes.data || []) as PendingReviewSetlist[]);
      setRecentAnnouncements((announcementsRes.data || []) as Announcement[]);
      setUnavailableMembers((unavailableRes.data || []) as UserAvailability[]);
      setPendingLeaveCount(pendingLeaveRes.count || 0);
      setStats({ total: upcomingAssignments.length, confirmed: upcomingAssignments.filter(a => a.status === 'confirmed').length, pending: upcomingAssignments.filter(a => a.status === 'pending').length });

      // Artwork is optional enrichment. Show the useful dashboard immediately,
      // then let thumbnails resolve without holding the whole page skeleton open.
      const previousSnapshot = dashboardKey ? dashboardSnapshotCache.get(dashboardKey) : null;
      const snapshot: DashboardSnapshot = {
        cachedAt: Date.now(),
        upcomingEvents: events,
        eventLeaderMap: leaderMap,
        eventArtworkMap: previousSnapshot?.eventArtworkMap || {},
        eventArtworkSongsMap: previousSnapshot?.eventArtworkSongsMap || {},
        eventPreparationSourceMap: previousSnapshot?.eventPreparationSourceMap || {},
        myAssignments: upcomingAssignments,
        pendingSetlists: (setlistsRes.data || []) as PendingReviewSetlist[],
        recentAnnouncements: (announcementsRes.data || []) as Announcement[],
        unavailableMembers: (unavailableRes.data || []) as UserAvailability[],
        pendingLeaveCount: pendingLeaveRes.count || 0,
        stats: {
          total: upcomingAssignments.length,
          confirmed: upcomingAssignments.filter(a => a.status === 'confirmed').length,
          pending: upcomingAssignments.filter(a => a.status === 'pending').length,
        },
      };
      if (dashboardKey) dashboardSnapshotCache.set(dashboardKey, snapshot);
      if (loadIssues.size === 0) void writeDeviceSnapshot(cacheScope, 'dashboard:home', snapshot);
      if (!silent) setLoading(false);

      const artworkEventIds = Array.from(new Set(
        events
          .flatMap(event => [event.id, event.linked_event_id])
          .filter((id): id is string => Boolean(id))
      ));
      const [eventSetlistsRes, preparationAssignmentsRes] = artworkEventIds.length > 0
        ? await Promise.all([
            withDashboardTimeout(
              supabase
                .from('setlists')
                .select('event_id, status, created_at, submitted_at, setlist_songs(id, song_id, position, youtube_url, songs(id, title, artist, youtube_url))')
                .in('event_id', artworkEventIds),
              emptyList,
              'Dashboard event song artwork',
              markIssue('setlists'),
            ),
            withDashboardTimeout(
              supabase
                .from('event_assignments')
                .select('event_id, status, roles(name)')
                .in('event_id', artworkEventIds),
              emptyList,
              'Dashboard event preparation assignments',
              markIssue('assignments'),
            ),
          ])
        : [emptyList, emptyList];

      if (eventSetlistsRes.error) loadIssues.add('setlists');
      if (preparationAssignmentsRes.error) loadIssues.add('assignments');
      setDashboardLoadIssues(new Set(loadIssues));

      const eventSetlistRows = (eventSetlistsRes.data || []) as DashboardSetlistArtwork[];
      const preparationSourceMap = events.reduce<Record<string, EventPreparationInput>>((map, event) => {
        map[event.id] = {
          assignmentCount: 0,
          teamAssignmentCount: 0,
          pendingAssignmentCount: 0,
          declinedAssignmentCount: 0,
          setlistStatuses: [],
        };
        return map;
      }, {});
      ((preparationAssignmentsRes.data || []) as DashboardPreparationAssignment[]).forEach((assignment) => {
        const preparation = preparationSourceMap[assignment.event_id];
        if (!preparation) return;
        const assignmentRole = Array.isArray(assignment.roles) ? assignment.roles[0] : assignment.roles;
        preparation.assignmentCount += 1;
        if (assignmentRole?.name !== 'Song Leader') preparation.teamAssignmentCount = (preparation.teamAssignmentCount || 0) + 1;
        if (assignment.status === 'pending') preparation.pendingAssignmentCount += 1;
        if (assignment.status === 'declined') preparation.declinedAssignmentCount += 1;
      });
      eventSetlistRows.forEach((setlist) => {
        const preparation = setlist.event_id ? preparationSourceMap[setlist.event_id] : undefined;
        if (preparation && setlist.status && isSetlistMeaningfullyCreated(setlist)) preparation.setlistStatuses.push(setlist.status);
      });
      setEventPreparationSourceMap(preparationSourceMap);
      const artworkSongIds = Array.from(new Set(
        eventSetlistRows.flatMap((setlist) =>
          (setlist.setlist_songs || [])
            .filter(song => !getDashboardArtworkSong(song))
            .map((song) => song.song_id)
            .filter((id): id is string => Boolean(id))
        )
      ));
      const artworkSongsById = new Map<string, DashboardArtworkSongRecord>();
      if (artworkSongIds.length > 0) {
        const artworkSongsRes = await withDashboardTimeout(
          supabase.from('songs').select('id, title, artist, youtube_url').in('id', artworkSongIds),
          emptyList,
          'Dashboard artwork song fallback',
        );
        ((artworkSongsRes.data || []) as DashboardArtworkSongRecord[]).forEach((song) => {
          if (song.id) artworkSongsById.set(song.id, song);
        });
      }

      const sets: EventCards['sets'] = {};
      const artworkByEventId: Record<string, string[]> = {};
      const artworkSongsByEventId: Record<string, DashboardSongArtwork[]> = {};
      await Promise.all(eventSetlistRows.map(async (setlist) => {
        if (!setlist.event_id) return;
        const hydratedSongs = hydrateDashboardArtworkSongs(setlist.setlist_songs, artworkSongsById);
        const orderedSongs = hydratedSongs
          .slice()
          .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
          .slice(0, 4);
        const urls = await getSongArtworkUrls(hydratedSongs);
        if (setlist.status && isSetlistMeaningfullyCreated(setlist)) {
          const card = {
            status: setlist.status, created_at: setlist.created_at, submitted_at: setlist.submitted_at,
            artworkUrls: urls, artworkSongs: orderedSongs, songCount: hydratedSongs.length,
          };
          if (shouldReplaceSetlistInfo(sets[setlist.event_id], card)) sets[setlist.event_id] = card;
        }
        if (urls.length > 0 && (!artworkByEventId[setlist.event_id] || artworkByEventId[setlist.event_id].length < urls.length)) {
          artworkByEventId[setlist.event_id] = urls;
        }
        if (orderedSongs.length > 0 && (!artworkSongsByEventId[setlist.event_id] || artworkSongsByEventId[setlist.event_id].length < orderedSongs.length)) {
          artworkSongsByEventId[setlist.event_id] = orderedSongs;
        }
      }));
      events.forEach(event => {
        if (
          event.linked_event_id &&
          artworkByEventId[event.linked_event_id] &&
          (!artworkByEventId[event.id] || artworkByEventId[event.id].length < artworkByEventId[event.linked_event_id].length)
        ) {
          artworkByEventId[event.id] = artworkByEventId[event.linked_event_id];
        }
        if (
          event.linked_event_id &&
          artworkSongsByEventId[event.linked_event_id] &&
          (!artworkSongsByEventId[event.id] || artworkSongsByEventId[event.id].length < artworkSongsByEventId[event.linked_event_id].length)
        ) {
          artworkSongsByEventId[event.id] = artworkSongsByEventId[event.linked_event_id];
        }
      });
      if (usesSessionLists() && listScope && !loadIssues.has('events') && !loadIssues.has('setlists')) {
        linkEventCards(events, sets);
        void writeDeviceSnapshot(listScope, 'events:home', { events, leaders: leaderMap, sets });
        warmCardImages(events, sets);
      }
      setEventArtworkMap(artworkByEventId);
      setEventArtworkSongsMap(artworkSongsByEventId);

      const completeSnapshot: DashboardSnapshot = {
        cachedAt: Date.now(),
        upcomingEvents: events,
        eventLeaderMap: leaderMap,
        eventArtworkMap: artworkByEventId,
        eventArtworkSongsMap: artworkSongsByEventId,
        eventPreparationSourceMap: preparationSourceMap,
        myAssignments: upcomingAssignments,
        pendingSetlists: (setlistsRes.data || []) as PendingReviewSetlist[],
        recentAnnouncements: (announcementsRes.data || []) as Announcement[],
        unavailableMembers: (unavailableRes.data || []) as UserAvailability[],
        pendingLeaveCount: pendingLeaveRes.count || 0,
        stats: {
          total: upcomingAssignments.length,
          confirmed: upcomingAssignments.filter(a => a.status === 'confirmed').length,
          pending: upcomingAssignments.filter(a => a.status === 'pending').length,
        },
      };
      if (dashboardKey) dashboardSnapshotCache.set(dashboardKey, completeSnapshot);
      if (loadIssues.size === 0) void writeDeviceSnapshot(cacheScope, 'dashboard:home', completeSnapshot);

    } finally {
      if (!silent) setLoading(false);
    }
  }, [cacheScope, dashboardKey, canApproveLeave, user, listScope]);

  useEffect(() => {
    if (!user || offlineMode) return;
    
    // Initial fetch
    fetchIncomingSwaps();

    // Subscribe to swap/sub updates that can affect incoming, sent, or leadership queues.
    const channel = supabase
      .channel('dashboard-swap-requests')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'user_availability',
      }, () => {
        fetchIncomingSwaps();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, offlineMode, fetchIncomingSwaps]);

  useEffect(() => {
    if (!user || offlineMode) return;
    loadDashboardData({ silent: hadCachedDashboardRef.current });
  }, [loadDashboardData, offlineMode, user]);

  useEffect(() => {
    let startY = 0;
    let tracking = false;
    const triggerDistance = 108;

    const isMobile = () => window.matchMedia('(max-width: 1023px)').matches;

    const handleTouchStart = (event: TouchEvent) => {
      if (!isMobile() || window.scrollY > 0 || event.touches.length !== 1) return;
      startY = event.touches[0].clientY;
      tracking = true;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!tracking) return;
      const distance = event.touches[0].clientY - startY;
      if (distance <= 0 || window.scrollY > 0) {
        pullRefreshDistanceRef.current = 0;
        setPullRefreshDistance(0);
        return;
      }
      const nextDistance = Math.min(distance, 132);
      pullRefreshDistanceRef.current = nextDistance;
      setPullRefreshDistance(nextDistance);
    };

    const handleTouchEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (pullRefreshDistanceRef.current < triggerDistance || refreshInFlightRef.current) {
        pullRefreshDistanceRef.current = 0;
        setPullRefreshDistance(0);
        return;
      }

      pullRefreshDistanceRef.current = triggerDistance;
      refreshInFlightRef.current = true;
      setPullRefreshDistance(triggerDistance);
      setIsRefreshingApp(true);

      window.setTimeout(async () => {
        try {
          await Promise.all([
            loadDashboardData({ silent: true }),
            fetchIncomingSwaps(),
          ]);
        } finally {
          pullRefreshDistanceRef.current = 0;
          refreshInFlightRef.current = false;
          setIsRefreshingApp(false);
          setPullRefreshDistance(0);
        }
      }, 80);
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [fetchIncomingSwaps, loadDashboardData]);

  const handleSwapResponse = async (req: SwapRequest, accepted: boolean) => {
    if (!user || !profile?.org_id) return;
    setRespondingSwap(req.id);
    try {
      const { error: updateError } = await supabase.from('user_availability').update({
        status: accepted ? 'pending' : 'rejected',
        target_response_at: new Date().toISOString(),
      }).eq('id', req.id);
      if (updateError) throw updateError;

      const targetName = profile?.nickname || `${profile?.first_name} ${profile?.last_name}`.trim();
      const isSub = req.request_type === 'sub';
      const typeLabel = isSub ? 'sub' : 'swap';

      if (accepted) {
        // 1. Notify requester that target accepted
        const requesterNotif = supabase.from('notifications').insert({
          user_id: req.user_id,
          type: isSub ? 'sub_approved' : 'swap_approved',
          title: `${targetName} accepted your ${typeLabel} request`,
          body: `Your ${typeLabel} request is now pending leadership approval.`,
          data: { swap_request_id: req.id, url: '/my-assignments' },
        });

        // 2. Notify leaders that a swap needs approval
        // Get user IDs of everyone with a leadership role or who is an org admin
        const [leadershipRes, adminsRes] = await Promise.all([
          supabase
            .from('user_roles')
            .select('user_id, roles!inner(is_leadership)')
            .eq('org_id', profile.org_id)
            .eq('roles.is_leadership', true),
          supabase
            .from('profiles')
            .select('id')
            .eq('org_id', profile.org_id)
            .eq('is_org_admin', true)
        ]);
        
        const leaderIds = new Set([
          ...(leadershipRes.data || []).map(r => r.user_id),
          ...(adminsRes.data || []).map(p => p.id)
        ]);

        const leaderNotifs = Array.from(leaderIds)
          .filter(id => id !== user.id) // Don't notify self
          .map(id => ({
            user_id: id,
            type: isSub ? 'sub_request' : 'swap_request',
            title: isSub ? 'New sub request for review' : 'New swap request for review',
            body: `${targetName} agreed to ${typeLabel} with ${req.requester?.nickname || req.requester?.first_name}. Needs your approval.`,
            data: { url: '/leadership/swaps', swap_request_id: req.id }
          }));

        const ops = [requesterNotif];
        if (leaderNotifs.length > 0) {
          ops.push(supabase.from('notifications').insert(leaderNotifs));
        }

        const notificationResults = await Promise.all(ops);
        notificationResults.forEach(result => {
          if (result.error) {
            console.warn('[Dashboard] Swap/sub notification failed:', result.error);
          }
        });
      } else {
        // Notify requester that target declined
        const { error: notificationError } = await supabase.from('notifications').insert({
          user_id: req.user_id,
          type: isSub ? 'sub_declined' : 'swap_declined',
          title: `${targetName} declined your ${typeLabel} request`,
          body: `Your schedule ${typeLabel} request was declined.`,
          data: { swap_request_id: req.id, url: '/my-assignments' },
        });
        if (notificationError) {
          console.warn('[Dashboard] Swap/sub decline notification failed:', notificationError);
        }
      }

      setIncomingSwapRequests(prev => prev.filter(r => r.id !== req.id));
      toast('success', accepted ? `${typeLabel[0].toUpperCase()}${typeLabel.slice(1)} request accepted` : `${typeLabel[0].toUpperCase()}${typeLabel.slice(1)} request declined`);
    } catch (error) {
      console.error('[Dashboard] Failed to respond to swap/sub request:', error);
      toast('error', 'Could not update this request. Please try again.');
    } finally {
      setRespondingSwap(null);
    }
  };

  const handleRemindSwapTarget = async (req: SwapRequest) => {
    if (!user || !req.target_id) return;
    setRemindingSwap(req.id);
    try {
      const isSub = req.request_type === 'sub';
      const requesterName = profile?.nickname || `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || 'A team member';
      const eventTitle = req.requester_assignment?.events?.title || 'an upcoming assignment';
      const { error } = await supabase.from('notifications').insert({
        user_id: req.target_id,
        type: isSub ? 'sub_request' : 'swap_request',
        title: `${requesterName} is waiting for your response`,
        body: isSub
          ? `${requesterName} asked you to cover ${eventTitle}.`
          : `${requesterName} asked to swap schedules for ${eventTitle}.`,
        data: { url: '/dashboard', swap_request_id: req.id },
      });
      if (error) throw error;
      toast('success', 'Reminder sent');
    } catch (error) {
      console.error('[Dashboard] Failed to send swap/sub reminder:', error);
      toast('error', 'Could not send reminder');
    } finally {
      setRemindingSwap(null);
    }
  };

  const dismissSentSwapRequest = async (swapId: string) => {
    if (!user) return;

    const dismissedAt = new Date().toISOString();
    const { error } = await supabase
      .from('user_availability')
      .update({ requester_dashboard_dismissed_at: dismissedAt })
      .eq('id', swapId)
      .eq('user_id', user.id);

    if (error) {
      console.error('[Dashboard] Failed to persist dismissed request:', error);
      toast('error', 'Could not remove this request. Please try again.');
      return;
    }

    setDismissedSwapIds(current => {
      const next = new Set(current);
      next.add(swapId);
      dismissedSwapIdsRef.current = next;
      if (dismissedSwapStorageKey) {
        localStorage.setItem(dismissedSwapStorageKey, JSON.stringify(Array.from(next)));
      }
      return next;
    });
    setSentSwapRequests(prev => prev.filter(req => req.id !== swapId));
  };

  const handleConfirmDelete = async () => {
    if (!selectedUnavailability) return;
    const { error } = await supabase.from('user_availability').delete().eq('id', selectedUnavailability.id);
    if (!error) { setUnavailableMembers(prev => prev.filter(u => u.id !== selectedUnavailability.id)); setSelectedUnavailability(null); setShowDeleteConfirm(false); }
  };

  if (loading) return <div className="page-container"><DashboardSkeleton /></div>;

  const displayName = profile?.nickname || profile?.first_name || 'there';
  const greeting = (() => {
    const h = now.getHours();
    if (h < 5) return 'Good night';
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const displayEvents: DashboardEventCard[] = upcomingEvents
    .slice(0, 12)
    .map(event => ({ ...event, location: (event as { location?: string }).location }));
  // Keep the same illustration across filters, including events with identical titles.
  const eventCover = (event: DashboardEventCard) => (
    <EventLandscape index={displayEvents.indexOf(event)} />
  );
  const assignedEventIds = new Set(myAssignments.map(assignment => assignment.event_id));
  const todayKey = getManilaTodayKey(now);
  const weekEnd = new Date(`${todayKey}T00:00:00+08:00`);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const weekEndKey = format(weekEnd, 'yyyy-MM-dd');
  const isThisWeekDate = (date?: string | null) => Boolean(date && date >= todayKey && date <= weekEndKey);
  const isThisWeekEvent = (event?: Pick<Event, 'event_date'> | null) => isThisWeekDate(event?.event_date);
  const filterEventsForHub = (events: DashboardEventCard[]) => {
    if (activeHubFilter === 'week') return events.filter(event => isThisWeekEvent(event));
    if (activeHubFilter === 'serving') return events.filter(event => assignedEventIds.has(event.id));
    return events;
  };
  const filterAssignmentsForHub = (assignments: EventAssignment[]) => {
    if (activeHubFilter === 'week') return assignments.filter(assignment => isThisWeekEvent(assignment.events));
    if (activeHubFilter === 'team') return [];
    return assignments;
  };
  const filterSetlistsForHub = (setlists: PendingReviewSetlist[]) => {
    if (activeHubFilter === 'week') return setlists.filter(setlist => isThisWeekEvent(setlist.events));
    if (activeHubFilter === 'serving') return setlists.filter(setlist => assignedEventIds.has(setlist.event_id || setlist.events?.id || ''));
    return setlists;
  };
  const filterAvailabilityForHub = (members: UserAvailability[]) => {
    if (activeHubFilter === 'week') return members.filter(member => isThisWeekDate(member.unavailable_date || member.start_date));
    if (activeHubFilter === 'serving') return [];
    return members;
  };
  const filteredDisplayEvents = filterEventsForHub(displayEvents);
  const dashboardUpcomingEvents = filteredDisplayEvents.slice(0, 3);
  const prepIds = new Set(filteredDisplayEvents.map(event => event.id));
  const servicePrep = (
      <ServicePrep
        events={upcomingEvents.filter(event => prepIds.has(event.id))}
        now={now}
        preparation={dashboardLoadIssues.has('assignments') || dashboardLoadIssues.has('setlists') ? {} : eventPreparationSourceMap}
        onOpen={path => desktop ? openDesktopDetail(path) : navigate(path, { state: { returnTo: '/dashboard' } })}
        tools={!offlineMode && (isLeader || isProductionDirector) && user?.id && profile?.id === user.id && profile.org_id ? (serviceId, select) => <>
          {isLeader && <TeamPlanning key={'planning:' + dashboardKey} orgId={profile.org_id!} today={todayKey}
            selectedId={serviceId} selectService={select} onAssigned={() => { void loadDashboardData({ silent: true }); }} />}
        <ServiceFollowUps key={dashboardKey} orgId={profile.org_id!} userId={user.id} today={todayKey}
          open={new URLSearchParams(location.search).get('followUps') === '1'}
          changeOpen={open => {
            const params = new URLSearchParams(location.search);
            if (open) params.set('followUps', '1');
            else params.delete('followUps');
            navigate({ pathname: location.pathname, search: params.toString() }, { replace: true, state: location.state, preventScrollReset: true });
          }}
          onView={path => navigate(path, { state: { returnTo: location.pathname + location.search } })}
        />
        </> : undefined}
      />
  );
  const filteredAssignments = filterAssignmentsForHub(myAssignments);
  const assignmentRows = filteredAssignments.slice(0, 3);
  const filteredReviewSets = filterSetlistsForHub(pendingSetlists);
  const reviewSets = filteredReviewSets.slice(0, 4);
  const canReviewSetlists = !offlineMode && (isLeader || isOrgAdmin || isPlatformOwner || capabilities.review_setlists);
  const announcementRows = (recentAnnouncements
    .filter(announcement => activeHubFilter !== 'week' || isThisWeekDate(announcement.created_at?.slice(0, 10)))
  ).slice(0, 3);
  const teamAvailabilityRows = filterAvailabilityForHub(unavailableMembers).slice(0, 3);
  const thisWeekEvents = displayEvents.filter(event => isThisWeekEvent(event));
  const songsThisWeek = thisWeekEvents.reduce<DashboardWeekSong[]>((songs, event) => {
    const eventSongs = eventArtworkSongsMap[event.id] || [];
    eventSongs.forEach((song) => {
      const nestedSong = getDashboardArtworkSong(song);
      const title = nestedSong?.title?.trim();
      if (!title) return;
      const key = nestedSong?.id || song.song_id || title.toLowerCase();
      if (songs.some(existingSong => existingSong.key === key)) return;
      songs.push({
        key,
        title,
        artist: nestedSong?.artist?.trim() || 'ServeSync',
        youtubeUrl: song.youtube_url || nestedSong?.youtube_url,
        song,
      });
    });
    return songs;
  }, []).slice(0, 12);
  const weekSongs = songsThisWeek;
  const pendingAssignmentCount = myAssignments.filter(assignment => assignment.status === 'pending').length;
  const firstPendingAssignmentEventId = myAssignments.find(assignment => assignment.status === 'pending')?.event_id;
  const firstPendingSetlistEventId = pendingSetlists[0]?.events?.id || pendingSetlists[0]?.event_id;
  const attentionItems: DashboardAttentionItem[] = [
    ...(pendingAssignmentCount > 0 ? [{
      id: 'pending-assignments',
      title: `Confirm ${pendingAssignmentCount} assignment${pendingAssignmentCount === 1 ? '' : 's'}`,
      detail: 'Let your leaders know you can serve',
      path: '/my-assignments?status=pending',
      detailPath: firstPendingAssignmentEventId ? `/events/${firstPendingAssignmentEventId}` : undefined,
      icon: AlertCircle,
      urgent: true,
    }] : []),
    ...(canReviewSetlists && pendingSetlists.length > 0 ? [{
      id: 'pending-setlists',
      title: `Review ${pendingSetlists.length} setlist${pendingSetlists.length === 1 ? '' : 's'}`,
      detail: 'Submitted and waiting for approval',
      path: '/leadership/setlists',
      detailPath: firstPendingSetlistEventId ? `/events/${firstPendingSetlistEventId}?tab=setlist` : undefined,
      icon: ListChecks,
    }] : []),
    ...(canApproveLeave && pendingLeaveCount > 0 ? [{
      id: 'pending-leave',
      title: `Review ${pendingLeaveCount} leave request${pendingLeaveCount === 1 ? '' : 's'}`,
      detail: 'Availability approval is pending',
      path: '/leadership/leave',
      icon: UserX,
    }] : []),
    ...((isLeader || isOrgAdmin) && leadershipSwapRequests.length > 0 ? [{
      id: 'pending-swaps',
      title: `Review ${leadershipSwapRequests.length} agreed swap${leadershipSwapRequests.length === 1 ? '' : 's'}`,
      detail: 'Final leadership approval is needed',
      path: '/leadership/swaps',
      icon: ArrowLeftRight,
    }] : []),
  ];
  const getPreparationForEvent = (event: DashboardEventCard) => {
    const source = eventPreparationSourceMap[event.id];
    if (!source || dashboardLoadIssues.has('assignments') || dashboardLoadIssues.has('setlists')) return null;
    return getEventPreparationHighlight(event, source);
  };
  const preparationTone = (tone: EventPreparationHighlight['tone']) => {
    if (tone === 'danger') return 'text-rose-700 dark:text-rose-300';
    return 'text-amber-800 dark:text-amber-300';
  };
  const hubFilters: { id: DashboardHubFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'week', label: 'This Week' },
    { id: 'serving', label: 'Serving' },
    { id: 'team', label: 'Team' },
  ];
  const quickTileGroups: Record<DashboardHubFilter, {
    title: string;
    subtitle: string;
    path: string;
    icon: LucideIcon;
  }[]> = {
    all: [
      { title: 'My Assignments', subtitle: `${stats.total} upcoming`, path: '/my-assignments', icon: Check },
      { title: 'Upcoming Events', subtitle: `Next ${displayEvents.length} events`, path: '/events', icon: Calendar },
      { title: 'Team Chat', subtitle: 'Messages', path: '/messages', icon: MessageCircle },
      { title: 'My Sets', subtitle: 'Setlists', path: '/sets', icon: ListChecks },
      { title: 'Request Leave', subtitle: 'Availability', path: '/request-leave', icon: UserX },
      { title: 'Announcements', subtitle: `${announcementRows.length} latest`, path: '/announcements', icon: Megaphone },
    ],
    week: [
      { title: 'This Week', subtitle: `${filteredDisplayEvents.length} events`, path: '/events', icon: Calendar },
      { title: 'My Assignments', subtitle: `${filteredAssignments.length} scheduled`, path: '/my-assignments', icon: Check },
      { title: 'Service Updates', subtitle: `${announcementRows.length} updates`, path: '/announcements', icon: Megaphone },
      { title: 'Team Availability', subtitle: `${teamAvailabilityRows.length} upcoming`, path: '/request-leave', icon: UserX },
      { title: 'Songs to Learn', subtitle: 'Library', path: '/songs', icon: Music },
      { title: 'Service Recordings', subtitle: 'Videos', path: '/videos', icon: Upload },
    ],
    serving: [
      { title: 'Confirm Status', subtitle: `${filteredAssignments.filter(a => a.status === 'confirmed').length}/${filteredAssignments.length} confirmed`, path: '/my-assignments', icon: Check },
      { title: 'My Service Sets', subtitle: `${reviewSets.length} in review`, path: '/sets', icon: ListChecks },
      { title: 'Find a Sub', subtitle: 'Swap or cover', path: '/my-assignments', icon: ArrowLeftRight },
      { title: 'Team Chat', subtitle: 'Coordinate', path: '/messages', icon: MessageCircle },
      { title: 'Request Leave', subtitle: 'Update availability', path: '/request-leave', icon: UserX },
      { title: 'Service Videos', subtitle: 'Review media', path: '/videos', icon: Upload },
    ],
    team: [
      { title: 'Team Chat', subtitle: 'Messages', path: '/messages', icon: MessageCircle },
      { title: 'Announcements', subtitle: 'Updates', path: '/announcements', icon: Megaphone },
      { title: 'Team Availability', subtitle: `${teamAvailabilityRows.length} away soon`, path: '/request-leave', icon: UserX },
      { title: 'People', subtitle: isLeader || isProductionDirector ? 'Team roster' : 'Profile', path: isLeader || isProductionDirector ? '/leadership/team' : '/profile', icon: UserPlus },
      { title: 'Songs', subtitle: 'Shared library', path: '/songs', icon: Music },
      { title: 'Setlists', subtitle: 'Shared plans', path: '/sets', icon: ListChecks },
    ],
  };
  const quickTiles = quickTileGroups[activeHubFilter].filter(tile => MESSENGER_ENABLED || tile.path !== '/messages');

  return (
    <div className="dashboard-theme dashboard-flat page-container page-bottom-pad relative overflow-hidden bg-[#f6f8fb] text-slate-900 dark:bg-[#050505] dark:text-white">
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-[#f8f8fa] dark:bg-[#050505]"
      />
      {createPortal(
        <motion.div
          className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top)+0.85rem)] z-[9999] flex justify-center px-4 lg:hidden"
          initial={false}
          animate={{
            opacity: pullRefreshDistance > 18 || isRefreshingApp ? 1 : 0,
            y: pullRefreshDistance > 18 || isRefreshingApp ? 0 : -10,
            scale: pullRefreshDistance >= 108 || isRefreshingApp ? 1 : 0.96,
          }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex items-center gap-2 rounded-full border border-[#d3d4dd] bg-[#f8f8fa] px-3 py-2 text-[12px] font-bold text-[#474a65] dark:border-white/10 dark:bg-[#222222] dark:text-white">
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingApp ? 'animate-spin' : ''}`} />
            <span>{isRefreshingApp ? 'Refreshing...' : pullRefreshDistance >= 108 ? 'Release to refresh' : 'Pull to refresh'}</span>
          </div>
        </motion.div>,
        document.body
      )}
      <motion.div
        variants={container}
        initial={isDesktopLayout() ? false : "initial"}
        animate="animate"
        className="dashboard-desktop-content relative mx-auto w-full max-w-2xl space-y-5 px-4 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:space-y-6 sm:px-6 sm:pt-5 md:max-w-[860px] md:px-8 lg:max-w-6xl lg:pb-24 xl:max-w-[1560px]"
      >

        <HomeAppUpdateCard />

        <section className="desktop-home hidden lg:block" aria-label="Home workspace">
          <div className="desktop-home-intro">
            <div>
              <p className="desktop-home-eyebrow">{format(parseISO(todayKey), 'EEEE, MMMM d')}</p>
              <h1>{greeting}, {displayName}</h1>
            </div>
            <div className="desktop-home-actions">
              <div className="desktop-home-filters" role="group" aria-label="Dashboard filters">
                {hubFilters.map((filter) => <button key={filter.id} type="button" aria-pressed={activeHubFilter === filter.id} onClick={() => setActiveHubFilter(filter.id)}>{filter.label}</button>)}
              </div>
            </div>
          </div>

          {desktop && (
            <nav className="desktop-shortcuts" aria-label="Shortcuts">
              {quickTiles.slice(0, 4).map(tile => (
                <button type="button" key={tile.title} onClick={() => navigate(tile.path)}>
                  <ShortcutArt icon={tile.icon} className="shortcut-art" />
                  <span><strong>{tile.title}</strong><small>{tile.subtitle}</small></span>
                </button>
              ))}
            </nav>
          )}

          {desktop && filteredDisplayEvents.length > 0 && (
            <DesktopAgenda key={activeHubFilter} today={todayKey} events={filteredDisplayEvents}
              openEvent={id => openDesktopDetail(`/events/${id}`)} />
          )}

          <div className="desktop-home-columns">
            <div className="desktop-home-main-column">
              {prepOnDesktop && servicePrep}
              <section className="desktop-home-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">Schedule</p><h2>Upcoming events</h2></div><button type="button" onClick={() => navigate('/events')}>View all <ChevronRight className="h-4 w-4" /></button></div>
                <div className="desktop-home-card">
                {dashboardUpcomingEvents.length > 0 ? <div className="desktop-home-event-list">
                  {dashboardUpcomingEvents.map((event) => {
                    const preparation = getPreparationForEvent(event);
                    return <button type="button" key={event.id} onClick={() => openDesktopDetail(`/events/${event.id}`)} className="desktop-home-event">
                      <div className="desktop-home-date"><span>{format(parseISO(event.event_date), 'MMM')}</span><strong>{format(parseISO(event.event_date), 'd')}</strong><span>{format(parseISO(event.event_date), 'EEE')}</span></div>
                      <EventArtwork fallback={eventCover(event)} eventType={event.event_type} title={event.title} artworkUrls={eventArtworkMap[event.id] || []} songs={eventArtworkSongsMap[event.id] || []} className="h-12 w-12 shrink-0 rounded-lg" />
                      <span className="desktop-home-event-info">
                        <strong>{event.title || event.event_type}</strong>
                        <small>{eventLeaderMap[event.id] || event.event_type}{preparation ? ` · ${preparation.label}` : ''}</small>
                      </span>
                      <span className="desktop-home-time">{event.start_time ? formatTime12Hour(event.start_time) : 'Time TBA'}</span>
                      {assignedEventIds.has(event.id) && <span className="desktop-home-status serving">Serving</span>}
                      <ChevronRight className="h-4 w-4 desktop-home-row-arrow" />
                    </button>;
                  })}
                </div> : <div className="desktop-home-empty"><Calendar className="h-5 w-5" /><span>{dashboardLoadIssues.has('events') ? 'Events could not be loaded.' : 'No upcoming events match this view.'}</span><button type="button" onClick={dashboardLoadIssues.has('events') ? () => loadDashboardData() : () => setActiveHubFilter('all')}>{dashboardLoadIssues.has('events') ? 'Try again' : 'Show all'}</button></div>}
                </div>
              </section>

              <section className="desktop-home-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">Communication</p><h2>Recent announcements</h2></div><button type="button" onClick={() => navigate('/announcements')}>View all <ChevronRight className="h-4 w-4" /></button></div>
                <div className="desktop-home-card">
                {announcementRows.length > 0 ? <div className="desktop-home-plain-list">{announcementRows.map((announcement) => <button key={announcement.id} type="button" onClick={() => openDesktopDetail(`/announcements/${announcement.id}`)}><span className="desktop-home-list-icon"><Megaphone className="h-4 w-4" /></span><span className="desktop-home-list-copy"><strong>{announcement.title}</strong><small>{getAnnouncementPreview(announcement)}</small></span><span className="desktop-home-list-time">{formatDistanceToNow(parseISO(announcement.created_at), { addSuffix: true })}</span></button>)}</div> : <div className="desktop-home-empty"><Megaphone className="h-5 w-5" /><span>{dashboardLoadIssues.has('announcements') ? 'Announcements could not be loaded.' : 'No announcements match this view.'}</span><button type="button" onClick={dashboardLoadIssues.has('announcements') ? () => loadDashboardData() : () => navigate('/announcements')}>{dashboardLoadIssues.has('announcements') ? 'Try again' : 'Open announcements'}</button></div>}
                </div>
              </section>

              {weekSongs.length > 0 && <section className="desktop-home-section desktop-home-songs-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">This Week</p><h2>Songs In Rotation</h2></div><button type="button" onClick={() => navigate('/songs')}>See library <ChevronRight className="h-4 w-4" /></button></div>
                <div className="desktop-home-card desktop-home-songs">
                  {weekSongs.slice(0, 4).map((song) => <a key={song.key} href={getSongListenUrl(song.song)} target="_blank" rel="noopener noreferrer" className="desktop-home-song">
                    <SongArtwork song={getDashboardArtworkSong(song.song) || song.song} youtubeUrl={song.youtubeUrl} className="h-12 w-12 shrink-0 rounded-md" />
                    <span><strong>{song.title}</strong><small>{song.artist}</small></span>
                    <ChevronRight className="h-4 w-4" />
                  </a>)}
                </div>
              </section>}
            </div>

            <aside className="desktop-home-side-column" aria-label="Your workspace details">
              <div className="desktop-home-side-panel">
              <div className="desktop-home-side-panel-heading">
                <h2>For you</h2>
              </div>
              <section className="desktop-home-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">Next Steps</p><h2>Needs your attention</h2></div>
                  {pendingAssignmentCount > 0 && <button type="button" onClick={() => navigate('/my-assignments?status=pending')}>{pendingAssignmentCount} pending <ChevronRight className="h-4 w-4" /></button>}
                </div>
                <div className="desktop-home-card">
                {attentionItems.length > 0 ? <div className="desktop-home-compact-list">{attentionItems.map((attention) => <button key={attention.id} type="button" onClick={() => attention.detailPath ? openDesktopDetail(attention.detailPath) : navigate(attention.path)}><span className="desktop-home-list-icon amber"><attention.icon className="h-4 w-4" /></span><span><strong>{attention.title}</strong><small>{attention.detail}</small></span><ChevronRight className="h-4 w-4" /></button>)}</div> : <div className="desktop-home-empty compact"><CheckCircle2 className="h-5 w-5" /><span>You're all caught up.</span></div>}
                </div>
              </section>
              <section className="desktop-home-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">For You</p><h2>My assignments ({filteredAssignments.length})</h2></div><button type="button" onClick={() => navigate('/my-assignments')}>View all <ChevronRight className="h-4 w-4" /></button></div>
                <div className="desktop-home-card">
                {assignmentRows.length > 0 ? <div className="desktop-home-compact-list">{assignmentRows.map((assignment) => <button key={assignment.id} type="button" onClick={() => openDesktopDetail(`/events/${assignment.event_id}`)}><span className={`desktop-home-assignment-dot ${assignment.status}`} /><span><strong>{assignment.events?.title || 'Upcoming service'}</strong><small>{assignment.roles?.name || 'Team'}{assignment.events?.event_date ? ` · ${format(parseISO(assignment.events.event_date), 'MMM d')}` : ''}</small></span><ChevronRight className="h-4 w-4" /></button>)}</div> : <div className="desktop-home-empty compact"><CheckCircle2 className="h-5 w-5" /><span>{dashboardLoadIssues.has('assignments') ? 'Assignments could not be loaded.' : 'No current assignments.'}</span></div>}
                </div>
              </section>

              {(reviewSets.length > 0 || dashboardLoadIssues.has('setlists')) && <section className="desktop-home-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">Leadership</p><h2>Setlists For Review</h2></div><button type="button" onClick={() => navigate('/leadership/setlists')}>View all <ChevronRight className="h-4 w-4" /></button></div>
                <div className="desktop-home-card">
                {reviewSets.length > 0 ? <div className="desktop-home-compact-list">{reviewSets.map((set) => {
                  const eventId = set.events?.id || set.event_id;
                  return <button key={set.id} type="button" onClick={() => eventId ? openDesktopDetail(`/events/${eventId}?tab=setlist`) : navigate('/leadership/setlists')}><span className="desktop-home-list-icon"><ListChecks className="h-4 w-4" /></span><span><strong>{set.events?.title || 'Submitted setlist'}</strong><small>{set.events?.event_date ? format(parseISO(set.events.event_date), 'MMM d, yyyy') : 'Ready for review'}</small></span><ChevronRight className="h-4 w-4" /></button>;
                })}</div> : <div className="desktop-home-empty compact"><AlertCircle className="h-5 w-5" /><span>Setlists could not be loaded.</span><button type="button" onClick={() => loadDashboardData()}>Try again</button></div>}
                </div>
              </section>}

              <section className="desktop-home-section">
                <div className="desktop-home-card-header"><div><p className="desktop-home-eyebrow">Team</p><h2>Availability</h2></div><button type="button" onClick={() => navigate('/request-leave')}>Open <ChevronRight className="h-4 w-4" /></button></div>
                <div className="desktop-home-card">
                {teamAvailabilityRows.length > 0 ? <div className="desktop-home-compact-list">{teamAvailabilityRows.map((member) => <button key={member.id} type="button" onClick={() => setSelectedUnavailability(member)}><Avatar src={member.profiles?.avatar_url} firstName={member.profiles?.first_name || member.profiles?.nickname || 'Team'} lastName={member.profiles?.last_name} size="sm" /><span><strong>{`${member.profiles?.first_name || ''} ${member.profiles?.last_name || ''}`.trim() || member.profiles?.nickname || 'Team member'}</strong><small>{member.unavailable_date || member.start_date ? format(parseISO(member.unavailable_date || member.start_date || ''), 'MMM d') : 'Upcoming'}{member.reason ? ` · ${member.reason}` : ''}</small></span><ChevronRight className="h-4 w-4" /></button>)}</div> : <div className="desktop-home-empty compact"><CheckCircle2 className="h-5 w-5" /><span>{dashboardLoadIssues.has('availability') ? 'Availability could not be loaded.' : 'Everyone is currently available.'}</span></div>}
                </div>
              </section>

              </div>
            </aside>
          </div>
        </section>

        <motion.section variants={item} className="dashboard-desktop-overview space-y-4 lg:hidden">
            <div className="hidden items-center lg:flex">
              <h1 className="text-[2.4rem] font-black leading-none text-white" style={{ letterSpacing: '-0.055em' }}>
                {greeting}, {displayName}
              </h1>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar lg:mt-5" role="group" aria-label="Dashboard filters">
            {hubFilters.map((chip) => {
              const active = activeHubFilter === chip.id;
              return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setActiveHubFilter(chip.id)}
                aria-pressed={active}
                className={`h-11 shrink-0 rounded-full px-4 text-[12px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  active
                    ? 'filter-selected'
                    : 'bg-[#e6e7ef] text-[#474a65] hover:bg-[#d3d4dd] dark:bg-[#2a2a2a] dark:text-white dark:hover:bg-[#353535]'
                }`}
              >
                {chip.label}
              </button>
            );
            })}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-6">
            {quickTiles.map((tile, index) => (
              <button
                key={tile.title}
                onClick={() => navigate(tile.path)}
                className={`dashboard-shortcut group h-[68px] min-w-0 items-center overflow-hidden rounded-lg border border-slate-200 bg-white text-left transition-colors hover:border-[#9698aa] hover:bg-[#f8f8fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-white/10 dark:bg-[#202020] dark:hover:border-white/25 dark:hover:bg-[#282828] lg:h-[88px] ${index < 4 ? 'flex' : 'hidden md:flex'}`}
              >
                <ShortcutArt icon={tile.icon} />
                <span className="min-w-0 flex-1 px-1.5 min-[375px]:px-3">
                  <span className="block line-clamp-2 text-[11px] font-black leading-tight text-[#474a65] dark:text-white sm:text-[13px] xl:text-[12px]">{tile.title}</span>
                  <span className="mt-0.5 block truncate text-[10px] font-semibold text-[#62657b] dark:text-white/50">{tile.subtitle}</span>
                </span>
              </button>
            ))}
            </div>
        </motion.section>

        {/* Sent Swap Requests */}
        {sentSwapRequests.length > 0 && (
          <motion.section variants={item}>
            <div className="space-y-2">
              {sentSwapRequests.map(req => {
                const targetName = req.target ? formatDashboardLeaderName(req.target) || 'Team member' : 'Team member';
                const isSub = req.request_type === 'sub';
                const targetResponded = !!req.target_response_at;
                const canRemind = req.status === 'pending' && !targetResponded && !!req.target_id;
                const canDismiss = ['approved', 'rejected', 'withdrawn'].includes(req.status);
                const statusLabel = req.status === 'approved'
                  ? 'Approved'
                  : req.status === 'rejected'
                    ? 'Declined'
                    : req.status === 'withdrawn'
                      ? 'Withdrawn'
                      : targetResponded
                        ? 'Waiting for leadership'
                        : 'Waiting for response';
                const statusTone = req.status === 'approved'
                  ? 'text-[#1DB954] border-[#1DB954]/25 bg-[#1DB954]/10'
                  : req.status === 'rejected'
                    ? 'text-red-300 border-red-400/25 bg-red-500/10'
                    : targetResponded
                      ? 'text-amber-200 border-amber-300/25 bg-amber-400/10'
                      : 'text-white/70 border-white/[0.08] bg-white/[0.05]';

                return (
                  <div
                    key={req.id}
                    className="relative overflow-hidden rounded-[1rem] border border-white/[0.08] bg-[#181818]"
                    style={{ boxShadow: '0 22px 70px -42px rgba(0,0,0,0.95)' }}
                  >
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[#1DB954]/45" />
                    <div className="relative px-4 py-4 sm:px-5">
                      <div className="mb-3 flex items-center gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#1DB954]/25 bg-[#1DB954]/12">
                          <ArrowLeftRight className="h-3 w-3 text-[#1DB954]" />
                        </div>
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#1DB954]">
                          Your {isSub ? 'Sub' : 'Swap'} Request
                        </p>
                        <span className={`ml-auto rounded-full border px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] ${statusTone}`}>
                          {statusLabel}
                        </span>
                      </div>

                      <p className="mb-0.5 text-[15px] font-black leading-tight text-white" style={{ letterSpacing: '-0.03em' }}>
                        {isSub ? `You asked ${targetName} to cover` : `You asked ${targetName} to swap`}
                      </p>

                      <div className={`my-3 grid ${isSub ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                        <div className="rounded-[0.7rem] border border-white/[0.07] bg-[#232323] px-3 py-2.5">
                          <p className="mb-1 text-[8px] font-black uppercase tracking-[0.18em] text-white/38">Your current assignment</p>
                          <p className="truncate text-[12px] font-black leading-tight text-white">{req.requester_assignment?.events?.title}</p>
                          <p className="mt-0.5 text-[10px] font-semibold text-white/42">
                            {req.requester_assignment?.events?.event_date && format(parseISO(req.requester_assignment.events.event_date), 'MMM d')}
                            {req.requester_assignment?.roles?.name && ` - ${req.requester_assignment.roles.name}`}
                          </p>
                        </div>
                        {!isSub && (
                          <div className="rounded-[0.7rem] border border-[#1DB954]/20 bg-[#1DB954]/[0.08] px-3 py-2.5">
                            <p className="mb-1 text-[8px] font-black uppercase tracking-[0.18em] text-[#1DB954]">Their current assignment</p>
                            <p className="truncate text-[12px] font-black leading-tight text-white">{req.target_assignment?.events?.title}</p>
                            <p className="mt-0.5 text-[10px] font-semibold text-white/48">
                              {req.target_assignment?.events?.event_date && format(parseISO(req.target_assignment.events.event_date), 'MMM d')}
                              {req.target_assignment?.roles?.name && ` - ${req.target_assignment.roles.name}`}
                            </p>
                          </div>
                        )}
                      </div>

                      <SwapOutcomeBoard
                        isSub={isSub}
                        requesterName="You"
                        targetName={targetName}
                        requesterAssignment={req.requester_assignment}
                        targetAssignment={req.target_assignment}
                      />

                      <div className="flex gap-2">
                        {canRemind && (
                          <button
                            onClick={() => handleRemindSwapTarget(req)}
                            disabled={remindingSwap === req.id}
                            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-[#1DB954] bg-[#1DB954] text-[12px] font-black text-[#06130a] transition-colors hover:bg-[#22c55e] disabled:opacity-50"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> {remindingSwap === req.id ? 'Sending' : 'Send reminder'}
                          </button>
                        )}
                        {canDismiss && (
                          <button
                            onClick={() => void dismissSentSwapRequest(req.id)}
                            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-[#2a2a2a] text-[12px] font-black text-white/88 transition-colors hover:bg-[#333333]"
                          >
                            <X className="h-3.5 w-3.5" /> Remove from dashboard
                          </button>
                        )}
                        {!canRemind && !canDismiss && (
                          <button
                            onClick={() => navigate('/my-assignments')}
                            className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-[#2a2a2a] text-[12px] font-black text-white/88 transition-colors hover:bg-[#333333]"
                          >
                            View request
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}

        {/* Leadership Swap Approvals */}
        {leadershipSwapRequests.length > 0 && (
          <motion.section variants={item}>
            <div className="space-y-2">
              {leadershipSwapRequests.map(req => {
                const requesterName = req.requester ? formatDashboardLeaderName(req.requester) || 'Member' : 'Member';
                const targetName = req.target ? formatDashboardLeaderName(req.target) || 'Team member' : 'Team member';
                const isSub = req.request_type === 'sub';
                return (
                  <div
                    key={req.id}
                    className="relative overflow-hidden rounded-[1rem] border border-white/[0.08] bg-[#181818]"
                    style={{ boxShadow: '0 22px 70px -42px rgba(0,0,0,0.95)' }}
                  >
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[#1DB954]/45" />
                    <div className="relative px-4 py-4 sm:px-5">
                      <div className="mb-3 flex items-center gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#1DB954]/25 bg-[#1DB954]/12">
                          <Shield className="h-3 w-3 text-[#1DB954]" />
                        </div>
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#1DB954]">
                          Final Approval
                        </p>
                      </div>

                      <p className="mb-0.5 text-[15px] font-black leading-tight text-white" style={{ letterSpacing: '-0.03em' }}>
                        {requesterName} and {targetName} agreed to this {isSub ? 'sub' : 'swap'}
                      </p>

                      <div className={`my-3 grid ${isSub ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                        <div className="rounded-[0.7rem] border border-white/[0.07] bg-[#232323] px-3 py-2.5">
                          <p className="mb-1 text-[8px] font-black uppercase tracking-[0.18em] text-white/38">Original assignment</p>
                          <p className="truncate text-[12px] font-black leading-tight text-white">{req.requester_assignment?.events?.title}</p>
                          <p className="mt-0.5 text-[10px] font-semibold text-white/42">
                            {req.requester_assignment?.events?.event_date && format(parseISO(req.requester_assignment.events.event_date), 'MMM d')}
                            {req.requester_assignment?.roles?.name && ` · ${req.requester_assignment.roles.name}`}
                          </p>
                        </div>
                        {!isSub && (
                          <div className="rounded-[0.7rem] border border-[#1DB954]/20 bg-[#1DB954]/[0.08] px-3 py-2.5">
                            <p className="mb-1 text-[8px] font-black uppercase tracking-[0.18em] text-[#1DB954]">Swap assignment</p>
                            <p className="truncate text-[12px] font-black leading-tight text-white">{req.target_assignment?.events?.title}</p>
                            <p className="mt-0.5 text-[10px] font-semibold text-white/48">
                              {req.target_assignment?.events?.event_date && format(parseISO(req.target_assignment.events.event_date), 'MMM d')}
                              {req.target_assignment?.roles?.name && ` · ${req.target_assignment.roles.name}`}
                            </p>
                          </div>
                        )}
                      </div>

                      <SwapOutcomeBoard
                        isSub={isSub}
                        requesterName={requesterName}
                        targetName={targetName}
                        requesterAssignment={req.requester_assignment}
                        targetAssignment={req.target_assignment}
                      />

                      <p className="mb-3 line-clamp-2 text-[11px] font-semibold italic leading-relaxed text-white/46">
                        "{req.reason}"
                      </p>

                      <button
                        onClick={() => navigate('/leadership/swaps')}
                        className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full border border-[#1DB954] bg-[#1DB954] text-[12px] font-black text-[#06130a] transition-colors hover:bg-[#22c55e]"
                      >
                        <Check className="h-3.5 w-3.5" /> Review final approval
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}

        {/* Incoming Swap Requests */}
        {incomingSwapRequests.length > 0 && (
          <motion.section variants={item}>
            <div className="space-y-2">
              {incomingSwapRequests.map(req => {
                const requesterName = req.requester ? formatDashboardLeaderName(req.requester) || 'Member' : 'Member';
                const receiverName = profile ? formatDashboardLeaderName(profile) || 'You' : 'You';
                const isResponding = respondingSwap === req.id;
                const isSub = !req.target_assignment_id;
                return (
                  <div
                    key={req.id}
                    className="relative overflow-hidden rounded-[1rem] border border-white/[0.08] bg-[#181818]"
                    style={{ boxShadow: '0 22px 70px -42px rgba(0,0,0,0.95)' }}
                  >
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[#1DB954]/45" />
                    <div className="relative px-4 py-4 sm:px-5">
                      <div className="flex items-center gap-2 mb-3">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#1DB954]/25 bg-[#1DB954]/12">
                          <ArrowLeftRight className="h-3 w-3 text-[#1DB954]" />
                        </div>
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#1DB954]">
                          {isSub ? 'Sub Request' : 'Swap Request'}
                        </p>
                      </div>

                      <p className="mb-0.5 text-[15px] font-black leading-tight text-white" style={{ letterSpacing: '-0.03em' }}>
                        {requesterName} {isSub ? 'needs a sub' : 'wants to swap schedules'}
                      </p>

                      <div className={`grid ${isSub ? 'grid-cols-1' : 'grid-cols-2'} gap-2 my-3`}>
                        <div className="rounded-[0.7rem] border border-white/[0.07] bg-[#232323] px-3 py-2.5">
                          <p className="mb-1 text-[8px] font-black uppercase tracking-[0.18em] text-white/38">Their assignment</p>
                          <p className="truncate text-[12px] font-black leading-tight text-white">{req.requester_assignment?.events?.title}</p>
                          <p className="mt-0.5 text-[10px] font-semibold text-white/42">
                            {req.requester_assignment?.events?.event_date && format(parseISO(req.requester_assignment.events.event_date), 'MMM d')}
                            {req.requester_assignment?.roles?.name && ` · ${req.requester_assignment.roles.name}`}
                          </p>
                        </div>
                        {!isSub && (
                          <div className="rounded-[0.7rem] border border-[#1DB954]/20 bg-[#1DB954]/[0.08] px-3 py-2.5">
                            <p className="mb-1 text-[8px] font-black uppercase tracking-[0.18em] text-[#1DB954]">Your assignment</p>
                            <p className="truncate text-[12px] font-black leading-tight text-white">{req.target_assignment?.events?.title}</p>
                            <p className="mt-0.5 text-[10px] font-semibold text-white/48">
                              {req.target_assignment?.events?.event_date && format(parseISO(req.target_assignment.events.event_date), 'MMM d')}
                              {req.target_assignment?.roles?.name && ` · ${req.target_assignment.roles.name}`}
                            </p>
                          </div>
                        )}
                      </div>

                      <SwapOutcomeBoard
                        isSub={isSub}
                        requesterName={requesterName}
                        targetName={receiverName}
                        requesterAssignment={req.requester_assignment}
                        targetAssignment={req.target_assignment}
                      />

                      <p className="mb-3 line-clamp-2 text-[11px] font-semibold italic leading-relaxed text-white/46">
                        "{req.reason}"
                      </p>

                      <div className="flex gap-2">
                        <button
                          onClick={() => handleSwapResponse(req, false)}
                          disabled={isResponding}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-[#2a2a2a] text-[12px] font-black text-white/88 transition-colors hover:bg-[#333333] disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" /> Decline
                        </button>
                        <button
                          onClick={() => handleSwapResponse(req, true)}
                          disabled={isResponding}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-[#1DB954] bg-[#1DB954] text-[12px] font-black text-[#06130a] transition-colors hover:bg-[#22c55e] disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" /> Accept
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}

        <motion.section variants={item} className={`dashboard-events-section grid min-w-0 gap-5 lg:hidden ${reviewSets.length > 0 || dashboardLoadIssues.has('setlists') ? 'xl:grid-cols-[1.95fr_1fr]' : ''}`}>
                {!prepOnDesktop && servicePrep}
                <section className="dashboard-panel min-w-0 self-start lg:flex lg:flex-col lg:rounded-xl lg:border lg:border-slate-200 lg:bg-white lg:p-4 dark:lg:border-white/10 dark:lg:bg-[#181818]">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[18px] font-black text-white">Upcoming Events</h2>
                  <button onClick={() => navigate('/events')} className="-mr-2 inline-flex min-h-11 items-center px-2 text-[12px] font-bold text-[#22c55e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e]">See all</button>
                </div>
                <div className="flex snap-x gap-3 overflow-x-auto pb-1 no-scrollbar lg:hidden" style={{ WebkitOverflowScrolling: 'touch' }}>
                  {filteredDisplayEvents.length === 0 ? (
                    <div className="w-full rounded-[0.55rem] bg-white/[0.045]">
                      <DashboardEmptyState
                        icon={dashboardLoadIssues.has('events') ? AlertCircle : Calendar}
                        title={dashboardLoadIssues.has('events') ? 'Unable to load events' : activeHubFilter === 'all' ? 'No upcoming events' : 'No matching events'}
                        description={dashboardLoadIssues.has('events') ? 'Check your connection and try loading the dashboard again.' : activeHubFilter === 'all' ? 'New services and ministry dates will appear here once scheduled.' : 'Nothing scheduled matches this dashboard filter.'}
                        actionLabel={dashboardLoadIssues.has('events') ? 'Try again' : activeHubFilter === 'all' && (isLeader || isOrgAdmin) ? 'Schedule event' : activeHubFilter !== 'all' ? 'Show all' : undefined}
                        onAction={dashboardLoadIssues.has('events') ? () => loadDashboardData() : activeHubFilter === 'all' && (isLeader || isOrgAdmin) ? () => navigate('/events', { state: { openModal: 'schedule-event' } }) : activeHubFilter !== 'all' ? () => setActiveHubFilter('all') : undefined}
                        compact
                      />
                    </div>
                  ) : filteredDisplayEvents.map((event) => {
                    const eventTitle = eventLeaderMap[event.id] || event.title;
                    const artworkUrls = eventArtworkMap[event.id] || [];
                    const artworkSongs = eventArtworkSongsMap[event.id] || [];
                    const preparation = getPreparationForEvent(event);
                    return (
                      <button
                        key={event.id}
                        onClick={() => navigate(`/events/${event.id}`)}
                        className="min-w-[132px] max-w-[132px] snap-start text-left"
                      >
                        <div className="relative">
                          <EventArtwork
                            fallback={eventCover(event)}
                            eventType={event.event_type}
                            title={event.title}
                            artworkUrls={artworkUrls}
                            songs={artworkSongs}
                            className="aspect-square w-full rounded-md"
                          />
                          <span className="absolute left-2 top-2 rounded bg-white px-1.5 py-0.5 text-[8px] font-bold uppercase text-[#474a65]">
                            {format(parseISO(event.event_date), 'MMM dd')}
                          </span>
                          {preparation ? <span className="keep-white absolute inset-x-0 bottom-0 truncate bg-black/80 px-2 py-1 text-[8px] font-semibold text-white" title={preparation.detail}>{preparation.label}</span> : null}
                        </div>
                        <p className="mt-2 line-clamp-2 text-[12px] font-semibold leading-tight text-slate-900 dark:text-white">{eventTitle}</p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">{event.event_type} · {event.start_time ? formatTime12Hour(event.start_time) : 'TBA'}</p>
                      </button>
                    );
                  })}
                </div>
                <div className="hidden space-y-2 lg:block">
                  {dashboardUpcomingEvents.length === 0 ? (
                    <div className="rounded-[0.55rem] bg-white/[0.045]">
                      <DashboardEmptyState
                        icon={dashboardLoadIssues.has('events') ? AlertCircle : Calendar}
                        title={dashboardLoadIssues.has('events') ? 'Unable to load events' : activeHubFilter === 'all' ? 'No upcoming events' : 'No matching events'}
                        description={dashboardLoadIssues.has('events') ? 'Check your connection and try loading the dashboard again.' : activeHubFilter === 'all' ? 'New services and ministry dates will appear here once scheduled.' : 'Nothing scheduled matches this dashboard filter.'}
                        actionLabel={dashboardLoadIssues.has('events') ? 'Try again' : activeHubFilter === 'all' && (isLeader || isOrgAdmin) ? 'Schedule event' : activeHubFilter !== 'all' ? 'Show all' : undefined}
                        onAction={dashboardLoadIssues.has('events') ? () => loadDashboardData() : activeHubFilter === 'all' && (isLeader || isOrgAdmin) ? () => navigate('/events', { state: { openModal: 'schedule-event' } }) : activeHubFilter !== 'all' ? () => setActiveHubFilter('all') : undefined}
                      />
                    </div>
                  ) : dashboardUpcomingEvents.map((event) => {
                    const isAssignedToEvent = assignedEventIds.has(event.id);
                    const eventTitle = eventLeaderMap[event.id] || event.title;
                    const artworkUrls = eventArtworkMap[event.id] || [];
                    const artworkSongs = eventArtworkSongsMap[event.id] || [];
                    const preparation = getPreparationForEvent(event);
                    return (
                    <button
                      key={event.id}
                      onClick={() => navigate(`/events/${event.id}`)}
                      className="group flex w-full items-center gap-3 rounded-lg border border-[#e6e7ef] bg-white p-2.5 text-left transition-colors hover:border-[#b9bbc9] hover:bg-[#f8f8fa] dark:border-white/[0.06] dark:bg-[#242424] dark:hover:border-white/[0.14] dark:hover:bg-[#2d2d2d]"
                    >
                      <EventArtwork
                        fallback={eventCover(event)}
                        eventType={event.event_type}
                        title={event.title}
                        artworkUrls={artworkUrls}
                        songs={artworkSongs}
                        className="h-16 w-16 rounded-md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-black text-white">{eventTitle}</p>
                        <p className="mt-1 truncate text-[12px] font-semibold text-white/58" title={preparation?.detail}>
                          {event.event_type} · {event.start_time ? formatTime12Hour(event.start_time) : 'TBA'}
                          {preparation ? <span className={preparationTone(preparation.tone)}> · {preparation.label}</span> : null}
                        </p>
                      </div>
                      <div className="w-12 shrink-0 text-center">
                        <p className="text-[11px] font-black uppercase leading-none text-[#22c55e]">{format(parseISO(event.event_date), 'EEE')}</p>
                        <p className="mt-1 text-[18px] font-black leading-none text-white">{format(parseISO(event.event_date), 'MMM')}</p>
                        <p className="text-[22px] font-black leading-none text-white">{format(parseISO(event.event_date), 'dd')}</p>
                      </div>
                      <span className={`hidden shrink-0 rounded-full border px-4 py-2 text-[12px] font-bold sm:inline-flex ${isAssignedToEvent ? 'border-[#22c55e]/20 bg-[#22c55e]/10 text-[#22c55e]' : 'border-white/[0.08] text-white/62'}`}>
                        {isAssignedToEvent ? 'Serving' : 'Not assigned'}
                      </span>
                      <MoreHorizontal className="hidden h-5 w-5 text-white/70 lg:block" />
                    </button>
                  );
                })}
                </div>
              </section>

              {(reviewSets.length > 0 || dashboardLoadIssues.has('setlists')) && (
                <section aria-label="Setlists awaiting approval" className="min-w-0">
                  <div className="mb-1 flex min-h-11 items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-[16px] font-black leading-tight text-slate-900 dark:text-white min-[375px]:text-[18px]">
                      Setlists Awaiting Approval
                      {reviewSets.length > 0 && (
                        <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${canReviewSetlists
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300'
                          : 'bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200'}`}>
                          {filteredReviewSets.length}
                        </span>
                      )}
                    </h2>
                    {canReviewSetlists && (
                      <button
                        type="button"
                        aria-label="See all setlists awaiting approval"
                        onClick={() => navigate('/leadership/setlists')}
                        className="-mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-[12px] font-bold text-[#22c55e] focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        See all
                      </button>
                    )}
                  </div>
                  {reviewSets.length > 0 ? (
                    <ul>
                      {reviewSets.map(set => {
                        const eventId = set.events?.id || set.event_id;
                        const songCount = set.setlist_songs?.length ?? 0;
                        const age = describeSetlistReviewAge(set.submitted_at);
                        const artworkSongs = eventId ? eventArtworkSongsMap[eventId] : undefined;
                        return (
                          <li key={set.id} className="group">
                            <button
                              type="button"
                              onClick={() => navigate(eventId ? `/events/${eventId}?tab=setlist` : canReviewSetlists ? '/leadership/setlists' : '/events')}
                              className="flex w-full items-center gap-3 !bg-none text-left transition-opacity active:opacity-60 focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                              <EventArtwork
                                eventType={set.events?.event_type}
                                title={set.events?.title}
                                artworkUrls={eventId ? eventArtworkMap[eventId] : undefined}
                                songs={artworkSongs?.length ? artworkSongs : set.setlist_songs}
                                fallback={<ShortcutArt icon={ListChecks} className="h-full w-full" />}
                                className="h-12 w-12 rounded-md min-[375px]:h-[52px] min-[375px]:w-[52px]"
                              />
                              <span className="flex min-w-0 flex-1 items-center gap-2 border-b border-slate-200 py-4 group-last:border-transparent dark:border-white/10 dark:group-last:border-transparent">
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[15px] font-bold leading-5 text-slate-900 dark:text-white">
                                    {set.events?.title || 'Submitted setlist'}
                                  </span>
                                  <span className="mt-1 block text-[12px] font-medium leading-4 text-slate-600 dark:text-slate-400">
                                    {set.events?.event_date && `${format(parseISO(set.events.event_date), 'MMM d, yyyy')} · `}
                                    {songCount} {songCount === 1 ? 'song' : 'songs'}
                                  </span>
                                </span>
                                {age.pendingDays !== null && (
                                  <span
                                    title={`Submitted ${age.submittedDateLabel}`}
                                    className={`flex shrink-0 items-center gap-1 text-[12px] font-semibold tabular-nums ${canReviewSetlists
                                      ? 'text-amber-800 dark:text-amber-300' : 'text-sky-700 dark:text-sky-300'}`}
                                  >
                                    <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                                    <span className="sr-only">Submitted {age.submittedDateLabel}. Pending </span>
                                    {age.pendingDays === 0 ? 'Today' : `${age.pendingDays} ${age.pendingDays === 1 ? 'day' : 'days'}`}
                                  </span>
                                )}
                                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 dark:text-slate-500" />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <DashboardEmptyState
                      icon={AlertCircle}
                      title="Unable to load setlists"
                      description="Check your connection and try loading this section again."
                      actionLabel="Try again"
                      onAction={() => loadDashboardData()}
                      compact
                    />
                  )}
                </section>
              )}
        </motion.section>

        <motion.section variants={item} className="md:hidden">
          <DashboardAttentionPanel items={attentionItems} onNavigate={navigate} />
        </motion.section>

        <motion.section variants={item} className="dashboard-summary-grid hidden grid-cols-2 gap-5 md:grid lg:hidden">
          <section className="dashboard-panel rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#15191a]">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Music className="h-4 w-4 text-[#22c55e]" />
                <h2 className="text-[15px] font-black text-white">My Assignments</h2>
              </div>
              <button onClick={() => navigate('/my-assignments')} className="text-[11px] font-bold text-[#22c55e]">All</button>
            </div>
            {assignmentRows.length > 0 ? (
              <div className="space-y-2">
                {assignmentRows.map((assignment) => (
                  <button
                    key={assignment.id}
                    onClick={() => navigate(`/events/${assignment.event_id}`)}
                    className="flex w-full items-center gap-3 rounded-[0.55rem] bg-white/[0.045] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.075]"
                  >
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${assignment.status === 'confirmed' ? 'bg-[#22c55e]' : assignment.status === 'declined' ? 'bg-red-400' : 'bg-amber-400'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-black text-white">{assignment.events?.title || 'Upcoming service'}</span>
                      <span className="mt-0.5 block truncate text-[11px] font-semibold text-white/45">
                        {assignment.roles?.name || 'Team'}{assignment.events?.start_time ? ` · ${formatTime12Hour(assignment.events.start_time)}` : ''}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-[0.55rem] bg-white/[0.045]">
                <DashboardEmptyState
                  icon={dashboardLoadIssues.has('assignments') ? AlertCircle : CheckCircle2}
                  title={dashboardLoadIssues.has('assignments') ? 'Unable to load assignments' : 'No current assignments'}
                  description={dashboardLoadIssues.has('assignments') ? 'Check your connection and try again.' : 'Your next serving schedule will appear here.'}
                  actionLabel={dashboardLoadIssues.has('assignments') ? 'Try again' : undefined}
                  onAction={dashboardLoadIssues.has('assignments') ? () => loadDashboardData() : undefined}
                  compact
                />
              </div>
            )}
          </section>

          <section className="dashboard-panel rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#15191a]">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserX className="h-4 w-4 text-[#22c55e]" />
                <h2 className="text-[15px] font-black text-white">Team Availability</h2>
              </div>
              <button onClick={() => navigate('/request-leave')} className="text-[11px] font-bold text-[#22c55e]">Open</button>
            </div>
            {teamAvailabilityRows.length > 0 ? (
              <div className="space-y-2">
                {teamAvailabilityRows.map((member) => {
                  const memberName = `${member.profiles?.first_name || ''} ${member.profiles?.last_name || ''}`.trim() || member.profiles?.nickname || 'Team member';
                  const dateLabel = member.unavailable_date || member.start_date;
                  return (
                    <button aria-haspopup="dialog"
                      key={member.id}
                      onClick={() => setSelectedUnavailability(member)}
                      className="flex w-full items-center gap-3 rounded-[0.55rem] bg-white/[0.045] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.075]"
                    >
                      <Avatar
                        src={member.profiles?.avatar_url}
                        firstName={member.profiles?.first_name || member.profiles?.nickname || 'Team'}
                        lastName={member.profiles?.last_name}
                        size="sm"
                        className="ring-1 ring-white/10"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-black text-white">{memberName}</span>
                        <span className="mt-0.5 block truncate text-[11px] font-semibold text-white/45">{dateLabel ? format(parseISO(dateLabel), 'MMM d') : 'Upcoming'}{member.reason ? ` · ${member.reason}` : ''}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-[0.55rem] bg-white/[0.045]">
                <DashboardEmptyState
                  icon={dashboardLoadIssues.has('availability') ? AlertCircle : CheckCircle2}
                  title={dashboardLoadIssues.has('availability') ? 'Unable to load availability' : 'Everyone is currently available'}
                  description={dashboardLoadIssues.has('availability') ? 'Check your connection and try again.' : 'Approved leave dates will appear here.'}
                  actionLabel={dashboardLoadIssues.has('availability') ? 'Try again' : undefined}
                  onAction={dashboardLoadIssues.has('availability') ? () => loadDashboardData() : undefined}
                  compact
                />
              </div>
            )}
          </section>

          <DashboardAttentionPanel items={attentionItems} onNavigate={navigate} />
        </motion.section>

        <motion.section variants={item} className="md:hidden">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[18px] font-black text-white">Songs This Week</h2>
            <button onClick={() => navigate('/songs')} className="-mr-2 inline-flex min-h-11 items-center px-2 text-[12px] font-bold text-[#22c55e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e]">See all</button>
          </div>
          <div className="flex snap-x gap-3 overflow-x-auto pb-1 no-scrollbar" style={{ WebkitOverflowScrolling: 'touch' }}>
            {weekSongs.length === 0 ? (
              <div className="w-full rounded-[0.55rem] bg-white/[0.045]">
                <DashboardEmptyState
                  icon={dashboardLoadIssues.has('events') || dashboardLoadIssues.has('setlists') ? AlertCircle : Music}
                  title={dashboardLoadIssues.has('events') || dashboardLoadIssues.has('setlists') ? 'Unable to load scheduled songs' : 'No songs scheduled'}
                  description={dashboardLoadIssues.has('events') || dashboardLoadIssues.has('setlists') ? 'Check your connection and try loading the dashboard again.' : 'Songs from this week’s event setlists will appear here.'}
                  actionLabel={dashboardLoadIssues.has('events') || dashboardLoadIssues.has('setlists') ? 'Try again' : undefined}
                  onAction={dashboardLoadIssues.has('events') || dashboardLoadIssues.has('setlists') ? () => loadDashboardData() : undefined}
                  compact
                />
              </div>
            ) : weekSongs.map((song) => (
              <a
                key={song.key}
                href={getSongListenUrl(song.song)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-[132px] max-w-[132px] snap-start text-left"
              >
                <SongArtwork song={getDashboardArtworkSong(song.song) || song.song} youtubeUrl={song.youtubeUrl} className="aspect-square w-full rounded-[0.45rem]" />
                <p className="mt-2 line-clamp-2 text-[12px] font-bold leading-tight text-white">{song.title}</p>
                <p className="mt-0.5 truncate text-[11px] font-semibold text-white/50">{song.artist}</p>
              </a>
            ))}
          </div>
        </motion.section>

        <motion.section variants={item} aria-label="Recent announcements" className="dashboard-announcements-section min-w-0 lg:hidden">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-black text-white">Recent Announcements</h2>
            <button onClick={() => navigate('/announcements')} className="-mr-2 inline-flex min-h-11 items-center px-2 text-[12px] font-bold text-[#22c55e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22c55e]">See all</button>
          </div>
          {announcementRows.length === 0 ? (
            <DashboardEmptyState
              icon={dashboardLoadIssues.has('announcements') ? AlertCircle : Megaphone}
              title={dashboardLoadIssues.has('announcements') ? 'Unable to load announcements' : recentAnnouncements.length === 0 ? 'No announcements yet' : 'No matching announcements'}
              description={dashboardLoadIssues.has('announcements') ? 'Check your connection and try loading this section again.' : recentAnnouncements.length === 0 ? 'Important ministry updates will appear here when they are posted.' : 'No recent announcements match this dashboard filter.'}
              actionLabel={dashboardLoadIssues.has('announcements') ? 'Try again' : recentAnnouncements.length === 0 && (isLeader || isOrgAdmin) ? 'Create announcement' : activeHubFilter !== 'all' ? 'Show all' : undefined}
              onAction={dashboardLoadIssues.has('announcements') ? () => loadDashboardData() : recentAnnouncements.length === 0 && (isLeader || isOrgAdmin) ? () => navigate('/announcements', { state: { openModal: 'announce' } }) : activeHubFilter !== 'all' ? () => setActiveHubFilter('all') : undefined}
            />
          ) : (
            <ul>
              {announcementRows.map(announcement => {
                const author = announcement.profiles;
                const date = parseISO(announcement.created_at);
                const preview = getAnnouncementPreview(announcement);
                return (
                  <li key={announcement.id} className="group">
                    <button
                      type="button"
                      onClick={() => navigate(`/announcements/${announcement.id}`)}
                      className="flex w-full items-start gap-3 !bg-none text-left transition-opacity active:opacity-60 focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      {author?.first_name ? (
                        <Avatar
                          src={author.avatar_url}
                          firstName={author.first_name}
                          lastName={author.last_name}
                          size="md"
                          className="mt-3.5 !h-11 !w-11"
                        />
                      ) : (
                        <span className="mt-3.5 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300">
                          <Megaphone className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 border-b border-slate-200 py-3.5 group-last:border-transparent dark:border-white/10 dark:group-last:border-transparent">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="line-clamp-2 break-words text-[15px] font-bold leading-5 text-slate-900 dark:text-white">{announcement.title}</span>
                          <time
                            dateTime={announcement.created_at}
                            title={format(date, 'MMM d, yyyy')}
                            className="shrink-0 text-[12px] font-medium text-slate-500 dark:text-slate-400"
                          >
                            {format(date, 'MMM d')}
                          </time>
                        </span>
                        {preview && <span className="mt-1 line-clamp-2 break-words text-[13px] leading-[18px] text-slate-600 dark:text-slate-400">{preview}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </motion.section>

      </motion.div>

      <Modal open={!!selectedUnavailability} onClose={() => setSelectedUnavailability(null)} title="Team Availability" size="md" headerIcon={<Calendar className="h-4 w-4" />} bodyClassName="!p-0">
        {selectedUnavailability && (
          <div className="p-5 sm:p-6">
            <div className="flex items-start gap-3 border-b border-slate-200 pb-5 dark:border-white/[0.09]">
              <Avatar src={selectedUnavailability.profiles?.avatar_url} firstName={selectedUnavailability.profiles?.first_name || '?'} lastName={selectedUnavailability.profiles?.last_name} size="md" className="!h-12 !w-12 shrink-0 ring-1 ring-slate-200 dark:ring-white/[0.12]" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Team member</p>
                <p className="mt-1 truncate text-lg font-extrabold text-slate-950 dark:text-white">{selectedUnavailability.profiles?.first_name} {selectedUnavailability.profiles?.last_name}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${selectedUnavailability.status === 'approved' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'}`}>{selectedUnavailability.status}</span>
            </div>
            <div className="grid gap-5 py-5 sm:grid-cols-2">
              <div><p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Unavailable on</p><p className="mt-1.5 text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">{selectedUnavailability.leave_type === 'range' && selectedUnavailability.start_date && selectedUnavailability.end_date ? `${format(parseISO(selectedUnavailability.start_date), 'MMM d')} – ${format(parseISO(selectedUnavailability.end_date), 'MMMM d, yyyy')}` : selectedUnavailability.unavailable_date ? format(parseISO(selectedUnavailability.unavailable_date), 'EEEE, MMMM d, yyyy') : '—'}</p></div>
              {selectedUnavailability.reviewed_at && <div><p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Reviewed</p><p className="mt-1.5 text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">{format(parseISO(selectedUnavailability.reviewed_at), 'MMM d, yyyy · h:mm a')}</p></div>}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/[0.09] dark:bg-white/[0.04]"><p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Reason</p><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">{selectedUnavailability.reason || 'No reason provided'}</p></div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-5 dark:border-white/[0.09]">
              <button onClick={() => setSelectedUnavailability(null)} className="btn-secondary">Close</button>
              {isProductionDirector && <button aria-haspopup="dialog" onClick={() => setShowDeleteConfirm(true)} className="btn-danger flex items-center gap-2"><Trash2 className="h-4 w-4" />Delete</button>}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={showDeleteConfirm} onClose={() => setShowDeleteConfirm(false)} title="Delete Request" size="sm">
        <p className="text-sm text-gray-700 dark:text-gray-300">Are you sure you want to delete this unavailability request? This action cannot be undone.</p>
        <div className="mt-6 flex gap-3 justify-end">
          <button onClick={() => setShowDeleteConfirm(false)} className="btn-secondary">Cancel</button>
          <button onClick={handleConfirmDelete} className="btn-danger">Delete</button>
        </div>
      </Modal>
    </div>
  );
}
