import { glassExitDuration } from './hooks/useGlassOrigin';
import { DesktopNotificationBridge } from './components/DesktopNotificationBridge';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  type Location,
} from "react-router-dom";
import { RefreshCw, X } from "lucide-react";
import { ThemeProvider } from "./contexts/ThemeContext";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { NotificationOpenTracker } from './components/NotificationOpenTracker';
import { NativePushBridge } from './components/NativePushBridge';
import { MemberAppAccessTracker } from './components/MemberAppAccessTracker';
import { AndroidAppOfferProvider } from './components/AndroidAppOfferProvider';
import { NativeTapFeedback } from './components/NativeTapFeedback';
import { NativeAppUpdateWatcher } from './components/NativeAppUpdate';
import { DesktopAppUpdateWatcher } from './components/DesktopAppUpdate';
import { NativeNavigation } from './components/NativeNavigation';
import { AndroidDownload } from './pages/AndroidDownload';
import { ToastProvider } from "./contexts/ToastContext";
import { Layout } from "./components/Layout";
import { Modal } from "./components/Modal";
import { useEventDialogHeight } from './hooks/useEventDialogHeight';
import { isEventModalBackgroundPath } from './lib/eventModalNavigation';
import { PageLoader } from "./components/LoadingSpinner";
import { StartupScreen } from "./components/StartupScreen";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { SurveyGate } from "./components/SurveyGate";
import { InteractiveLabelCase } from "./components/InteractiveLabelCase";
import {
  isPasswordRecoveryUrl,
  recoveryRedirectPath,
} from "./lib/authRedirect";
import { AppUpdateModal } from "./components/AppUpdateModal";
import {
  APP_UPDATE_AVAILABLE_EVENT,
  applyPendingAppUpdate,
  checkForAppUpdate,
  getPendingAppUpdate,
  hasPendingAppUpdate,
} from "./lib/serviceWorkerUpdate";
import { getLastAppRoute, isRememberableAppRoute, rememberLastAppRoute } from "./lib/appStartup";
import {
  clearActiveServiceMode,
  getActiveServiceMode,
  serviceModeResumePath,
} from "./lib/serviceModeResume";

