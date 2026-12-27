import { useDesktopLayout } from '../hooks/usePhoneLayout';
import { GlassMotionPanel } from './GlassMotionPanel';
import { useCallback, useEffect, useRef, useState } from "react";
import { isDesktopApp } from '../lib/desktopPlatform';
import { useNavigate, useLocation } from "react-router-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { GlassTabBar, type SearchOrigin } from "./GlassTabBar";
import { GlassRefraction } from "./GlassRefraction";
import { Bell, CalendarCheck, CalendarClock, CalendarOff, LayoutDashboard, Megaphone, QrCode as AttendanceQrScanIcon } from "./ServeIcons";
import "./NavigationGlass.css";
import {
  ArrowLeftRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  ListChecks,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Layers3,
  MessageCircle,
  Monitor,
  Music2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  User,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useTheme, type ThemeMode } from "../contexts/ThemeContext";
import { useToast } from "../contexts/ToastContext";
import { useUnreadCounts } from "../hooks/useUnreadCounts";
import { NotificationBell } from "./NotificationBell";
import { Avatar } from "./Avatar";
import { Modal } from "./Modal";
import { PushNotificationSetting } from "./PushNotificationSetting";
import {
  MOBILE_NAV_STYLE_CHANGE_EVENT,
  fetchMobileNavStylePreference,
  getDefaultMobileNavStyle,
  getStoredMobileNavStyle,
  saveMobileNavStylePreference,
  type MobileNavStyle,
} from "../lib/mobileNavPreference";
import { supabase } from "../lib/supabase";
import { preloadPrimaryRoutes, preloadRoute } from "../lib/routePreload";
import { playGlobalClickSound } from "../lib/interactionSounds";
import { useSmartBack } from "../lib/navigationHistory";
import {
  AnnouncementsNavIcon,
  EventsNavIcon,
  HomeNavIcon,
  LeaveNavIcon,
  LibraryNavIcon,
  MemberViewNavIcon,
  MessagesNavIcon,
  PrivacyNavIcon,
  SetsNavIcon,
  SettingsNavIcon,
  SongsNavIcon,
  SoundNavIcon,
  SwapsNavIcon,
  TeamNavIcon,
  VideosNavIcon,
  type NavigationIcon as NavIcon,
} from "./NavigationIcons";
type GlobalSearchKind = "event" | "song" | "setlist" | "person" | "page";
interface GlobalSearchResult {
  id: string;
  kind: GlobalSearchKind;
  title: string;
  subtitle: string;
  path: string;
}
interface SearchAnchorRect {
  left: number;
  top: number;
  width: number;
}

interface NavItem {
  path: string;
  activePaths?: string[];
  label: string;
  shortLabel?: string;
  icon: NavIcon;
  tone?: string;
  badgeKey?:
    "announcements" | "events" | "notifications" | "pendingLeave" | "messages";
  badgeColor?: "red" | "blue" | "amber";
  exact?: boolean;
}

const globalSearchTypeMeta: Record<
  GlobalSearchKind,
  { label: string; icon: LucideIcon; tone: string }
> = {
  event: {
    label: "Event",
    icon: Calendar,
    tone: "text-emerald-300 bg-emerald-500/14",
  },
  song: { label: "Song", icon: Music2, tone: "text-sky-300 bg-sky-500/14" },
  setlist: {
    label: "Set",
    icon: ListChecks,
    tone: "text-violet-300 bg-violet-500/14",
  },
  person: {
    label: "Person",
    icon: User,
    tone: "text-amber-300 bg-amber-500/14",
  },
  page: { label: "Page", icon: Layers3, tone: "text-white/70 bg-white/[0.08]" },
};

import { MESSENGER_ENABLED } from '../lib/features';

const mobileNavItems: NavItem[] = ([
  { path: "/dashboard", label: "Home", icon: HomeNavIcon, exact: true },
  {
    path: "/events",
    label: "Schedule",
    icon: EventsNavIcon,
    badgeKey: "events",
    badgeColor: "red",
  },
  {
    path: "/messages",
    label: "Chat",
    icon: MessagesNavIcon,
    badgeKey: "messages",
    badgeColor: "red",
  },
  {
    path: "/announcements",
    label: "Announcements",
    shortLabel: "News",
    icon: AnnouncementsNavIcon,
    badgeKey: "announcements",
    badgeColor: "blue",
  },
  { path: "/library", label: "Library", icon: LibraryNavIcon },
] satisfies NavItem[]).filter(item => MESSENGER_ENABLED || item.path !== '/messages');

const sidebarMainItems: NavItem[] = ([
  {
    path: "/dashboard",
    label: "Home",
    icon: HomeNavIcon,
    exact: true,
  },
  {
    path: "/events",
    label: "Events",
    icon: EventsNavIcon,
    badgeKey: "events",
    badgeColor: "red",
  },
  {
    path: "/announcements",
    label: "Announcements",
    icon: AnnouncementsNavIcon,
    badgeKey: "announcements",
    badgeColor: "blue",
  },
  {
    path: "/messages",
    label: "Chat",
    icon: MessagesNavIcon,
    badgeKey: "messages",
    badgeColor: "red",
  },
] satisfies NavItem[]).filter(item => MESSENGER_ENABLED || item.path !== '/messages');

function MenuMark() {
  return (
    <svg className="menu-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" fill="currentColor">
      <rect x="3" y="12.6" width="22" height="2.8" rx="1.4" />
      <rect x="3" y="12.6" width="22" height="2.8" rx="1.4" />
      <rect x="3" y="12.6" width="22" height="2.8" rx="1.4" />
    </svg>
  );
}