const Login = lazy(() =>
  import("./pages/Login").then(({ Login }) => ({ default: Login })),
);
const Register = lazy(() =>
  import("./pages/Register").then(({ Register }) => ({ default: Register })),
);
const InviteAccept = lazy(() =>
  import("./pages/InviteAccept").then(({ InviteAccept }) => ({
    default: InviteAccept,
  })),
);
const PlatformActivityLog = lazy(() =>
  import("./pages/PlatformActivityLog").then(({ PlatformActivityLog }) => ({
    default: PlatformActivityLog,
  })),
);
const Onboarding = lazy(() =>
  import("./pages/Onboarding").then(({ Onboarding }) => ({
    default: Onboarding,
  })),
);
const OnboardingPreview = lazy(() =>
  import("./pages/OnboardingPreview").then(({ OnboardingPreview }) => ({
    default: OnboardingPreview,
  })),
);
const Dashboard = lazy(() =>
  import("./pages/Dashboard").then(({ Dashboard }) => ({ default: Dashboard })),
);
const Events = lazy(() =>
  import("./pages/Events").then(({ Events }) => ({ default: Events })),
);
const EventDetail = lazy(() =>
  import("./pages/EventDetail").then(({ EventDetail }) => ({
    default: EventDetail,
  })),
);
const CreateChurch = lazy(() =>
  import("./pages/CreateChurch").then(({ CreateChurch }) => ({ default: CreateChurch })),
);
const AttendanceQrScanner = lazy(() =>
  import("./pages/AttendanceQrScanner").then(({ AttendanceQrScanner }) => ({
    default: AttendanceQrScanner,
  })),
);
const AttendanceQrPilot = lazy(() =>
  import("./pages/AttendanceQrPilot").then(({ AttendanceQrPilot }) => ({
    default: AttendanceQrPilot,
  })),
);
const Announcements = lazy(() =>
  import("./pages/Announcements").then(({ Announcements }) => ({
    default: Announcements,
  })),
);
const AnnouncementCreate = lazy(() =>
  import("./pages/AnnouncementCreate").then(({ AnnouncementCreate }) => ({
    default: AnnouncementCreate,
  })),
);
const AnnouncementDetail = lazy(() =>
  import("./pages/AnnouncementDetail").then(({ AnnouncementDetail }) => ({
    default: AnnouncementDetail,
  })),
);
const Library = lazy(() =>
  import("./pages/Library").then(({ Library }) => ({ default: Library })),
);
const Songs = lazy(() =>
  import("./pages/Songs").then(({ Songs }) => ({ default: Songs })),
);
const Videos = lazy(() =>
  import("./pages/Videos").then(({ Videos }) => ({ default: Videos })),
);
const Sets = lazy(() =>
  import("./pages/Sets").then(({ Sets }) => ({ default: Sets })),
);
const Profile = lazy(() =>
  import("./pages/Profile").then(({ Profile }) => ({ default: Profile })),
);
const SoundSettings = lazy(() =>
  import("./pages/SoundSettings").then(({ SoundSettings }) => ({ default: SoundSettings })),
);
const PushNotificationSettings = lazy(() =>
  import("./pages/PushNotificationSettings").then(({ PushNotificationSettings }) => ({ default: PushNotificationSettings })),
);
const RequestLeave = lazy(() =>
  import("./pages/RequestLeave").then(({ RequestLeave }) => ({
    default: RequestLeave,
  })),
);
const Notifications = lazy(() =>
  import("./pages/Notifications").then(({ Notifications }) => ({
    default: Notifications,
  })),
);
const Messages = lazy(() =>
  import("./pages/Messages").then(({ Messages }) => ({ default: Messages })),
);
const MyAssignments = lazy(() =>
  import("./pages/MyAssignments").then(({ MyAssignments }) => ({
    default: MyAssignments,
  })),
);
const UnavailableMembers = lazy(() =>
  import("./pages/UnavailableMembers").then(({ UnavailableMembers }) => ({
    default: UnavailableMembers,
  })),
);
const LeaderDashboard = lazy(() =>
  import("./pages/LeaderDashboard").then(({ LeaderDashboard }) => ({
    default: LeaderDashboard,
  })),
);
const LeadershipTeam = lazy(() =>
  import("./pages/LeadershipTeam").then(({ LeadershipTeam }) => ({
    default: LeadershipTeam,
  })),
);
const Requests = lazy(() =>
  import("./pages/Requests").then(({ Requests }) => ({ default: Requests })),
);
const SwapRequests = lazy(() =>
  import("./pages/SwapRequests").then(({ SwapRequests }) => ({
    default: SwapRequests,
  })),
);
const SetlistDeadlines = lazy(() =>
  import("./pages/leadership/SetlistDeadlines").then(
    ({ SetlistDeadlines }) => ({ default: SetlistDeadlines }),
  ),
);
const OrganizationSettings = lazy(() =>
  import("./pages/leadership/OrganizationSettings").then(
    ({ OrganizationSettings }) => ({ default: OrganizationSettings }),
  ),
);
const AdminSettings = lazy(() =>
  import("./pages/leadership/AdminSettings").then(
    ({ AdminSettings }) => ({ default: AdminSettings }),
  ),
);
const OrganizationBilling = lazy(() =>
  import("./pages/leadership/OrganizationBilling").then(
    ({ OrganizationBilling }) => ({ default: OrganizationBilling }),
  ),
);
const NotificationSettings = lazy(() =>
  import("./pages/leadership/NotificationSettings").then(
    ({ NotificationSettings }) => ({ default: NotificationSettings }),
  ),
);
const AppSettings = lazy(() =>
  import("./pages/AppSettings").then(({ AppSettings }) => ({ default: AppSettings })),
);
const PrivacyAccount = lazy(() =>
  import("./pages/PrivacyAccount").then(({ PrivacyAccount }) => ({ default: PrivacyAccount })),
);
const NotificationActivity = lazy(() => import('./pages/leadership/NotificationActivity').then(({ NotificationActivity }) => ({ default: NotificationActivity })));
const SurveyManagement = lazy(() =>
  import("./pages/leadership/SurveyManagement").then(
    ({ SurveyManagement }) => ({ default: SurveyManagement }),
  ),
);
const MinistryReflection = lazy(() =>
  import("./pages/MinistryReflection").then(({ MinistryReflection }) => ({
    default: MinistryReflection,
  })),
);
const ChangePassword = lazy(() =>
  import("./pages/ChangePassword").then(({ ChangePassword }) => ({
    default: ChangePassword,
  })),
);
const ResetPassword = lazy(() =>
  import("./pages/ResetPassword").then(({ ResetPassword }) => ({
    default: ResetPassword,
  })),
);
const AuthConfirm = lazy(() =>
  import("./pages/AuthConfirm").then(({ AuthConfirm }) => ({
    default: AuthConfirm,
  })),
);


function OnlineSessionEffects() {
  const { offlineMode, loading } = useAuth();
  if (offlineMode || loading) return null;
  return <><NotificationOpenTracker /><NativePushBridge /><DesktopNotificationBridge /><MemberAppAccessTracker /></>;
}


function RouteLoadingBoundary() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Outlet />
    </Suspense>
  );
}

function PasswordRecoveryRedirect() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (location.pathname === "/reset-password") return;
    if (!isPasswordRecoveryUrl(location.search, location.hash)) return;
    navigate(recoveryRedirectPath(location.search, location.hash), {
      replace: true,
    });
  }, [location.hash, location.pathname, location.search, navigate]);

  return null;
}

function ServiceModeResumeRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  const { loading, user, profile } = useAuth();
  const hasTriedServiceModeResume = useRef(false);
  const canUseServiceModePilot = !!user;

  useEffect(() => {
    if (loading || hasTriedServiceModeResume.current) return;
    hasTriedServiceModeResume.current = true;

    if (!canUseServiceModePilot) {
      clearActiveServiceMode();
      return;
    }

    const restoreServiceMode = () => {
      const activeMode = getActiveServiceMode(profile?.org_id, user?.id);
      if (!activeMode) return;

      const target = serviceModeResumePath(activeMode);
      const current = `${location.pathname}${location.search}`;
      if (current === target) return;
      if (location.pathname === `/events/${activeMode.eventId}`) {
        const params = new URLSearchParams(location.search);
        const mode = params.get("mode");
        if (mode === "service" || mode === "rehearsal" || mode === "restore")
          return;
      }

      navigate(target, { replace: true });
    };

    restoreServiceMode();
  }, [canUseServiceModePilot, loading, location.pathname, location.search, navigate, profile?.org_id, user?.id]);

  return null;
}

const LONG_BACKGROUND_THRESHOLD_MS = 30 * 60 * 1000;

function getBrowserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function StartupGate({ children }: { children: ReactNode }) {
  const { loading } = useAuth();
  const [minimumDisplayElapsed, setMinimumDisplayElapsed] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setMinimumDisplayElapsed(true), 450);
    return () => window.clearTimeout(timer);
  }, []);

  if (loading || !minimumDisplayElapsed) return <StartupScreen />;
  return children;
}

function RootRedirect() {
  const { user, hasOrganization } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!hasOrganization) return <Navigate to="/create-church" replace />;
  const storage = getBrowserStorage();
  const target = storage ? getLastAppRoute(storage, user.id) : "/dashboard";
  return <Navigate to={target} replace />;
}

function LoginRoute() {
  const { user, hasOrganization } = useAuth();
  const location = useLocation();
  if (!user) return <Login />;

  const redirect = new URLSearchParams(location.search).get("redirect");
  const isSetupRedirect = redirect === '/create-church' || Boolean(redirect?.startsWith('/invite/'));
  if (isSetupRedirect) return <Navigate to={redirect!} replace />;
  if (!hasOrganization) return <Navigate to="/create-church" replace />;
  const storage = getBrowserStorage();
  const fallback = storage ? getLastAppRoute(storage, user.id) : "/dashboard";
  return <Navigate to={redirect && isRememberableAppRoute(redirect) ? redirect : fallback} replace />;
}

function LastRouteTracker() {
  const { user, loading } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (loading || !user) return;
    const storage = getBrowserStorage();
    if (!storage) return;
    rememberLastAppRoute(storage, user.id, `${location.pathname}${location.search}`);
  }, [loading, location.pathname, location.search, user]);

  return null;
}

// Keep a currently open PWA responsive to a newly deployed build without
// polling aggressively enough to distract the person using it.
const BACKGROUND_UPDATE_CHECK_INITIAL_DELAY_MS = 3 * 1000;
const BACKGROUND_UPDATE_CHECK_INTERVAL_MS = 30 * 1000;
const MIN_BACKGROUND_UPDATE_CHECK_GAP_MS = 5 * 1000;