function SidebarBadge({
  count,
  color,
}: {
  count: number;
  color?: "red" | "blue" | "amber";
}) {
  if (count <= 0) return null;
  const bg =
    color === "blue"
      ? "bg-blue-500"
      : color === "amber"
        ? "bg-amber-500"
        : "bg-red-500";
  return (
    <span
      className={`flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full ${bg} text-white text-[10px] font-bold leading-none`}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

function Tooltip({
  label,
  active = false,
  touchVisible = false,
  onActivate,
  children,
}: {
  label: string;
  active?: boolean;
  touchVisible?: boolean;
  onActivate?: () => void;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div
      className={`desktop-sidebar-tooltip-anchor relative flex items-center ${visible || touchVisible ? 'is-tooltip-visible' : ''} ${active ? 'is-active' : ''}`}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      <AnimatePresence>
        {(visible || touchVisible) && (
          <motion.button
            type="button"
            onClick={onActivate}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="desktop-sidebar-tooltip absolute inset-y-0 left-0 z-50 flex w-max min-w-[108px] items-center whitespace-nowrap rounded-[9px] border pl-[52px] pr-3 text-left text-[12px] font-semibold leading-none"
          >
            <span>{label}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

interface NavigationProps {
  hideMobile?: boolean;
  hideMobileAll?: boolean;
  hideMobileHeader?: boolean;
  collapsed: boolean;
  onCollapsedChange: (v: boolean) => void;
  collapseAfterNavigate?: boolean;
  mobileOpen: boolean;
  onMobileOpenChange: (v: boolean) => void;
  mobileChromeHidden?: boolean;
}

export function Navigation({
  hideMobile,
  hideMobileAll,
  hideMobileHeader = false,
  collapsed,
  onCollapsedChange,
  collapseAfterNavigate = false,
  mobileOpen,
  onMobileOpenChange,
  mobileChromeHidden = false,
}: NavigationProps) {
  const navigate = useNavigate();
  const desktop = useDesktopLayout();
  const location = useLocation();
  const {
    user,
    isLeader,
    isOrgAdmin,
    isPlatformOwner,
    capabilities,
    canApproveLeave,
    profile,
    signOut,
    organization,
    savedAccounts,
    addSavedAccount,
    switchAccount,
    forgetSavedAccount,
    canPreviewMemberView,
    isViewingAsMember,
    isViewingAsSongLeader,
    setViewingAsMember,
    setViewingAsSongLeader,
  } = useAuth();
  const { toast } = useToast();
  const { theme, mode, setMode, toggle: toggleTheme } = useTheme();
  const prefersReducedMotion = useReducedMotion();
  const unread = useUnreadCounts();
  const switchableSavedAccounts = savedAccounts.filter(
    (account) => account.userId !== user?.id,
  );

  const [mobileNavStyle, setMobileNavStyle] = useState<MobileNavStyle>(
    getStoredMobileNavStyle,
  );
  const [savingNavStyle, setSavingNavStyle] = useState(false);
  const isMobileSettingsRoute = location.pathname === '/settings';
  const smartBackFromSettings = useSmartBack('/dashboard');
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(
    null,
  );
  const [switchingAccountMeta, setSwitchingAccountMeta] = useState<{
    id: string;
    name: string;
    email: string;
  } | null>(null);
  const [showAddAccountModal, setShowAddAccountModal] = useState(false);
  const [addAccountEmail, setAddAccountEmail] = useState("");
  const [addAccountPassword, setAddAccountPassword] = useState("");
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [addAccountLoading, setAddAccountLoading] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [searchOrigin, setSearchOrigin] = useState<SearchOrigin>();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [menuSettingsOpen, setMenuSettingsOpen] = useState(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const settingsBackRef = useRef<HTMLButtonElement>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const searchScrollRef = useRef<HTMLDivElement>(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState<
    GlobalSearchResult[]
  >([]);
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchAnchorRect, setGlobalSearchAnchorRect] =
    useState<SearchAnchorRect | null>(null);
  const [desktopProfileOpen, setDesktopProfileOpen] = useState(false);
  const [touchPreviewPath, setTouchPreviewPath] = useState<string | null>(null);
  const mobileSettingsScrollRef = useRef<HTMLDivElement | null>(null);
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null);
  const globalSearchMobileInputRef = useRef<HTMLInputElement | null>(null);
  const globalSearchFormRef = useRef<HTMLFormElement | null>(null);
  const globalSearchDialogRef = useRef<HTMLDivElement | null>(null);
  const mobileSettingsScrollTopRef = useRef(0);

  useEffect(() => {
    if (!touchPreviewPath) return;

    const dismissTouchPreview = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("[data-collapsed-nav-item]")
      ) {
        return;
      }
      setTouchPreviewPath(null);
    };

    document.addEventListener("pointerdown", dismissTouchPreview);
    return () => document.removeEventListener("pointerdown", dismissTouchPreview);
  }, [touchPreviewPath]);

  const isActive = useCallback(
    (item: NavItem) => {
      if (
        item.activePaths?.some(
          (path) =>
            location.pathname === path ||
            location.pathname.startsWith(`${path}/`),
        )
      ) {
        return true;
      }
      if (item.path === "/library") {
        return ["/library", "/songs", "/sets", "/videos"].some((p) =>
          location.pathname.startsWith(p),
        );
      }
      if (
        item.path === "/leadership/overview" ||
        item.path === "/leadership/church"
      ) {
        return location.pathname.startsWith("/leadership");
      }
      if (item.exact) return location.pathname === item.path;
      return location.pathname.startsWith(item.path);
    },
    [location.pathname],
  );

  useEffect(() => {
    const handleStyleChange = () =>
      setMobileNavStyle(getStoredMobileNavStyle());
    window.addEventListener(
      MOBILE_NAV_STYLE_CHANGE_EVENT,
      handleStyleChange as EventListener,
    );
    window.addEventListener("storage", handleStyleChange);
    return () => {
      window.removeEventListener(
        MOBILE_NAV_STYLE_CHANGE_EVENT,
        handleStyleChange as EventListener,
      );
      window.removeEventListener("storage", handleStyleChange);
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;

    let cancelled = false;
    fetchMobileNavStylePreference(user.id).then((style) => {
      if (!cancelled && style) setMobileNavStyle(style);
    });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (isMobileSettingsRoute && !mobileOpen && window.matchMedia("(max-width: 1023px)").matches) {
      onMobileOpenChange(true);
    }
  }, [isMobileSettingsRoute, mobileOpen, onMobileOpenChange]);

  const openMenuSettings = useCallback(() => {
    globalSearchMobileInputRef.current?.blur();
    setGlobalSearchQuery("");
    setMenuSettingsOpen(true);
    window.requestAnimationFrame(() => settingsBackRef.current?.focus({ preventScroll: true }));
  }, []);

  const returnToMenu = () => {
    setMenuSettingsOpen(false);
    window.requestAnimationFrame(() => settingsButtonRef.current?.focus({ preventScroll: true }));
  };

  const closeMobileSettings = () => {
    onMobileOpenChange(false);
    if (isMobileSettingsRoute) {
      smartBackFromSettings();
      return;
    }
    setSearchOrigin(undefined);
    setMenuSettingsOpen(false);
    setGlobalSearchQuery("");
    setMobileSearchOpen(true);
  };

  useEffect(() => {
    if (!user?.id) return;

    const preload = () => {
      void preloadPrimaryRoutes();
    };
    const requestIdle = window.requestIdleCallback?.bind(window);
    if (requestIdle) {
      const idleId = requestIdle(preload, { timeout: 1200 });
      return () => window.cancelIdleCallback(idleId);
    }

    const timeoutId = setTimeout(preload, 350);
    return () => clearTimeout(timeoutId);
  }, [user?.id]);

  const handleNav = useCallback(
    (path: string) => {
      // Route changes can synchronously replace the clicked navigation item
      // before the document-level click listener observes it. Play the shared
      // cue here while this is still the active user gesture.
      playGlobalClickSound();
      setMobileSearchOpen(false);
      void preloadRoute(path);
      navigate(path);
      if (collapseAfterNavigate) onCollapsedChange(true);
      onMobileOpenChange(false);
      setDesktopProfileOpen(false);
    },
    [collapseAfterNavigate, navigate, onCollapsedChange, onMobileOpenChange],
  );

  useEffect(() => {
    const panel = mobileSettingsScrollRef.current;
    if (mobileOpen && panel) panel.scrollTop = mobileSettingsScrollTopRef.current;
  }, [mobileOpen]);

  const getBadgeCount = (item: NavItem) => {
    if (!item.badgeKey) return 0;
    if (item.badgeKey === "announcements") return unread.announcements || 0;
    if (item.badgeKey === "events") return unread.events || 0;
    if (item.badgeKey === "pendingLeave") return unread.pendingLeave || 0;
    if (item.badgeKey === "messages") return unread.messages || 0;
    return 0;
  };

  const updateGlobalSearchAnchor = useCallback(() => {
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      setGlobalSearchAnchorRect(null);
      return;
    }

    const rect = globalSearchFormRef.current?.getBoundingClientRect();
    if (!rect) {
      setGlobalSearchAnchorRect(null);
      return;
    }

    setGlobalSearchAnchorRect({
      left: Math.round(rect.left),
      top: Math.round(rect.bottom + 10),
      width: Math.round(rect.width),
    });
  }, []);

  const openGlobalSearch = useCallback((origin?: SearchOrigin) => {
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      if (mobileOpen) return;
      if (mobileSearchOpen) {
        globalSearchMobileInputRef.current?.focus();
      } else {
        setGlobalSearchQuery("");
        setMenuSettingsOpen(false);
        setSearchOrigin(origin);
        setMobileSearchOpen(true);
      }
      return;
    }
    updateGlobalSearchAnchor();
    setGlobalSearchOpen(true);
    globalSearchInputRef.current?.focus();
  }, [updateGlobalSearchAnchor, mobileOpen, mobileSearchOpen]);

  const scheduleGlobalSearchOpen = useCallback(() => {
    window.setTimeout(openGlobalSearch, 0);
  }, [openGlobalSearch]);

  const closeGlobalSearch = useCallback(() => {
    setGlobalSearchOpen(false);
  }, []);

  const handleGlobalResultSelect = useCallback(
    (result: GlobalSearchResult) => {
      setGlobalSearchOpen(false);
      setDesktopProfileOpen(false);
      setGlobalSearchQuery("");
      setGlobalSearchResults([]);
      if (mobileSearchOpen && result.path === "/settings") {
        openMenuSettings();
        return;
      }
      handleNav(result.path);
    },
    [handleNav, mobileSearchOpen, openMenuSettings],
  );

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDesktopProfileOpen(false);
        openGlobalSearch();
      }
      if (event.key === "Escape") {
        closeGlobalSearch();
        setDesktopProfileOpen(false);
      }
    };

    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  }, [closeGlobalSearch, openGlobalSearch]);

  useEffect(() => {
    if (!globalSearchOpen) return undefined;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (globalSearchFormRef.current?.contains(target)) return;
      if (globalSearchDialogRef.current?.contains(target)) return;
      closeGlobalSearch();
    };

    updateGlobalSearchAnchor();
    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    window.addEventListener("resize", updateGlobalSearchAnchor);
    window.addEventListener("scroll", updateGlobalSearchAnchor, true);

    return () => {
      document.removeEventListener(
        "pointerdown",
        handleOutsidePointerDown,
        true,
      );
      window.removeEventListener("resize", updateGlobalSearchAnchor);
      window.removeEventListener("scroll", updateGlobalSearchAnchor, true);
    };
  }, [closeGlobalSearch, globalSearchOpen, updateGlobalSearchAnchor]);

  useEffect(() => {
    if (!globalSearchOpen && !mobileSearchOpen) return;
    setSearchFailed(false);

    const query = globalSearchQuery.trim();
    if (mobileSearchOpen) {
      setGlobalSearchResults([]);
      setGlobalSearchLoading(query.length >= 2);
      if (query.length < 2) return;
    }
    if (query.length < 2) {
      setGlobalSearchLoading(false);
      setGlobalSearchResults([
        {
          id: "page-events",
          kind: "page",
          title: "Events",
          subtitle: "Schedule, create, and review services",
          path: "/events",
        },
        {
          id: "page-songs",
          kind: "page",
          title: "Songs",
          subtitle: "Chord charts and song library",
          path: "/songs",
        },
        {
          id: "page-sets",
          kind: "page",
          title: "Sets",
          subtitle: "Setlists and past worship sets",
          path: "/sets",
        },
        {
          id: "page-team",
          kind: "page",
          title: "Team Roster",
          subtitle: "People, roles, and ministries",
          path: "/leadership/team",
        },
      ]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setGlobalSearchLoading(true);
      const pattern = `%${query}%`;
      const lowerQuery = query.toLowerCase();

      try {
        const [eventsRes, songsRes, profilesRes, setlistsRes] =
          await Promise.all([
            supabase
              .from("events")
              .select("id, title, event_type, event_date, start_time")
              .or(`title.ilike.${pattern},event_type.ilike.${pattern}`)
              .order("event_date", { ascending: false })
              .limit(6),
            supabase
              .from("songs")
              .select("id, title, artist, song_key")
              .or(
                `title.ilike.${pattern},artist.ilike.${pattern},song_key.ilike.${pattern}`,
              )
              .order("title")
              .limit(6),
            supabase
              .from("profiles")
              .select("id, first_name, last_name, nickname")
              .or(
                `first_name.ilike.${pattern},last_name.ilike.${pattern},nickname.ilike.${pattern}`,
              )
              .order("first_name")
              .limit(6),
            supabase
              .from("setlists")
              .select("id, status, event_id, events(id, title, event_date)")
              .order("created_at", { ascending: false })
              .limit(40),
          ]);

        if (cancelled) return;
        setSearchFailed(Boolean(eventsRes.error || songsRes.error || profilesRes.error || setlistsRes.error));


        const eventResults: GlobalSearchResult[] = (
          (eventsRes.data || []) as Array<{
            id: string;
            title: string;
            event_type?: string | null;
            event_date?: string | null;
            start_time?: string | null;
          }>
        ).map((event) => ({
          id: `event-${event.id}`,
          kind: "event",
          title: event.title,
          subtitle:
            [event.event_type, event.event_date].filter(Boolean).join(" · ") ||
            "Event",
          path: `/events/${event.id}`,
        }));

        const songResults: GlobalSearchResult[] = (
          (songsRes.data || []) as Array<{
            id: string;
            title: string;
            artist?: string | null;
            song_key?: string | null;
          }>
        ).map((song) => ({
          id: `song-${song.id}`,
          kind: "song",
          title: song.title,
          subtitle:
            [song.artist, song.song_key ? `Key ${song.song_key}` : ""]
              .filter(Boolean)
              .join(" · ") || "Song library",
          path: `/songs?search=${encodeURIComponent(song.title)}`,
        }));

        const personResults: GlobalSearchResult[] = (
          (profilesRes.data || []) as Array<{
            id: string;
            first_name?: string | null;
            last_name?: string | null;
            nickname?: string | null;
          }>
        ).map((person) => {
          const name =
            [person.first_name, person.last_name]
              .filter(Boolean)
              .join(" ")
              .trim() ||
            person.nickname ||
            "Team member";
          return {
            id: `person-${person.id}`,
            kind: "person",
            title: name,
            subtitle: person.nickname
              ? `Nickname: ${person.nickname}`
              : "Team member",
            path: `/leadership/team?search=${encodeURIComponent(name)}`,
          };
        });

        const setlistResults: GlobalSearchResult[] = (
          (setlistsRes.data || []) as Array<{
            id: string;
            status?: string | null;
            event_id?: string | null;
            events?:
              | {
                  id?: string;
                  title?: string | null;
                  event_date?: string | null;
                }
              | Array<{
                  id?: string;
                  title?: string | null;
                  event_date?: string | null;
                }>
              | null;
          }>
        )
          .map((setlist) => {
            const event = Array.isArray(setlist.events)
              ? setlist.events[0]
              : setlist.events;
            return { setlist, event };
          })
          .filter(({ event }) => {
            const haystack = [event?.title, event?.event_date, "setlist", "set"]
              .filter(Boolean)
              .join(" ")
              .toLowerCase();
            return haystack.includes(lowerQuery);
          })
          .slice(0, 6)
          .map(({ setlist, event }) => ({
            id: `setlist-${setlist.id}`,
            kind: "setlist",
            title: event?.title || "Untitled setlist",
            subtitle:
              [setlist.status, event?.event_date].filter(Boolean).join(" · ") ||
              "Setlist",
            path: event?.id ? `/events/${event.id}` : "/sets",
          }));

        setGlobalSearchResults(
          [
            ...eventResults,
            ...songResults,
            ...setlistResults,
            ...personResults,
          ].slice(0, 12),
        );
      } catch {
        if (!cancelled) setSearchFailed(true);
      } finally {
        if (!cancelled) setGlobalSearchLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [globalSearchOpen, globalSearchQuery, mobileSearchOpen]);

  const sidebarManagementItems: NavItem[] = [
    {
      path: canApproveLeave ? "/leadership/leave" : "/request-leave",
      label: canApproveLeave ? "Leave Queue" : "Request Leave",
      icon: LeaveNavIcon,
      ...(canApproveLeave
        ? { badgeKey: "pendingLeave" as const, badgeColor: "red" as const }
        : {}),
    },
    ...(isLeader || capabilities.review_setlists || capabilities.approve_swaps
      ? [
          ...(isLeader || capabilities.review_setlists ? [{
            path: "/leadership/setlists",
            label: "Setlist Queue",
            icon: SetsNavIcon,
          }] : []),
          ...(isLeader || capabilities.approve_swaps ? [{
            path: "/leadership/swaps",
            label: "Swap Requests",
            icon: SwapsNavIcon,
          }] : []),
        ]
      : []),
    ...(isLeader || isOrgAdmin
      ? [
          {
            path: "/leadership/team",
            activePaths: [
              "/leadership/team",
              "/leadership/accountability",
            ],
            label: "Team",
            icon: TeamNavIcon,
          },
        ]
      : []),
  ];
  const sidebarAdminItems: NavItem[] = [
    ...(isOrgAdmin || isPlatformOwner ? [{
      path: "/admin/settings",
      label: "Admin Settings",
      icon: SettingsNavIcon,
    }] : []),
  ];
  const displayName = profile?.nickname || profile?.first_name || "";
  const fullName =
    `${profile?.first_name || ""} ${profile?.last_name || ""}`.trim();

  // A review link changes this tab only. The saved preference still drives normal sessions.
  const [previewNav, setPreviewNav] = useState(() => import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('previewNav') : null);
  const useDockedMobileNav = previewNav === 'floating' ? false : previewNav === 'docked' || mobileNavStyle === 'docked';
  const bottomNavItems: NavItem[] = [
    ...mobileNavItems.filter(item => ['/dashboard', '/events', '/library'].includes(item.path)),
    ...mobileNavItems.filter(item => item.path === (MESSENGER_ENABLED ? '/messages' : '/announcements')),
  ];
  const matchedIndex = bottomNavItems.findIndex(isActive);
  // The field and the menu glyph share one spring. The modal remains mounted
  // for 200ms on dismissal so the reverse animation can finish.
  const searchTransition = prefersReducedMotion
    ? { duration: 0 }
    : mobileSearchOpen
      ? { type: 'spring' as const, stiffness: 270, damping: 25, mass: 0.9 }
      : { duration: 0.19, ease: 'easeInOut' as const };
  const hideBottomMobileNav = mobileChromeHidden && !mobileSearchOpen;
  const mobileTitle = location.pathname.startsWith("/events")
    ? "Events"
    : location.pathname.startsWith("/announcements")
      ? "Announcements"
      : ["/library", "/songs", "/sets"].some((path) =>
            location.pathname.startsWith(path),
          )
        ? "Library"
        : "ServeSync";
  const desktopLibraryItems = [
    {
      title: "Songs",
      caption: "Charts & library",
      path: "/songs",
      icon: SongsNavIcon,
    },
    {
      title: "Setlists",
      caption: "Approved setlists",
      path: "/sets",
      icon: SetsNavIcon,
    },
    {
      title: "Videos",
      caption: "Training media",
      path: "/videos",
      icon: VideosNavIcon,
    },
  ];
  const isDesktopListItemActive = (path: string) => {
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  const sidebarWidth = collapsed ? 64 : 236;
  const desktopPageTitle = location.pathname.startsWith('/events/') ? 'Event Details'
    : location.pathname.startsWith('/announcements/') ? 'Announcement'
    : location.pathname.startsWith('/messages/') ? 'Conversation'
    : location.pathname.startsWith('/dashboard') ? 'Home'
    : location.pathname.startsWith('/my-assignments') ? 'My assignments'
    : location.pathname.startsWith('/settings/notifications') ? 'Notification settings'
    : location.pathname.startsWith('/notifications') ? 'Notifications'
    : location.pathname.startsWith('/profile') ? 'Profile'
    : location.pathname.startsWith('/settings/privacy') ? 'Privacy & Account'
    : location.pathname.startsWith('/settings/sounds') ? 'Sound & Feedback'
    : [...sidebarMainItems, ...sidebarManagementItems, ...sidebarAdminItems].find((entry) => isActive(entry))?.label
      || desktopLibraryItems.find((entry) => isDesktopListItemActive(entry.path))?.title
      || 'Workspace';

  const handleMobileNavStyleChange = async (style: MobileNavStyle) => {
    if (!user?.id || style === mobileNavStyle || savingNavStyle) return;

    setSavingNavStyle(true);
    try {
      await saveMobileNavStylePreference(user.id, style);
      setPreviewNav(null);
      setMobileNavStyle(style);
      toast(
        "success",
        `Navigation style set to ${style === "floating" ? "Floating" : "Docked"}`,
      );
    } catch {
      toast("error", "Failed to save navigation style");
    } finally {
      setSavingNavStyle(false);
    }
  };

  const handleSwitchAccount = async (targetUserId: string) => {
    if (targetUserId === user?.id || switchingAccountId) return;

    const targetAccount = savedAccounts.find(
      (account) => account.userId === targetUserId,
    );
    if (!targetAccount) {
      toast("error", "Saved account not found");
      return;
    }

    setSwitchingAccountId(targetUserId);
    setSwitchingAccountMeta({
      id: targetAccount.userId,
      name: targetAccount.displayName,
      email: targetAccount.email,
    });

    const { error } = await switchAccount(targetUserId);
    if (error) {
      setSwitchingAccountId(null);
      setSwitchingAccountMeta(null);
      toast("error", error.message);
      return;
    }

    onMobileOpenChange(false);
    setMobileSearchOpen(false);
    setDesktopProfileOpen(false);
    toast("success", "Account switched");
    setSwitchingAccountId(null);
    setSwitchingAccountMeta(null);
    navigate("/dashboard");
  };

  const handleForgetSavedAccount = (accountUserId: string) => {
    forgetSavedAccount(accountUserId);
    toast("info", "Saved account removed from this device");
  };

  const handleAddAnotherAccount = () => {
    setAddAccountEmail("");
    setAddAccountPassword("");
    setShowAddPassword(false);
    setDesktopProfileOpen(false);
    setShowAddAccountModal(true);
  };

  const handleSaveAnotherAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addAccountEmail.trim() || !addAccountPassword) return;

    setAddAccountLoading(true);
    const { error } = await addSavedAccount(
      addAccountEmail,
      addAccountPassword,
    );
    setAddAccountLoading(false);

    if (error) {
      toast("error", error.message);
      return;
    }

    setShowAddAccountModal(false);
    setAddAccountEmail("");
    setAddAccountPassword("");
    setShowAddPassword(false);
    toast("success", "Account saved on this device");
  };

  const handleToggleMemberView = () => {
    if (isViewingAsSongLeader) {
      setViewingAsSongLeader(false);
      setDesktopProfileOpen(false);
      onMobileOpenChange(false);
      toast("success", "Admin view restored");
      return;
    }

    const nextValue = !isViewingAsMember;
    setViewingAsMember(nextValue);
    setDesktopProfileOpen(false);
    onMobileOpenChange(false);

    if (nextValue) {
      toast("info", "Member view enabled. Your admin access is unchanged.");
      return;
    }

    toast("success", "Admin view restored");
  };

  const baseProfileMenuItems: Array<{
    icon: LucideIcon | NavIcon;
    label: string;
    desc: string;
    path?: string;
    show: boolean;
    badge?: number;
    color: string;
    action?: () => void;
  }> = [
    {
      icon: User,
      label: "Profile",
      desc: "Account and personal settings",
      path: "/profile",
      show: true,
      color: "#10b981",
    },
    {
      icon: RefreshCw,
      label: "App updates",
      desc: "Check for updates and saved content",
      path: "/settings/app",
      show: true,
      color: "#10b981",
    },
    ...(canPreviewMemberView
      ? [{
          icon: isViewingAsMember || isViewingAsSongLeader ? EyeOff : Eye,
          label: isViewingAsSongLeader
            ? "Exit Song Leader view"
            : isViewingAsMember
              ? "Exit member view"
              : "View as member",
          desc: isViewingAsMember || isViewingAsSongLeader
            ? "Restore admin and leadership tools"
            : "Preview the standard member experience",
          show: true,
          color: isViewingAsMember || isViewingAsSongLeader ? "#f59e0b" : "#60a5fa",
          action: handleToggleMemberView,
        }]
      : []),
    {
      icon: BookOpen,
      label: "Songs",
      desc: "Song library and chord charts",
      path: "/songs",
      show: true,
      color: "#16a34a",
    },
    {
      icon: Video,
      label: "Videos",
      desc: "Training and reference videos",
      path: "/videos",
      show: true,
      color: "#0ea5e9",
    },
    {
      icon: ListChecks,
      label: "Sets",
      desc: "Approved setlists",
      path: "/sets",
      show: true,
      color: "#10b981",
    },
    {
      icon: CalendarOff,
      label: "Request Leave",
      desc: "Submit unavailability",
      path: "/request-leave",
      show: true,
      color: "#f59e0b",
    },
  ];

  const leadershipMenuItems: typeof baseProfileMenuItems = [
    {
      icon: CalendarClock,
      label: "Leave Queue",
      desc: "Review leave requests",
      path: "/leadership/leave",
      show: !!canApproveLeave,
      badge: unread.pendingLeave,
      color: "#f59e0b",
    },
    {
      icon: ListChecks,
      label: "Setlist Queue",
      desc: "Review submitted setlists",
      path: "/leadership/setlists",
      show: isLeader || capabilities.review_setlists,
      badge: unread.pendingSetlists,
      color: "#16a34a",
    },
    {
      icon: ArrowLeftRight,
      label: "Swap Requests",
      desc: "Review swap requests",
      path: "/leadership/swaps",
      show: isLeader || capabilities.approve_swaps,
      badge: unread.pendingSwaps,
      color: "#0ea5e9",
    },
    {
      icon: Users,
      label: "Team",
      desc: "Roster and accountability",
      path: "/leadership/team",
      show:
        isLeader ||
        isOrgAdmin ||
        capabilities.manage_members ||
        capabilities.manage_accountability,
      color: "#8b5cf6",
    },
  ].filter((item) => item.show);

  const adminMenuItems: typeof baseProfileMenuItems = [
    {
      icon: Settings,
      label: "Admin Settings",
      desc: "Church policies and access controls",
      path: "/admin/settings",
      show: isOrgAdmin || isPlatformOwner,
      color: "#10b981",
    },
  ].filter((item) => item.show);

  const settingsMenuItem: (typeof baseProfileMenuItems)[number] = {
    icon: Settings,
    label: "Settings",
    desc: "Navigation, accounts, notifications",
    show: true,
    color: "#94a3b8",
    path: "/settings",
    action: openMenuSettings,
  };

  const primaryMenuItems = baseProfileMenuItems.filter((item) => item.show);
  const assignmentsItem: (typeof primaryMenuItems)[number] = {
    icon: CalendarCheck, label: "My assignments", desc: "Your schedule and responses",
    path: "/my-assignments", show: true, color: "#087553",
  };
  const leadershipItems: typeof primaryMenuItems = [
    ...(isLeader ? [{ icon: LayoutDashboard, label: "Overview", desc: "Leadership tools", show: true, color: "#087553", path: "/leadership/overview" }] : []),
    ...leadershipMenuItems,
    ...adminMenuItems,
  ];
  const newsItem: (typeof primaryMenuItems)[number] = {
    icon: Megaphone, label: "News", desc: "Announcements", path: "/announcements",
    badge: unread.announcements, show: true, color: "#087553",
  };
  const headerItems: typeof primaryMenuItems = [
    { icon: AttendanceQrScanIcon, label: "Scan QR", desc: "Attendance", path: "/attendance/scan", show: true, color: "#087553" },
    { icon: Bell, label: "Inbox", desc: "Notifications", path: "/notifications", show: true, color: "#087553" },
  ];

  // The menu supplements the visible tabs and header. Chat has its own header.
  const menuGroups = [
    { title: "My team", items: [
      assignmentsItem,
      ...primaryMenuItems.filter(item => item.path === "/request-leave"),
      ...(!bottomNavItems.some(tab => tab.path === newsItem.path) ? [newsItem] : []),
      ...(hideMobileHeader ? headerItems : []),
    ] },
    { title: "Leadership", items: leadershipItems, grid: true },
    { title: "Account", items: primaryMenuItems.filter(item => item.action) },
  ];

  // Search still reaches tabs, Library views, header shortcuts and nested settings.
  const term = globalSearchQuery.trim().toLowerCase();
  const destinations = [
    ...primaryMenuItems,
    assignmentsItem,
    ...leadershipItems,
    settingsMenuItem,
    { label: "Privacy & Account", desc: "Security and account controls", path: "/settings/privacy" },
    { label: "Sound & Feedback", desc: "Interaction sounds", path: "/settings/sounds" },
    ...sidebarMainItems.map(({ label, path }) => ({
      label, path,
      desc: path === "/events" ? "Schedule, events and services" :
        path === "/messages" ? "Team messages" :
        path === newsItem.path ? newsItem.label : "Dashboard",
    })),
    { label: "Library", desc: "Songs, sets and videos", path: "/library" },
    ...headerItems,
  ];
  const pages: GlobalSearchResult[] = destinations.flatMap(({ label, desc, path }) => {
    if (!path) return [];
    if (term ? !(label + " " + desc).toLowerCase().includes(term)
             : !["/events", "/songs", "/sets", "/leadership/team"].includes(path)) return [];
    return [{ id: "page-" + path, kind: "page", title: label, subtitle: desc, path }];
  });
  const searchItems = [...pages, ...(term.length >= 2 ? globalSearchResults : [])];
  const handleSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && searchItems.length) {
      event.preventDefault();
      document.querySelector<HTMLButtonElement>("#search-list button")?.focus();
    }
    if (event.key === "Escape" && globalSearchQuery) {
      event.preventDefault();
      event.stopPropagation();
      setGlobalSearchQuery("");
    }
  };
  const searchList = (
    <section id="search-list" aria-label="Search results"
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = buttons.findIndex(button => button === event.target);
        const next = index + (event.key === "ArrowDown" ? 1 : -1);
        if (next < 0) (mobileSearchOpen ? globalSearchMobileInputRef : globalSearchInputRef).current?.focus();
        else buttons[next]?.focus();
      }}>
      <h3 role="status">
        {!term ? "Quick links" : globalSearchLoading ? "Searching…" :
          searchItems.length ? searchItems.length + (searchItems.length === 1 ? " result" : " results") :
          term.length < 2 ? "Type another letter to search" : searchFailed ? "Search unavailable" : "No results"}
      </h3>
      {searchFailed && <p className="muted">Some results couldn’t load. Check your connection and try again.</p>}
      {!globalSearchLoading && !searchFailed && !searchItems.length && term.length >= 2 &&
        <p className="muted">Try a service, song, person or tool.</p>}
      {searchItems.map((item) => {
        const { icon: Icon, label } = globalSearchTypeMeta[item.kind];
        return (
          <button type="button" key={item.id} onClick={() => handleGlobalResultSelect(item)}>
            <Icon aria-hidden />
            <span>{item.title}<small>{item.kind !== "page" && label + " · "}{item.subtitle}</small></span>
            <ChevronRight aria-hidden />
          </button>
        );
      })}
    </section>
  );

  const openSearchAction = (item: (typeof primaryMenuItems)[number]) => {
    setMobileSearchOpen(false);
    if (item.action) item.action();
    else if (item.path) handleNav(item.path);
  };

  const renderNavItem = (item: NavItem, isCollapsed: boolean) => {
    const active = isActive(item);
    const Icon = item.icon;
    const badge = getBadgeCount(item);
    const iconTone = active
      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
      : isCollapsed
        ? "bg-transparent text-slate-600 dark:text-white/55"
        : "bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-white/55";

    if (isCollapsed) {
      const openCollapsedItem = () => {
        if (
          window.matchMedia("(hover: none)").matches &&
          touchPreviewPath !== item.path
        ) {
          setTouchPreviewPath(item.path);
          return;
        }
        setTouchPreviewPath(null);
        handleNav(item.path);
      };

      return (
        <Tooltip
          key={item.path}
          label={item.label}
          active={active}
          touchVisible={touchPreviewPath === item.path}
          onActivate={() => {
            setTouchPreviewPath(null);
            handleNav(item.path);
          }}
        >
          <button
            data-collapsed-nav-item
            aria-label={item.badgeKey === 'events' && badge > 0 ? `Events, ${badge} assignments awaiting your response` : item.label}
            aria-current={active ? "page" : undefined}
            onClick={openCollapsedItem}
            onPointerEnter={() => {
              void preloadRoute(item.path);
            }}
            onFocus={() => {
              void preloadRoute(item.path);
            }}
            onTouchStart={() => {
              void preloadRoute(item.path);
            }}
            className={`desktop-nav-link group relative mx-auto flex h-11 w-11 items-center justify-center rounded-[0.85rem] border transition-all duration-200 ${
              active
                ? "border-slate-200 bg-white text-slate-900 dark:border-white/[0.10] dark:bg-white/[0.08] dark:text-white"
                : "border-transparent text-slate-600 hover:border-slate-200 hover:bg-white hover:text-slate-900 dark:text-white/58 dark:hover:border-white/[0.08] dark:hover:bg-white/[0.065] dark:hover:text-white"
            }`}
          >
            {active && !desktop && (
              <motion.div
                layoutId="activeNavBg"
                className="absolute inset-0 rounded-[0.8rem]"
                transition={{ type: "spring", stiffness: 460, damping: 38 }}
              />
            )}
            <div className="relative flex h-9 w-9 items-center justify-center overflow-visible">
              <span className={`absolute inset-0 flex items-center justify-center overflow-hidden rounded-[0.6rem] ${iconTone}`}>
                <Icon
                  active={active}
                  className="relative h-[18px] w-[18px] shrink-0"
                  style={{ width: "18px", height: "18px" }}
                />
              </span>
              {badge > 0 && (
                <span
                  data-sidebar-badge
                  className={`absolute -right-0.5 -top-0.5 z-20 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[9px] font-bold leading-none text-white ring-2 ring-[#f8fafc] dark:ring-[#101010] ${item.badgeColor === "blue" ? "bg-blue-500" : item.badgeColor === "amber" ? "bg-amber-500" : "bg-red-500"}`}
                >
                  {badge > 9 ? "9+" : badge}
                </span>
              )}
            </div>
          </button>
        </Tooltip>
      );
    }

    return (
      <button
        key={item.path}
        aria-label={item.badgeKey === 'events' && badge > 0 ? `Events, ${badge} assignments awaiting your response` : undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => handleNav(item.path)}
        onPointerEnter={() => {
          void preloadRoute(item.path);
        }}
        onFocus={() => {
          void preloadRoute(item.path);
        }}
        onTouchStart={() => {
          void preloadRoute(item.path);
        }}
        className={`desktop-nav-link relative group flex h-12 w-full items-center gap-3 rounded-[0.8rem] border px-1.5 text-[13px] transition-all duration-200 ${
          active
                ? "border-slate-200 bg-white font-semibold text-slate-900 dark:border-white/[0.10] dark:bg-white/[0.08] dark:text-white"
                : "border-transparent font-normal text-slate-600 hover:border-slate-200 hover:bg-white hover:text-slate-900 dark:text-white/62 dark:hover:border-white/[0.08] dark:hover:bg-white/[0.065] dark:hover:text-white"
        }`}
      >
        {active && !desktop && (
          <motion.div
            layoutId="activeNavBg"
            className="absolute inset-0 rounded-[0.8rem]"
            transition={{ type: "spring", stiffness: 460, damping: 38 }}
          />
        )}
        <span
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[0.6rem] ${iconTone}`}
        >
          <Icon
            active={active}
            className="relative h-[18px] w-[18px] shrink-0"
            style={{ width: "18px", height: "18px" }}
          />
        </span>
        <span className="relative flex-1 truncate text-left">{item.label}</span>
        {badge > 0 && <SidebarBadge count={badge} color={item.badgeColor} />}
      </button>
    );
  };

  const renderMobileSettingsPanel = (inMenu = false) => (
    <>
      <div
        className="border-b border-black/[0.06] px-4 pb-4 dark:border-white/[0.08]"
        style={{ paddingTop: inMenu ? "1rem" : "calc(env(safe-area-inset-top) + 1.35rem)" }}
      >
        <div className="flex items-center gap-3">
          <button
            ref={inMenu ? settingsBackRef : undefined}
            type="button"
            onClick={inMenu ? returnToMenu : closeMobileSettings}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-black/[0.08] text-gray-500 transition-colors hover:bg-black/[0.04] hover:text-gray-900 dark:border-white/[0.08] dark:text-gray-300 dark:hover:bg-white/[0.06] dark:hover:text-white"
            aria-label={inMenu ? "Back to menu" : "Back to previous page"}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[20px] font-black leading-tight text-gray-900 dark:text-white">
              Settings
            </p>
            <p className="mt-0.5 truncate text-[12px] font-semibold text-gray-500 dark:text-gray-300">
              Navigation, accounts, notifications
            </p>
          </div>
        </div>
      </div>

      <div
        ref={mobileSettingsScrollRef}
        data-mobile-menu-scroll
        onScroll={(event) => {
          mobileSettingsScrollTopRef.current = event.currentTarget.scrollTop;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain touch-action-pan-y px-3 py-3"
      >
        <div className="space-y-4">
          <section className="hidden lg:block rounded-[1.55rem] border border-black/[0.06] bg-black/[0.02] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <p className="mb-3 text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">Appearance</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Appearance mode">
              {([
                { value: 'light', label: 'Light', icon: Sun },
                { value: 'dark', label: 'Dark', icon: Moon },
                { value: 'system', label: 'System', icon: Monitor },
              ] as const).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setMode(value as ThemeMode)}
                  aria-pressed={mode === value}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${mode === value ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[0.09] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.09]'}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-4 text-slate-500 dark:text-slate-400">System follows your device appearance.</p>
          </section>
          <section className="rounded-[1.55rem] border border-black/[0.06] bg-black/[0.02] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <div className="mb-3">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                Navigation Look
              </p>
              <h3 className="mt-1 text-[15px] font-black tracking-[-0.02em] text-gray-900 dark:text-white">
                Choose bottom nav style.
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: "floating", label: "Floating", hint: "iOS pill" },
                  { id: "docked", label: "Docked", hint: "Bottom bar" },
                ] as const
              ).map((option) => {
                const active = mobileNavStyle === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleMobileNavStyleChange(option.id)}
                    disabled={savingNavStyle}
                    className={`rounded-2xl border px-3 py-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
                      active
                        ? "border-emerald-400/45 bg-emerald-400/[0.13] text-emerald-950 dark:text-white shadow-[0_0_30px_-20px_rgba(16,185,129,0.75)]"
                        : "border-black/[0.08] bg-white/70 text-gray-700 hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-gray-200 dark:hover:bg-white/[0.07]"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span>
                        <span className="block text-[12px] font-black">
                          {option.label}
                        </span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-gray-500 dark:text-gray-400">
                          {option.hint}
                        </span>
                      </span>
                      {active && (
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_0_5px_rgba(52,211,153,0.12)]" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] font-semibold text-gray-500 dark:text-gray-400">
              Default on this device:{" "}
              {getDefaultMobileNavStyle() === "floating"
                ? "Floating"
                : "Docked"}
            </p>
          </section>

          <section className="rounded-[1.55rem] border border-black/[0.06] bg-black/[0.02] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Account Switcher
                </p>
                <h3 className="mt-1 text-[15px] font-black tracking-[-0.02em] text-gray-900 dark:text-white">
                  Saved on this device.
                </h3>
              </div>
              <button aria-haspopup="dialog"
                type="button"
                onClick={handleAddAnotherAccount}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-emerald-950 shadow-[0_10px_22px_-12px_rgba(16,185,129,0.8)]"
                aria-label="Add account"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              {savedAccounts.map((account) => {
                const isCurrent = account.userId === user?.id;
                const isSwitching = switchingAccountId === account.userId;
                return (
                  <div
                    key={account.userId}
                    className="flex items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-white/72 px-2.5 py-2.5 dark:border-white/[0.07] dark:bg-black/10"
                  >
                    <Avatar
                      src={account.avatarUrl}
                      firstName={account.displayName || account.email || "?"}
                      size="sm"
                      className="!h-9 !w-9 rounded-full ring-1 ring-black/10 dark:ring-white/10"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-black text-gray-900 dark:text-white">
                        {account.displayName || "Saved account"}
                      </p>
                      <p className="truncate text-[10px] font-mono font-semibold text-gray-500 dark:text-gray-400">
                        {account.email}
                      </p>
                    </div>
                    {isCurrent ? (
                      <span className="rounded-full bg-emerald-400/[0.13] px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-emerald-800 dark:text-emerald-200">
                        Current
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchAccount(account.userId)}
                        disabled={isSwitching}
                        className="flex h-8 items-center justify-center gap-1.5 rounded-full bg-emerald-400/[0.13] px-2.5 text-[10px] font-black text-emerald-800 transition-colors hover:bg-emerald-400/[0.18] disabled:cursor-not-allowed disabled:opacity-60 dark:text-emerald-200"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isSwitching ? "animate-spin" : ""}`}
                        />
                        Switch
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleForgetSavedAccount(account.userId)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-red-500/10 hover:text-red-500 dark:text-gray-500 dark:hover:text-red-300"
                      aria-label="Forget saved account"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <button aria-haspopup="dialog"
              type="button"
              onClick={handleAddAnotherAccount}
              className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-white/70 text-[12px] font-black text-gray-700 transition-colors hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-gray-100 dark:hover:bg-white/[0.075]"
            >
              <Plus className="h-4 w-4" />
              Save another login
            </button>
          </section>

          <section>
            <p className="mb-2 px-1 text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
              App settings
            </p>
            <button
              type="button"
              onClick={() => handleNav('/settings/app')}
              className="flex w-full items-center gap-3 rounded-[1.4rem] border border-black/[0.06] bg-white/72 px-3.5 py-3.5 text-left transition-colors hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:hover:bg-white/[0.07]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/[0.13] text-emerald-700 dark:text-emerald-200">
                <Settings className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-black text-gray-900 dark:text-white">Updates & saved content</span>
                <span className="mt-0.5 block text-[11px] font-semibold text-gray-500 dark:text-white/45">Check for updates and manage device storage</span>
              </span>
              <ChevronRight className="h-4 w-4 text-gray-400 dark:text-white/40" />
            </button>
            <button
              type="button"
              onClick={() => handleNav('/settings/sounds')}
              className="mt-2 flex w-full items-center gap-3 rounded-[1.4rem] border border-black/[0.06] bg-white/72 px-3.5 py-3.5 text-left transition-colors hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:hover:bg-white/[0.07]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/[0.13] text-emerald-700 dark:text-emerald-200">
                <Volume2 className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-black text-gray-900 dark:text-white">Sound & feedback</span>
                <span className="mt-0.5 block text-[11px] font-semibold text-gray-500 dark:text-white/45">Choose interaction sounds for this device</span>
              </span>
              <ChevronRight className="h-4 w-4 text-gray-400 dark:text-white/40" />
            </button>
          </section>

          <section>
            <p className="mb-2 px-1 text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
              Device Alerts
            </p>
            <PushNotificationSetting surface="drawer" />
          </section>

          <section className="pb-4" aria-labelledby="mobile-privacy-help-title">
            <p id="mobile-privacy-help-title" className="mb-2 px-1 text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
              Privacy & help
            </p>
            <div className="overflow-hidden rounded-[1.4rem] border border-black/[0.06] bg-white/72 dark:border-white/[0.08] dark:bg-white/[0.045]">
              <button type="button" onClick={() => handleNav('/settings/privacy')} className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-[13px] font-bold text-gray-800 hover:bg-black/[0.04] dark:text-white dark:hover:bg-white/[0.06]">
                <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
                <span className="flex-1">Privacy & account</span>
                <ChevronRight className="h-4 w-4 text-gray-400 dark:text-white/40" />
              </button>
              {([
                { label: 'Privacy notice', href: '/privacy.html' },
                { label: 'Delete account or data', href: '/delete-account.html' },
                { label: 'Pilot terms', href: '/pilot-terms.html' },
                { label: 'Contact support', href: 'mailto:babcreations11@gmail.com?subject=ServeSync%20account%20or%20privacy%20request' },
              ] as const).map(({ label, href }) => (
                <a key={label} href={href} className="flex min-h-12 items-center border-t border-black/[0.06] px-4 text-[13px] font-semibold text-gray-700 hover:bg-black/[0.04] dark:border-white/[0.08] dark:text-white/75 dark:hover:bg-white/[0.06]" {...(href.startsWith('/') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  {label}
                </a>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );

  return (
    <div className="contents">
      {/* ── Desktop top bar ── */}
      <div className="desktop-top-bar fixed top-0 right-0 z-50 hidden items-center gap-5 border-b border-slate-200 bg-white/95 px-6 text-slate-900 dark:border-white/[0.07] dark:text-white lg:flex" style={{ backgroundColor: theme === 'dark' ? '#050505' : '#f8f8fa' }}>
        <div className="desktop-page-heading min-w-0 shrink-0">
          <span className="desktop-org-name truncate">{organization?.name || 'ServeSync'}</span>
          <ChevronRight aria-hidden className="h-4 w-4 shrink-0" />
          <span className="block truncate text-[17px] font-bold leading-tight">{desktopPageTitle}</span>
        </div>

        <form
          ref={globalSearchFormRef}
          onSubmit={(event) => {
            event.preventDefault();
            if (globalSearchResults[0])
              handleGlobalResultSelect(globalSearchResults[0]);
          }}
          className="desktop-global-search flex h-11 max-w-[560px] flex-1 items-center gap-3 rounded-[0.65rem] border border-slate-200 bg-slate-100 px-3.5 text-slate-900 transition-colors focus-within:border-emerald-500 dark:border-white/[0.10] dark:bg-[#151515] dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:focus-within:bg-[#181818]"
        >
          <Search className="h-5 w-5 shrink-0 text-slate-500 dark:text-white/60" />
          <input
            ref={globalSearchInputRef}
            value={globalSearchQuery}
            onFocus={scheduleGlobalSearchOpen}
            onClick={scheduleGlobalSearchOpen}
            onChange={(event) => {
              setGlobalSearchQuery(event.target.value);
              setGlobalSearchOpen(true);
              updateGlobalSearchAnchor();
            }}
            className="min-w-0 flex-1 bg-transparent text-[13px] font-semibold text-slate-900 outline-none placeholder:text-slate-500 dark:text-white dark:placeholder:text-white/46"
            placeholder="Search events, songs, people, sets..."
            aria-label="Search events, songs, people, sets"
          />
          {globalSearchQuery ? (
            <button
              type="button"
              onClick={() => {
                setGlobalSearchQuery("");
                updateGlobalSearchAnchor();
                globalSearchInputRef.current?.focus();
              }}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-white/42 dark:hover:bg-white/[0.08] dark:hover:text-white"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button aria-haspopup="dialog"
              type="button"
              onClick={() => openGlobalSearch()}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-500 transition-colors hover:text-slate-900 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-white/46 dark:hover:bg-white/[0.09] dark:hover:text-white"
              aria-label="Open search"
            >
              ⌘ K
            </button>
          )}
        </form>

        <div className="ml-auto flex items-center gap-3">
          <NotificationBell />
          {MESSENGER_ENABLED && <button
            onClick={() => handleNav("/messages")}
            className="relative flex h-11 w-11 items-center justify-center rounded-full text-slate-800 transition-colors hover:bg-slate-100 dark:text-white dark:hover:bg-white/[0.08]"
            aria-label="Chat"
          >
            <MessageCircle className="h-6 w-6" />
            {unread.messages > 0 && (
              <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-[#22c55e]" />
            )}
          </button>}
          <button
            onClick={() => {
              setGlobalSearchOpen(false);
              setDesktopProfileOpen((open) => !open);
            }}
            className={`flex items-center gap-2 rounded-full px-1.5 py-1 transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.08] ${desktopProfileOpen ? "bg-slate-100 dark:bg-white/[0.08]" : ""}`}
            aria-label="Open profile menu"
            aria-expanded={desktopProfileOpen}
          >
            <Avatar
              src={profile?.avatar_url}
              firstName={profile?.first_name || "?"}
              lastName={profile?.last_name}
              size="sm"
              className="!h-8 !w-8 ring-1 ring-white/10"
            />
            <ChevronRight
              className={`h-4 w-4 text-slate-500 transition-transform dark:text-white/70 ${desktopProfileOpen ? "-rotate-90" : "rotate-90"}`}
            />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {desktopProfileOpen && (
          <>
            <motion.button
              aria-label="Close profile menu"
              className="fixed inset-0 z-[55] cursor-default bg-transparent"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.1 }}
              onClick={() => setDesktopProfileOpen(false)}
            />
            <motion.div
              initial={false}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.985 }}
              transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="theme-popover fixed right-5 top-[4.55rem] z-[95] hidden w-[290px] overflow-hidden rounded-[0.9rem] border border-[#d3d4dd] bg-white text-[#474a65] shadow-[0_24px_80px_-34px_rgba(34,38,58,0.2)] dark:border-white/[0.10] dark:bg-[#121212] dark:text-white dark:shadow-[0_24px_80px_-34px_rgba(0,0,0,0.92)] lg:block"
              role="menu"
              aria-label="Profile menu"
            >
              <div className="border-b border-white/[0.08] p-3">
                <button
                  type="button"
                  onClick={() => handleNav("/profile")}
                  className="group flex w-full items-center gap-3 rounded-[0.75rem] bg-white/[0.045] p-2.5 text-left transition-colors hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                  role="menuitem"
                  aria-label="Open profile"
                >
                  <Avatar
                    src={profile?.avatar_url}
                    firstName={profile?.first_name || "?"}
                    lastName={profile?.last_name}
                    size="sm"
                    className="ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-black leading-tight text-white">
                      {displayName || fullName || "Profile"}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] font-semibold leading-tight text-white/42">
                      {profile?.email}
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-400/[0.13] px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-emerald-200">
                    Current
                  </span>
                  <ChevronRight className="h-4 w-4 text-white/28 transition-colors group-hover:text-white/72" />
                </button>
              </div>

              <div className="border-t border-white/[0.08] p-2">
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/34">
                      Accounts
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-white/42">
                      Switch without signing out
                    </p>
                  </div>
                  <button aria-haspopup="dialog"
                    type="button"
                    onClick={handleAddAnotherAccount}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-emerald-950 transition-colors hover:bg-emerald-300"
                    aria-label="Save another login"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                  {switchableSavedAccounts.length === 0 ? (
                    <div className="rounded-[0.7rem] border border-white/[0.08] bg-white/[0.035] px-3 py-2.5">
                      <p className="text-[12px] font-semibold text-white/55">
                        No other saved accounts yet.
                      </p>
                      <button aria-haspopup="dialog"
                        type="button"
                        onClick={handleAddAnotherAccount}
                        className="mt-2 text-[11px] font-black text-emerald-300 transition-colors hover:text-emerald-200"
                      >
                        Save another login
                      </button>
                    </div>
                  ) : (
                    switchableSavedAccounts.map((account) => {
                      const isSwitching = switchingAccountId === account.userId;
                      return (
                        <div
                          key={account.userId}
                          className="flex items-center gap-2 rounded-[0.7rem] px-2.5 py-2 transition-colors hover:bg-white/[0.05]"
                        >
                          <Avatar
                            src={account.avatarUrl}
                            firstName={
                              account.displayName || account.email || "?"
                            }
                            size="sm"
                            className="!h-8 !w-8 rounded-full ring-1 ring-white/10"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12px] font-black leading-tight text-white">
                              {account.displayName || "Saved account"}
                            </p>
                            <p className="mt-0.5 truncate text-[10px] font-semibold leading-tight text-white/38">
                              {account.email}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSwitchAccount(account.userId)}
                            disabled={isSwitching || switchingAccountId !== null}
                            className="flex h-8 items-center justify-center gap-1.5 rounded-full bg-emerald-400/[0.13] px-2.5 text-[10px] font-black text-emerald-200 transition-colors hover:bg-emerald-400/[0.20] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${isSwitching ? "animate-spin" : ""}`}
                            />
                            Switch
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="border-t border-white/[0.08] p-2">
                <button
                  type="button"
                  onClick={() => {
                    setDesktopProfileOpen(false);
                    void signOut().catch(error => toast('error', error instanceof Error ? error.message : 'Could not sign out.'));
                  }}
                  className="flex w-full items-center gap-3 rounded-[0.7rem] px-3 py-2.5 text-left text-red-300 transition-colors hover:bg-red-500/10"
                  role="menuitem"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-[0.65rem] bg-red-500/10 text-red-300">
                    <LogOut className="h-[18px] w-[18px]" />
                  </span>
                  <span className="text-[13px] font-black">Sign out</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {globalSearchOpen && (
          <>
            <motion.button
              aria-label="Close search"
              className="fixed inset-x-0 bottom-0 top-0 z-[55] cursor-default bg-black/18 lg:top-[4.5rem]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0 } }}
              transition={{ duration: 0.06 }}
              onPointerDown={closeGlobalSearch}
              onClick={closeGlobalSearch}
            />
            <GlassMotionPanel
              ref={globalSearchDialogRef}
              style={
                globalSearchAnchorRect
                  ? {
                      left: globalSearchAnchorRect.left,
                      top: globalSearchAnchorRect.top,
                      width: globalSearchAnchorRect.width,
                    }
                  : undefined
              }
              className="theme-popover fixed left-1/2 top-[4.6rem] z-[90] w-[min(92vw,620px)] -translate-x-1/2 overflow-hidden rounded-[0.9rem] border border-[#d3d4dd] bg-white text-[#474a65] shadow-[0_24px_80px_-34px_rgba(34,38,58,0.2)] dark:border-white/[0.10] dark:bg-[#121212] dark:text-white dark:shadow-[0_24px_80px_-34px_rgba(0,0,0,0.92)] lg:-translate-x-0"
              role="dialog"
              aria-label="Global search"
            >
              <div className="max-h-[min(68vh,540px)] overflow-y-auto p-2">
                <div className="flex items-center justify-between px-2 pb-2 pt-1">
                  <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/36">
                    {globalSearchQuery.trim().length >= 2
                      ? "Search results"
                      : "Quick search"}
                  </p>
                  {globalSearchLoading && (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#22c55e]" />
                  )}
                </div>

                {!globalSearchLoading && globalSearchResults.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <Search className="mx-auto h-6 w-6 text-white/24" />
                    <p className="mt-3 text-[14px] font-black text-white">
                      No results found
                    </p>
                    <p className="mt-1 text-[12px] font-semibold text-white/42">
                      Try a song title, service name, setlist, or team member.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {globalSearchResults.map((result) => {
                      const meta = globalSearchTypeMeta[result.kind];
                      const Icon = meta.icon;
                      return (
                        <button
                          key={result.id}
                          type="button"
                          onClick={() => handleGlobalResultSelect(result)}
                          className="group flex w-full items-center gap-3 rounded-[0.7rem] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.07]"
                        >
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.65rem] ${meta.tone}`}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-black text-white">
                              {result.title}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] font-semibold text-white/42">
                              {meta.label} · {result.subtitle}
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-white/28 transition-colors group-hover:text-white/72" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </GlassMotionPanel>
          </>
        )}
      </AnimatePresence>

      {/* ── Mobile top bar ── */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-x-0 top-0 z-40 bg-white dark:bg-[#050505] lg:hidden ${hideMobileAll || hideMobileHeader ? "hidden" : ""}`}
        style={{ height: "calc(env(safe-area-inset-top) + 2px)" }}
      />
      <div
        data-mobile-header="true"
        className={`fixed inset-x-0 top-0 z-50 flex items-end justify-between overflow-visible lg:hidden ${hideMobileAll || hideMobileHeader ? "hidden" : ""} ${mobileOpen ? "invisible pointer-events-none" : ""}`}
        style={{
          background: theme === 'dark' ? '#050505' : '#f8f8fa',
          borderBottom: "none",
          boxShadow: "none",
          paddingTop: "env(safe-area-inset-top)",
          height: "calc(3.5rem + env(safe-area-inset-top))",
          // Keep the shared phone header on WebKit's normal text-painting path.
          // Even an inactive transform transition can leave a fixed element
          // rasterized at a soft resolution after the drawer has closed.
          transform: "none",
          filter: "none",
          transition: "none",
          willChange: "auto",
          backfaceVisibility: "visible",
        }}
      >
        <div className="relative z-10 flex h-14 w-full items-center justify-between gap-2 bg-white px-4 pb-0 dark:bg-[#050505]">
          <div className="flex min-w-0 items-center gap-2 px-1.5 py-1.5">
            <Avatar
              src={profile?.avatar_url}
              firstName={profile?.first_name || "?"}
              lastName={profile?.last_name}
              size="sm"
              className="!h-8 !w-8 !text-[11px] ring-1 ring-white/10"
            />
            <div className="min-w-0">
              <p className="truncate text-[20px] font-black leading-tight text-slate-900 dark:text-white">
                {mobileTitle}
              </p>
            </div>
          </div>

          <div className="relative z-20 flex items-center gap-1">
            <NotificationBell />
            <button
              onClick={() => handleNav("/attendance/scan")}
              className="group relative flex h-10 w-10 items-center justify-center rounded-full text-slate-900 transition-colors hover:bg-slate-100 active:bg-slate-200 dark:text-white dark:hover:bg-white/[0.08] dark:active:bg-white/[0.12]"
              aria-label="Scan attendance QR"
              title="Scan attendance QR"
            >
              <AttendanceQrScanIcon className="h-[1.65rem] w-[1.65rem] text-slate-900 transition-opacity group-hover:opacity-90 dark:text-white" />
            </button>
          </div>
        </div>
      </div>

      <Modal
        open={mobileOpen && !hideMobileAll}
        title="Settings"
        hideHeader
        onClose={() => isMobileSettingsRoute ? closeMobileSettings() : onMobileOpenChange(false)}
        onBack={closeMobileSettings}
        dialogClassName="h-[86dvh]"
        bodyClassName="!p-0 !overflow-hidden flex flex-col"
      >
        {renderMobileSettingsPanel()}
      </Modal>

      {/* ── Desktop sidebar ── */}
      <motion.aside
        animate={{ width: sidebarWidth }}
        transition={{ duration: desktop || prefersReducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="desktop-sidebar fixed left-0 z-40 hidden flex-col border-r border-slate-200 bg-[#f8fafc] dark:border-white/[0.09] dark:bg-[#101010] lg:flex"
        style={{ overflow: "visible" }}
      >
        <div
          className={`flex h-full flex-col bg-[#f8fafc] dark:bg-[#101010] ${collapsed ? "overflow-visible" : "overflow-hidden"}`}
        >
            <button
              type="button"
              onClick={() => handleNav('/dashboard')}
              aria-label="Go to dashboard"
              className={`desktop-sidebar-brand flex h-16 shrink-0 items-center border-b border-slate-200 text-left dark:border-white/10 ${collapsed ? 'justify-center' : 'gap-2.5 px-4'}`}
            >
              <img src="/servesync-mark-transparent.png" alt="" aria-hidden="true" className="desktop-brand-mark h-8 w-8 shrink-0 object-contain" />
              {!collapsed && <span className="truncate text-[16px] font-bold tracking-tight text-slate-950 dark:text-white">ServeSync</span>}
            </button>
            <motion.div
              key={collapsed ? "collapsed" : "expanded"}
              initial={desktop || prefersReducedMotion ? false : { opacity: 0.45, x: collapsed ? 5 : -5 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: "easeOut" }}
              className={`desktop-sidebar-scroll min-h-0 min-w-0 flex-1 ${collapsed ? "overflow-visible px-2 pb-2 pt-5" : "overflow-y-auto overscroll-y-contain touch-action-pan-y [-webkit-overflow-scrolling:touch] px-3 pb-3 pt-5 no-scrollbar"}`}
          >
            <div
              className={`flex items-center pb-2 pt-1 ${collapsed ? "justify-center" : "px-2.5"}`}
            >
              {!collapsed && (
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-white/45">
                  Main
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              {sidebarMainItems.map((item) => renderNavItem(item, collapsed))}
            </div>

            {!collapsed && (
              <>
                <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  <div className="mb-2 px-2.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500 dark:text-white/45">
                      Ministry Library
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {desktopLibraryItems.map((entry) => {
                      const active = isDesktopListItemActive(entry.path);
                      return (
                      <button
                        key={entry.title}
                        onClick={() => handleNav(entry.path)}
                        onPointerEnter={() => {
                          void preloadRoute(entry.path);
                        }}
                        onFocus={() => {
                          void preloadRoute(entry.path);
                        }}
                        onTouchStart={() => {
                          void preloadRoute(entry.path);
                        }}
                        aria-current={active ? "page" : undefined}
                        className={`desktop-library-link group flex w-full items-center gap-3 rounded-[0.8rem] border px-1.5 py-1.5 text-left transition-colors ${active ? "border-slate-200 bg-white dark:border-white/[0.10] dark:bg-white/[0.08]" : "border-transparent hover:border-slate-200 hover:bg-white dark:hover:border-white/[0.08] dark:hover:bg-white/[0.065]"}`}
                      >
                        <span
                          className={`relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[0.6rem] ${active ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-white/55"}`}
                        >
                          <entry.icon
                            active={active}
                            className="h-[18px] w-[18px]"
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] font-semibold leading-tight text-slate-900 dark:text-white">
                            {entry.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] font-semibold leading-tight text-slate-500 dark:text-white/45">
                            {entry.caption}
                          </span>
                        </span>
                      </button>
                      );
                    })}
                  </div>
                </div>

              </>
            )}

            {sidebarManagementItems.length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                {!collapsed && (
                  <div className="mb-2 px-2.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500 dark:text-white/45">
                      Leadership
                    </p>
                  </div>
                )}
                <div className="space-y-1.5">
                  {sidebarManagementItems.map((item) =>
                    renderNavItem(item, collapsed),
                  )}
                </div>
              </div>
            )}
            {sidebarAdminItems.length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                {!collapsed && (
                  <div className="mb-2 px-2.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500 dark:text-white/45">
                      Admin
                    </p>
                  </div>
                )}
                <div className="space-y-1.5">
                  {sidebarAdminItems.map((item) => renderNavItem(item, collapsed))}
                </div>
              </div>
            )}
          </motion.div>
          {!collapsed && (
            <div className="desktop-sidebar-utilities flex shrink-0 flex-col items-stretch border-t border-[#d3d4dd] bg-transparent px-[11px] py-2 dark:border-white/[0.09]">
              <div className="mb-1 border-b border-slate-300/80 pb-1 dark:border-white/[0.08]">
                {isDesktopApp() && <button type="button" onClick={() => handleNav('/settings/app')} aria-current={isDesktopListItemActive('/settings/app') ? 'page' : undefined} className="desktop-sidebar-utility-link flex h-9 w-full items-center gap-2 rounded-[5px] px-2 text-xs font-semibold text-slate-600 transition-colors dark:text-slate-300">
                  <RefreshCw className="h-[18px] w-[18px]" /> App updates
                </button>}
                <button type="button" onClick={() => handleNav('/settings/privacy')} aria-current={isDesktopListItemActive('/settings/privacy') ? 'page' : undefined} className="desktop-sidebar-utility-link flex h-9 w-full items-center gap-2 rounded-[5px] px-2 text-xs font-semibold text-slate-600 transition-colors dark:text-slate-300">
                  <PrivacyNavIcon active={isDesktopListItemActive('/settings/privacy')} className="h-[18px] w-[18px]" />
                  Privacy &amp; Account
                </button>
                <button type="button" onClick={() => handleNav('/settings/sounds')} aria-current={isDesktopListItemActive('/settings/sounds') ? 'page' : undefined} className="desktop-sidebar-utility-link flex h-9 w-full items-center gap-2 rounded-[5px] px-2 text-xs font-semibold text-slate-600 transition-colors dark:text-slate-300">
                  <SoundNavIcon active={isDesktopListItemActive('/settings/sounds')} className="h-[18px] w-[18px]" />
                  Sound &amp; Feedback
                </button>
                {canPreviewMemberView && (
                  <button type="button" onClick={handleToggleMemberView} aria-pressed={isViewingAsMember || isViewingAsSongLeader} className="desktop-sidebar-utility-link flex h-9 w-full items-center gap-2 rounded-[5px] px-2 text-xs font-semibold text-slate-600 transition-colors dark:text-slate-300">
                    <MemberViewNavIcon active={isViewingAsMember || isViewingAsSongLeader} className="h-[18px] w-[18px]" />
                    {isViewingAsSongLeader ? 'Exit Song Leader View' : isViewingAsMember ? 'Exit Member View' : 'View as Member'}
                  </button>
                )}
              </div>
              <button type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} className="desktop-sidebar-utility-link flex h-9 items-center gap-2 rounded-[5px] px-2 text-xs font-semibold text-slate-600 transition-colors dark:text-slate-300">
                {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
                {theme === 'dark' ? 'Light mode' : 'Dark mode'}
              </button>
              <button type="button" onClick={() => onCollapsedChange(true)} aria-label="Collapse sidebar" className="desktop-sidebar-utility-link flex h-9 items-center gap-2 rounded-[5px] px-2 text-xs font-semibold text-slate-600 transition-colors dark:text-slate-300">
                <PanelLeftClose className="h-[18px] w-[18px]" />
                Collapse
              </button>
            </div>
          )}
          {collapsed && (
            <div className="desktop-sidebar-utilities mt-auto flex flex-col items-center gap-2 border-t border-[#d3d4dd] bg-transparent px-2 py-3 dark:border-white/[0.09]">
              {isDesktopApp() && <Tooltip label="App updates" active={isDesktopListItemActive('/settings/app')} onActivate={() => handleNav('/settings/app')}>
                <button type="button" onClick={() => handleNav('/settings/app')} aria-label="App updates" aria-current={isDesktopListItemActive('/settings/app') ? 'page' : undefined} className="desktop-sidebar-utility-link flex h-10 w-10 items-center justify-center rounded-[5px] text-slate-600 transition-colors dark:text-slate-300"><RefreshCw className="h-[19px] w-[19px]" /></button>
              </Tooltip>}
              <Tooltip label="Privacy & Account" active={isDesktopListItemActive('/settings/privacy')} onActivate={() => handleNav('/settings/privacy')}>
                <button type="button" onClick={() => handleNav('/settings/privacy')} aria-label="Privacy & Account" aria-current={isDesktopListItemActive('/settings/privacy') ? 'page' : undefined} className="desktop-sidebar-utility-link flex h-10 w-10 items-center justify-center rounded-[5px] text-slate-600 transition-colors dark:text-slate-300">
                  <PrivacyNavIcon active={isDesktopListItemActive('/settings/privacy')} className="h-[19px] w-[19px]" />
                </button>
              </Tooltip>
              <Tooltip label="Sound & Feedback" active={isDesktopListItemActive('/settings/sounds')} onActivate={() => handleNav('/settings/sounds')}>
                <button type="button" onClick={() => handleNav('/settings/sounds')} aria-label="Sound & Feedback" aria-current={isDesktopListItemActive('/settings/sounds') ? 'page' : undefined} className="desktop-sidebar-utility-link flex h-10 w-10 items-center justify-center rounded-[5px] text-slate-600 transition-colors dark:text-slate-300">
                  <SoundNavIcon active={isDesktopListItemActive('/settings/sounds')} className="h-[19px] w-[19px]" />
                </button>
              </Tooltip>
              {canPreviewMemberView && (
                <Tooltip label={isViewingAsSongLeader ? 'Exit Song Leader View' : isViewingAsMember ? 'Exit Member View' : 'View as Member'} active={isViewingAsMember || isViewingAsSongLeader} onActivate={handleToggleMemberView}>
                  <button type="button" onClick={handleToggleMemberView} aria-label={isViewingAsSongLeader ? 'Exit Song Leader View' : isViewingAsMember ? 'Exit Member View' : 'View as Member'} aria-pressed={isViewingAsMember || isViewingAsSongLeader} className="desktop-sidebar-utility-link flex h-10 w-10 items-center justify-center rounded-[5px] text-slate-600 transition-colors dark:text-slate-300">
                    <MemberViewNavIcon active={isViewingAsMember || isViewingAsSongLeader} className="h-[19px] w-[19px]" />
                  </button>
                </Tooltip>
              )}
              <button type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} className="desktop-sidebar-utility-link flex h-10 w-10 items-center justify-center rounded-[5px] text-slate-600 transition-colors dark:text-slate-300">
                {theme === 'dark' ? <Sun className="h-[19px] w-[19px]" /> : <Moon className="h-[19px] w-[19px]" />}
              </button>
              <button type="button" onClick={() => onCollapsedChange(false)} aria-label="Expand sidebar" title="Expand sidebar" className="desktop-sidebar-utility-link flex h-10 w-10 items-center justify-center rounded-[5px] text-slate-600 transition-colors dark:text-slate-300">
                <PanelLeftOpen className="h-[19px] w-[19px]" />
              </button>
            </div>
          )}
        </div>
      </motion.aside>

      <Modal
        instantOpen={false}
        open={mobileSearchOpen}
        onBack={menuSettingsOpen && !term ? returnToMenu : undefined}
        onClose={() => setMobileSearchOpen(false)}
        title="Search and more"
        hideHeader
        size="md"
        mobileView="sheet"
        bodyClassName="!p-0 flex flex-col min-h-0"
        frameless
        dialogClassName="search-sheet"
      >
        <motion.form className="search-controls" role="search"
          initial={prefersReducedMotion ? false : {
            '--search-progress': 0,
            '--from-lens': searchOrigin ? 1 : 0,
          }}
          animate={{ '--search-progress': mobileSearchOpen ? 1 : 0, '--from-lens': 0 }}
          style={searchOrigin ? {
            '--origin-width': searchOrigin.width + 'px',
            '--origin-height': searchOrigin.height + 'px',
            '--origin-right': searchOrigin.right + 'px',
            '--icon-shift': searchOrigin.iconShift + 'px',
          } as React.CSSProperties : undefined}
          transition={searchTransition}
          onSubmit={(event) => {
            event.preventDefault();
            if (term && searchItems[0]) handleGlobalResultSelect(searchItems[0]);
          }}>
          <div className="search-field glass-surface">
            <GlassRefraction settleMs={120} />
            <span aria-hidden="true" className="search-mark"><Search /></span>
            <input
              ref={globalSearchMobileInputRef}
              type="search"
              enterKeyHint="search"
              data-modal-initial-focus
              autoComplete="off"
              placeholder="Search ServeSync"
              aria-label="Search ServeSync"
              value={globalSearchQuery}
              onKeyDown={handleSearchKey}
              onChange={e => {
                setGlobalSearchQuery(e.target.value);
                if (searchScrollRef.current) searchScrollRef.current.scrollTop = 0;
              }}
            />
            {!!globalSearchQuery && (
              <button type="button" aria-label="Clear search" onClick={() => {
                setGlobalSearchQuery("");
                globalSearchMobileInputRef.current?.focus();
              }}><X /></button>
            )}
          </div>
          <button type="button" className="search-close" aria-label="Close search"
            onClick={() => setMobileSearchOpen(false)}>
            <span className="close-glass glass-surface" aria-hidden="true"><GlassRefraction settleMs={350} /></span>
            <MenuMark />
          </button>
        </motion.form>
        <div className="search-panel glass-surface" data-open={mobileSearchOpen}>
          <GlassRefraction cornerRadius={30} settleMs={350} />
          {menuSettingsOpen && !term ? (
            <motion.div
              className="flex min-h-0 flex-col"
              initial={prefersReducedMotion ? false : { opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
              {renderMobileSettingsPanel(true)}
            </motion.div>
          ) : (
          <div data-mobile-menu-scroll ref={searchScrollRef} className="tool-scroll">
            {term ? searchList : (
              <>
                <div className="tools-head">
                  <button className="flex-1 min-w-0" onClick={()=>handleNav('/profile')}><Avatar src={profile?.avatar_url} firstName={profile?.first_name || "?"} lastName={profile?.last_name} size="md"/>
                    <span>{fullName||displayName}<small>{organization?.name}</small></span></button>
                  <button ref={settingsButtonRef} type="button" className="round-action" onClick={openMenuSettings} aria-label="Settings"><Settings/></button>
                  <button
                    type="button"
                    className="round-action tool-exit"
                    aria-label="Sign out"
                    title="Sign out"
                    onClick={async () => {
                      setMobileSearchOpen(false);
                      try {
                        await signOut();
                      } catch {
                        toast("error", "Could not sign out.");
                      }
                    }}
                  >
                    <LogOut />
                  </button>
                </div>
                {menuGroups.map(group => group.items.length > 0 && (
                  <section key={group.title} className={group.grid ? "tool-grid" : undefined}>
                    <h3>{group.title}</h3>
                    {group.items.map(item => (
                      <button key={item.path ?? item.label} onClick={() => openSearchAction(item)}>
                        <item.icon />
                        <span>{item.label}</span>
                        {!!item.badge && <b>{item.badge}</b>}
                        {!group.grid && <ChevronRight />}
                      </button>
                    ))}
                  </section>
                ))}
              </>
            )}
          </div>
          )}
        </div>
      </Modal>

      {!hideMobile && !hideMobileAll && !hideBottomMobileNav && !mobileOpen && (
        <GlassTabBar
          searchIcon={<MenuMark />}
          searching={mobileSearchOpen}
          onSearch={openGlobalSearch}
          docked={useDockedMobileNav}
          selected={matchedIndex}
          tabs={bottomNavItems.map(item => ({
            path: item.path,
            label: item.shortLabel || item.label,
            icon: item.icon,
            badge: getBadgeCount(item),
          }))}
          onSelect={index => {
            const item = bottomNavItems[index];
            if (index === matchedIndex && location.pathname === item.path && !location.search) {
              window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
            } else {
              handleNav(item.path);
            }
          }}
        />
      )}
      <Modal
        open={showAddAccountModal}
        onClose={() => {
          if (!addAccountLoading) setShowAddAccountModal(false);
        }}
        title="Save Account"
        size="md"
        closeOnBackdrop={!addAccountLoading}
        bodyClassName="px-5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))]"
      >
        <div className="space-y-5">
          <div>
            <h3 className="text-[24px] font-black tracking-[-0.03em] text-gray-900 dark:text-white">
              Add another login to Settings.
            </h3>
            <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-gray-500 dark:text-gray-300">
              Enter the second account once. It will be saved on this device so
              you can switch from the avatar menu anytime.
            </p>
          </div>

          <form onSubmit={handleSaveAnotherAccount} className="space-y-4">
            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-3 dark:border-emerald-500/20 dark:bg-emerald-500/[0.08]">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                  <UserPlus className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[12px] font-black text-emerald-900 dark:text-emerald-200">
                    Your current account stays active.
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-emerald-800/75 dark:text-emerald-200/75">
                    This only stores the other account on this device. It does
                    not log you out of the one you are using now.
                  </p>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-2 block text-[11px] font-bold uppercase tracking-[0.14em] text-gray-500 dark:text-gray-400">
                Email address
              </label>
              <input
                type="email"
                value={addAccountEmail}
                onChange={(e) => setAddAccountEmail(e.target.value)}
                className="h-12 w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 text-[14px] text-gray-900 outline-none transition-all focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white"
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>

            <div>
              <label className="mb-2 block text-[11px] font-bold uppercase tracking-[0.14em] text-gray-500 dark:text-gray-400">
                Password
              </label>
              <div className="relative">
                <input
                  type={showAddPassword ? "text" : "password"}
                  value={addAccountPassword}
                  onChange={(e) => setAddAccountPassword(e.target.value)}
                  className="h-12 w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 pr-12 text-[14px] text-gray-900 outline-none transition-all focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white"
                  placeholder="Enter the account password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowAddPassword((value) => !value)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-xl p-1.5 text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-400 dark:hover:text-white"
                >
                  {showAddPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={
                addAccountLoading ||
                !addAccountEmail.trim() ||
                !addAccountPassword
              }
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 text-[13px] font-black text-white shadow-[0_12px_28px_-12px_rgba(16,185,129,0.55)] transition-all hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {addAccountLoading ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  Saving account...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Save account on this device
                </>
              )}
            </button>
          </form>
        </div>
      </Modal>

      <AnimatePresence>
        {switchingAccountMeta && (
          <motion.div
            key={switchingAccountMeta.id}
            className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-[#0c0f0d] px-6 text-center text-white"
            initial={{ opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 1.01 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="relative w-full max-w-sm">
              <motion.div
                aria-hidden="true"
                className="absolute left-1/2 top-6 -z-10 h-64 w-64 -translate-x-1/2 rounded-full bg-emerald-400/20 blur-3xl"
                animate={{
                  scale: [0.86, 1.16, 0.98],
                  opacity: [0.18, 0.5, 0.26],
                }}
                transition={{
                  duration: 3.1,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
              <div className="relative mx-auto flex h-32 w-32 items-center justify-center">
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border border-emerald-500/15"
                  animate={{
                    scale: [0.92, 1.08, 0.92],
                    opacity: [0.36, 0.7, 0.36],
                  }}
                  transition={{
                    duration: 3.4,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                />
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-4 rounded-full border border-dashed border-emerald-300/20"
                  animate={{ rotate: 360 }}
                  transition={{
                    duration: 16,
                    repeat: Infinity,
                    ease: "linear",
                  }}
                />
                <motion.div
                  aria-hidden="true"
                  className="absolute -left-2 top-[3.3rem] flex h-9 w-9 items-center justify-center rounded-2xl border border-emerald-400/15 bg-white/[0.08] text-emerald-200"
                  animate={{ y: [0, -8, 0], opacity: [0.72, 1, 0.72] }}
                  transition={{
                    duration: 2.7,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                >
                  <Layers3 className="h-4 w-4" />
                </motion.div>
                <motion.div
                  aria-hidden="true"
                  className="absolute -right-2 top-[3.3rem] flex h-9 w-9 items-center justify-center rounded-2xl border border-emerald-400/15 bg-white/[0.08] text-emerald-200"
                  animate={{ y: [0, 8, 0], opacity: [0.72, 1, 0.72] }}
                  transition={{
                    duration: 2.7,
                    repeat: Infinity,
                    ease: "easeInOut",
                    delay: 0.5,
                  }}
                >
                  <Sparkles className="h-4 w-4" />
                </motion.div>
                <motion.div
                  className="relative flex h-24 w-24 items-center justify-center rounded-[2rem] bg-gradient-to-br from-emerald-500 via-emerald-600 to-emerald-800 text-white shadow-2xl shadow-emerald-600/30"
                  animate={{
                    y: [0, -7, 0],
                    rotate: [0, -1.5, 1.5, 0],
                    borderRadius: ["2rem", "2.35rem", "2rem"],
                  }}
                  transition={{
                    duration: 3.1,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                >
                  <motion.span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[inherit] bg-[linear-gradient(135deg,rgba(255,255,255,0.24),transparent_42%,rgba(255,255,255,0.1))]"
                    animate={{ opacity: [0.28, 0.72, 0.36] }}
                    transition={{
                      duration: 2.6,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                  />
                  <RefreshCw className="relative h-9 w-9" />
                </motion.div>
              </div>

              <p className="mt-5 text-[10px] font-black uppercase tracking-[0.28em] text-emerald-300">
                Switching Account
              </p>
              <h2 className="mt-2 text-3xl font-black tracking-[-0.05em] text-white">
                Moving into {switchingAccountMeta.name}.
              </h2>
              <p className="mx-auto mt-3 max-w-[18rem] text-sm font-semibold leading-relaxed text-white/70">
                Loading profile, roles, and live data for
                <span className="block">{switchingAccountMeta.email}.</span>
              </p>

              <div className="relative mt-6 h-4 overflow-hidden rounded-full bg-white/10 p-1">
                <motion.div
                  className="relative h-full w-full origin-left overflow-hidden rounded-full bg-gradient-to-r from-emerald-400 via-lime-300 to-emerald-600 shadow-[0_0_18px_rgba(16,185,129,0.45)]"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 1.35, ease: "linear" }}
                >
                  <motion.span
                    aria-hidden="true"
                    className="absolute inset-y-0 w-20 rounded-full bg-white/45 blur-sm"
                    initial={{ x: "-120%" }}
                    animate={{ x: ["-120%", "620%"] }}
                    transition={{
                      duration: 2.1,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                  />
                </motion.div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