function BackgroundAppUpdateWatcher() {
  const { user } = useAuth();
  const updateFoundRef = useRef(false);
  const lastCheckAtRef = useRef(0);

  const checkInBackground = useCallback(() => {
    if (!user || updateFoundRef.current || document.visibilityState !== 'visible') return;

    const now = Date.now();
    if (now - lastCheckAtRef.current < MIN_BACKGROUND_UPDATE_CHECK_GAP_MS) return;
    lastCheckAtRef.current = now;

    void checkForAppUpdate().then(result => {
      // The waiting worker and AppUpdateModal handle the user-facing prompt.
      // Mark this session once an update is found so dismissing "Later" does
      // not keep reopening the prompt while the user is working.
      if (result.status === 'available') updateFoundRef.current = true;
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const initialCheck = window.setTimeout(checkInBackground, BACKGROUND_UPDATE_CHECK_INITIAL_DELAY_MS);
    const interval = window.setInterval(checkInBackground, BACKGROUND_UPDATE_CHECK_INTERVAL_MS);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') checkInBackground();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', checkInBackground);
    window.addEventListener('online', checkInBackground);
    return () => {
      window.clearTimeout(initialCheck);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', checkInBackground);
      window.removeEventListener('online', checkInBackground);
    };
  }, [checkInBackground, user]);

  return null;
}

function ResumeSyncIndicator() {
  const [syncing, setSyncing] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);
  const syncPromiseRef = useRef<Promise<void> | null>(null);

  const syncLatestVersion = useCallback(() => {
    if (syncPromiseRef.current) return syncPromiseRef.current;

    setSyncing(true);
    const startedAt = Date.now();
    syncPromiseRef.current = checkForAppUpdate()
      .then(() => {
        const remaining = Math.max(0, 700 - (Date.now() - startedAt));
        return new Promise<void>(resolve => window.setTimeout(resolve, remaining));
      })
      .finally(() => {
        setSyncing(false);
        syncPromiseRef.current = null;
      });
    return syncPromiseRef.current;
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        return;
      }

      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (hiddenAt && Date.now() - hiddenAt >= LONG_BACKGROUND_THRESHOLD_MS) {
        void syncLatestVersion();
      }
    };
    const handleOnline = () => void syncLatestVersion();

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
    };
  }, [syncLatestVersion]);

  if (!syncing) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[120] flex justify-center px-4" role="status" aria-live="polite">
      <div className="flex h-10 items-center gap-2 rounded-full border border-white/[0.10] bg-[#101412]/95 px-4 text-[12px] font-semibold text-white/80 shadow-2xl backdrop-blur-xl">
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400 motion-reduce:animate-none" />
        Syncing latest updates…
      </div>
    </div>
  );
}

function DesktopDetailModal({
  backgroundLocation,
  title,
  kind,
  children,
}: {
  backgroundLocation: Location;
  title: string;
  kind: 'event' | 'announcement';
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eventDialogContentRef = useEventDialogHeight(kind === 'event');

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const close = () => {
    if (!open) return;
    setOpen(false);
    closeTimer.current = setTimeout(() => {
      navigate(`${backgroundLocation.pathname}${backgroundLocation.search}${backgroundLocation.hash}`, { replace: true });
    }, glassExitDuration());
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      size="xl"
      instantOpen={false}
      hideHeader
      bodyClassName={kind === 'event' ? '!p-0 no-scrollbar bg-[#f6f8fb] dark:bg-[#050505]' : '!p-0 no-scrollbar'}
      dialogClassName={kind === 'event'
        ? 'sm:!max-w-[94vw] 2xl:!max-w-[1440px] sm:!max-h-[88vh] sm:dark:border sm:dark:border-white/[0.08]'
        : 'lg:!max-w-5xl sm:!max-h-[88vh]'}
    >
      <div className="relative" ref={eventDialogContentRef}>
        <button
          type="button"
          onClick={close}
          className="absolute right-3 top-3 z-[80] inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/10 bg-white/85 text-gray-600 shadow-sm backdrop-blur-md transition-colors hover:bg-white hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-white/10 dark:bg-black/55 dark:text-white/65 dark:hover:bg-black/75 dark:hover:text-white"
          aria-label={`Close ${title.toLowerCase()}`}
          title="Close"
        >
          <X className="h-4 w-4" />
        </button>
        <Suspense fallback={<PageLoader />}>{children}</Suspense>
      </div>
    </Modal>
  );
}

function ModalAwareRoutes({ children }: { children: ReactNode }) {
  const location = useLocation();
  const state = location.state as { backgroundLocation?: Location } | null;
  const candidate = state?.backgroundLocation;
  const backgroundLocation = candidate
    && window.matchMedia('(min-width: 1024px)').matches
    && ((location.pathname.startsWith('/events/') && isEventModalBackgroundPath(candidate.pathname))
      || (location.pathname.startsWith('/announcements/') && ['/announcements', '/dashboard'].includes(candidate.pathname)))
    ? candidate
    : null;

  return (
    <>
      <Routes location={backgroundLocation ?? location}>{children}</Routes>
      {backgroundLocation && (
        <Routes location={location}>
          <Route element={<ProtectedRoute />}>
            <Route
              path="/events/:id"
              element={<DesktopDetailModal backgroundLocation={backgroundLocation} title="Event Details" kind="event"><EventDetail inDialog /></DesktopDetailModal>}
            />
            <Route
              path="/announcements/:id"
              element={<DesktopDetailModal backgroundLocation={backgroundLocation} title="Announcement" kind="announcement"><AnnouncementDetail inDialog /></DesktopDetailModal>}
            />
          </Route>
        </Routes>
      )}
    </>
  );
}

export default function App() {
  const [showAppUpdate, setShowAppUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  useEffect(() => {
    const handleUpdateAvailable = () => {
      setShowAppUpdate(true);
    };

    window.addEventListener(APP_UPDATE_AVAILABLE_EVENT, handleUpdateAvailable);

    const pendingUpdate = getPendingAppUpdate();
    if (hasPendingAppUpdate() && pendingUpdate) {
      setShowAppUpdate(true);
    }

    return () =>
      window.removeEventListener(
        APP_UPDATE_AVAILABLE_EVENT,
        handleUpdateAvailable,
      );
  }, []);

  return (
    <BrowserRouter>
      <InteractiveLabelCase />
      <NativeTapFeedback />
      <NativeAppUpdateWatcher />
      <DesktopAppUpdateWatcher />
      <NativeNavigation />
      <PasswordRecoveryRedirect />
      <ThemeProvider>
        <AuthProvider>
          <OnlineSessionEffects />
          <StartupGate>
            <ServiceModeResumeRedirect />
            <LastRouteTracker />
            <ResumeSyncIndicator />
            <ToastProvider>
              <AndroidAppOfferProvider>
              <BackgroundAppUpdateWatcher />
              <AppUpdateModal
                open={showAppUpdate}
                onUpdate={() => {
                  setApplyingUpdate(true);
                  void applyPendingAppUpdate().then(applied => {
                    if (!applied) setApplyingUpdate(false);
                  });
                }}
                applying={applyingUpdate}
              />
              <ModalAwareRoutes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/download/android" element={<AndroidDownload />} />
              <Route
                path="/platform"
                element={<Navigate to="/activity-log" replace />}
              />
              <Route
                path="/platform/activity"
                element={<Navigate to="/activity-log" replace />}
              />
              <Route element={<Layout />}>
                <Route element={<RouteLoadingBoundary />}>
                  <Route path="/landing" element={<Navigate to="/login" replace />} />
                  <Route path="/login" element={<LoginRoute />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route path="/auth/confirm" element={<AuthConfirm />} />
                  <Route path="/register" element={<Register />} />
                  <Route path="/invite/:token" element={<InviteAccept />} />
                  <Route path="/preview/onboarding" element={<OnboardingPreview />} />
                  <Route
                    path="/create-church"
                    element={<CreateChurch />}
                  />
                  <Route element={<ProtectedRoute />}>
                    <Route path="/onboarding" element={<Onboarding />} />
                    <Route
                      path="/reflection"
                      element={<MinistryReflection />}
                    />
                    <Route element={<SurveyGate />}>
                      <Route path="/dashboard" element={<Dashboard />} />
                      <Route
                        path="/activity-log"
                        element={<PlatformActivityLog />}
                      />
                      <Route path="/events" element={<Events />} />
                      <Route path="/events/:id" element={<EventDetail />} />
                      <Route path="/attendance/scan" element={<AttendanceQrScanner />} />
                      <Route
                        path="/announcements"
                        element={<Announcements />}
                      />
                      <Route
                        path="/announcements/new"
                        element={<AnnouncementCreate />}
                      />
                      <Route
                        path="/announcements/:id"
                        element={<AnnouncementDetail />}
                      />
                      <Route path="/library" element={<Library />} />
                      <Route path="/songs" element={<Songs />} />
                      <Route path="/videos" element={<Videos />} />
                      <Route path="/sets" element={<Sets />} />
                      <Route
                        path="/approve-setlist"
                        element={<Navigate to="/leadership/setlists" replace />}
                      />
                      <Route
                        path="/my-assignments"
                        element={<MyAssignments />}
                      />
                      <Route
                        path="/unavailable-members"
                        element={<UnavailableMembers />}
                      />
                      <Route path="/profile" element={<Profile />} />
                      <Route path="/settings/sounds" element={<SoundSettings />} />
                      <Route path="/settings/app" element={<AppSettings />} />
                      <Route path="/settings" element={<AppSettings />} />
                      <Route path="/settings/privacy" element={<PrivacyAccount />} />
                      <Route path="/settings/notifications" element={<PushNotificationSettings />} />
                      <Route
                        path="/change-password"
                        element={<ChangePassword />}
                      />
                      <Route path="/request-leave" element={<RequestLeave />} />
                      <Route
                        path="/notifications"
                        element={<Notifications />}
                      />
                      <Route
                        path="/messages/:conversationId?"
                        element={<Messages />}
                      />
                      <Route path="/more" element={<Navigate to="/dashboard" replace />} />
                      <Route
                        path="/leadership"
                        element={<Navigate to="/leadership/overview" replace />}
                      />
                      <Route
                        path="/leadership/overview"
                        element={<LeaderDashboard />}
                      />
                      <Route
                        path="/leadership/setlists"
                        element={<SetlistDeadlines />}
                      />
                      <Route path="/leadership/leave" element={<Requests />} />
                      <Route
                        path="/leadership/swaps"
                        element={<SwapRequests />}
                      />
                      <Route
                        path="/leadership/discipline"
                        element={<Navigate to="/leadership/accountability?tab=conduct" replace />}
                      />
                      <Route path="/leadership/team" element={<LeadershipTeam />} />
                      <Route path="/leadership/accountability" element={<LeadershipTeam />} />
                      <Route path="/leadership/attendance-qr" element={<AttendanceQrPilot />} />
                      <Route
                        path="/leadership/attendance-qr-pilot"
                        element={<Navigate to="/leadership/attendance-qr" replace />}
                      />
                      <Route
                        path="/leadership/church"
                        element={<Navigate to="/admin/church" replace />}
                      />
                      <Route
                        path="/leadership/billing"
                        element={<OrganizationBilling />}
                      />
                      <Route
                        path="/leadership/notifications"
                        element={<Navigate to="/admin/notifications" replace />}
                      />
                      <Route path="/admin" element={<Navigate to="/admin/settings" replace />} />
                      <Route path="/admin/settings" element={<AdminSettings />} />
                      <Route path="/admin/church" element={<OrganizationSettings />} />
                      <Route path="/admin/notifications" element={<NotificationSettings />} />
                      <Route path="/admin/notification-activity" element={<NotificationActivity />} />
                      <Route path="/admin/attendance-qr" element={<AttendanceQrPilot />} />
                      <Route path="/admin/reflections" element={<SurveyManagement />} />
                      <Route path="/admin/billing" element={<OrganizationBilling />} />
                      <Route
                        path="/leadership/surveys"
                        element={<Navigate to="/admin/reflections" replace />}
                      />

                      <Route
                        path="/leader"
                        element={<Navigate to="/leadership/overview" replace />}
                      />
                      <Route
                        path="/manage"
                        element={<Navigate to="/leadership/team" replace />}
                      />
                      <Route
                        path="/requests"
                        element={<Navigate to="/leadership/leave" replace />}
                      />
                      <Route path="/discipline" element={<Navigate to="/leadership/accountability?tab=conduct" replace />} />
                    </Route>
                  </Route>
                  <Route path="*" element={<RootRedirect />} />
                </Route>
              </Route>
              </ModalAwareRoutes>
              </AndroidAppOfferProvider>
            </ToastProvider>
          </StartupGate>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
