import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OnboardingProvider, useOnboarding } from './context/OnboardingContext';
import NavSidebar from './components/NavSidebar';
import FastCaptureFAB from './components/FastCaptureFAB';
import ClnchLogo from './components/ClnchLogo';
import AMAPage from './pages/AMAPage';
import FoundPage from './pages/FoundPage';
import ChatPage from './pages/ChatPage';
import ChatsPage from './pages/ChatsPage';
import DiscoverPage from './pages/DiscoverPage';
import TrackingPage from './pages/TrackingPage';
import SettingsPage from './pages/SettingsPage';
import ProfilePage from './pages/ProfilePage';
import DocsPage from './pages/DocsPage';
import WorkflowsPage from './pages/WorkflowsPage';
import ExtensionsPage from './pages/ExtensionsPage';
import WrapPage from './pages/WrapPage';
import CapturesPage from './pages/CapturesPage';
import AdminUsagePage from './pages/AdminUsagePage';
import AuthPage from './pages/AuthPage';
import OnboardingWizard from './pages/OnboardingWizard';
import PublicProfilePage from './pages/PublicProfilePage';
import SpotlightTour from './components/SpotlightTour';
import AnalyticsConsentBanner from './components/AnalyticsConsentBanner';
import { analytics } from './services/analytics';
import { SidebarProvider, useSidebar } from './context/SidebarContext';
import { OpportunitiesProvider } from './context/OpportunitiesContext';
import { FastCaptureProvider } from './context/FastCaptureContext';
import { MonitoringProvider } from './context/MonitoringContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { ThemeProvider } from './context/ThemeContext';
import { MemoryProvider } from './context/MemoryContext';

function Layout() {
  const location = useLocation();
  const { layoutMarginLeft } = useSidebar();
  const isDirectChatPage = location.pathname.startsWith('/chat/');
  const isChatRoute = isDirectChatPage || location.pathname.startsWith('/chats');

  return (
    <div className="flex h-[100dvh] bg-cream overflow-hidden">
      <NavSidebar />
      <div
        className="flex-1 min-w-0 flex flex-col overflow-hidden transition-[margin] duration-200"
        style={{ marginLeft: layoutMarginLeft }}
      >
        {isDirectChatPage ? (
          <Routes>
            <Route path="/chat/:id" element={<ChatPage />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="/" element={<AMAPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/tracking" element={<TrackingPage />} />
            <Route path="/found" element={<FoundPage />} />
            <Route path="/opportunities" element={<FoundPage />} />
            <Route path="/chats" element={<ChatsPage />} />
            <Route path="/captures" element={<CapturesPage />} />
            <Route path="/memory" element={<Navigate to="/settings?tab=memory" replace />} />
            <Route path="/memory-map" element={<Navigate to="/settings?tab=memory-map" replace />} />
            <Route path="/wiki" element={<Navigate to="/settings?tab=wiki" replace />} />
            <Route path="/reminders" element={<Navigate to="/settings?tab=reminders" replace />} />
            <Route path="/about-you" element={<Navigate to="/settings?tab=about-you" replace />} />
            <Route path="/imports" element={<Navigate to="/settings?tab=imports" replace />} />
            <Route path="/workflows" element={<WorkflowsPage />} />
            <Route path="/wrap" element={<WrapPage />} />
            <Route path="/recap" element={<WrapPage />} />
            <Route path="/extensions" element={<ExtensionsPage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/admin/usage" element={<AdminUsagePage />} />
          </Routes>
        )}
      </div>
      {!isChatRoute && <FastCaptureFAB />}
    </div>
  );
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Home | Clnch.tech',
  '/discover': 'Discover | Clnch.tech',
  '/tracking': 'Tracking | Clnch.tech',
  '/found': 'All | Clnch.tech',
  '/opportunities': 'All | Clnch.tech',
  '/chats': 'Chats | Clnch.tech',
  '/captures': 'Captures | Clnch.tech',
  '/workflows': 'Workflows | Clnch.tech',
  '/wrap': 'Weekly Recap | Clnch.tech',
  '/recap': 'Weekly Recap | Clnch.tech',
  '/extensions': 'Extensions | Clnch.tech',
  '/docs': 'Help & Docs | Clnch.tech',
  '/profile': 'Profile | Clnch.tech',
  '/settings': 'Settings | Clnch.tech',
  '/admin/usage': 'Usage Intelligence | Clnch.tech',
  '/onboarding': 'Onboarding | Clnch.tech',
};

function resolveDocumentTitle(pathname: string, isAuthenticated: boolean): string {
  if (pathname.startsWith('/u/')) return 'Member Profile | Clnch.tech';
  if (!isAuthenticated) {
    if (pathname === '/login') return 'Login | Clnch.tech';
    if (pathname === '/register') return 'Sign Up | Clnch.tech';
    return 'WebApp | Clnch.tech';
  }
  if (pathname.startsWith('/chat/')) return 'Chat | Clnch.tech';
  return ROUTE_TITLES[pathname] ?? 'Home | Clnch.tech';
}

function AppRoutes() {
  const { user, loading, signOut } = useAuth();
  const {
    completed,
    loading: onboardingLoading,
    hydrationStatus,
    hydratedUserId,
    hydrationError,
    retryHydration,
    hasPendingRecoveryCandidate,
    applyPendingRecoveryCandidate,
    dismissPendingRecoveryCandidate,
  } = useOnboarding();
  const location = useLocation();
  const [showLaunchSplash, setShowLaunchSplash] = useState(true);
  const [retryingHydration, setRetryingHydration] = useState(false);
  const [syncingRecovery, setSyncingRecovery] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowLaunchSplash(false);
    }, 850);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const title = resolveDocumentTitle(location.pathname, Boolean(user));
    document.title = title;

    const canonicalUrl = `https://app.clnch.tech${location.pathname === '/' ? '/' : location.pathname}`;
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.setAttribute('href', canonicalUrl);

    const ogUrlEl = document.querySelector('meta[property="og:url"]');
    if (ogUrlEl) ogUrlEl.setAttribute('content', canonicalUrl);

    analytics.trackPageView(location.pathname, title);
  }, [location.pathname, user]);

  const isHydratingForUser =
    Boolean(user) &&
    (onboardingLoading ||
      hydrationStatus === 'loading' ||
      hydratedUserId !== user?.id);

  if (loading || isHydratingForUser || showLaunchSplash) {
    return (
      <div className="min-h-[100dvh] bg-cream flex flex-col items-center justify-center gap-3 px-6">
        <ClnchLogo
          variant="middle"
          alt="CLNCH"
          className="w-24 h-24 object-contain animate-pulse"
        />
        <span className="text-charcoal font-bold text-sm tracking-[0.24em] uppercase">
          CLNCH
        </span>
      </div>
    );
  }

  if (user && hydrationStatus === 'load_error') {
    return (
      <div className="min-h-[100dvh] bg-cream flex flex-col items-center justify-center px-6 py-10">
        <div className="max-w-md w-full bg-card-white border border-card-border rounded-2xl p-6 shadow-xs space-y-4 text-center">
          <ClnchLogo
            variant="middle"
            alt="CLNCH"
            className="w-14 h-14 object-contain mx-auto"
          />
          <div className="space-y-1.5">
            <h1 className="font-editorial text-2xl text-charcoal">
              Could not load your profile
            </h1>
            <p className="text-xs text-slate leading-relaxed">
              {hydrationError ||
                'CLNCH could not verify your account status from Supabase. To protect your saved workspace, we paused before loading routes.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={retryingHydration}
              onClick={async () => {
                setRetryingHydration(true);
                try {
                  await retryHydration();
                } finally {
                  setRetryingHydration(false);
                }
              }}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#014870] hover:bg-[#013654] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {retryingHydration ? 'Retrying...' : 'Retry loading profile'}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="py-2.5 px-4 rounded-xl border border-card-border bg-cream hover:bg-cream-fill text-charcoal text-xs font-semibold cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isCompletedUser = Boolean(user) && hydrationStatus === 'loaded_completed' && completed;

  return (
    <>
      {user && isCompletedUser && hasPendingRecoveryCandidate && (
        <div className="bg-[#faf6ea] border-b border-[#e5d9b6] px-4 py-2 text-xs text-[#4f3d16] flex flex-wrap items-center justify-between gap-2">
          <span>
            You have unsynchronized profile edits from an earlier session on this device.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncingRecovery}
              onClick={async () => {
                setSyncingRecovery(true);
                try {
                  await applyPendingRecoveryCandidate();
                } finally {
                  setSyncingRecovery(false);
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-[#014870] text-white font-semibold cursor-pointer disabled:opacity-60"
            >
              {syncingRecovery ? 'Syncing...' : 'Sync changes'}
            </button>
            <button
              type="button"
              onClick={dismissPendingRecoveryCandidate}
              className="px-2 py-1 rounded-lg border border-[#d6c89d] hover:bg-[#f2ebd5] font-medium cursor-pointer"
            >
              Keep server version
            </button>
          </div>
        </div>
      )}
      <Routes>
        <Route
          path="/"
          element={
            !user ? (
              <AuthPage />
            ) : !isCompletedUser ? (
              <Navigate to="/onboarding" replace />
            ) : (
              <Layout />
            )
          }
        />
        <Route
          path="/login"
          element={
            !user ? (
              <AuthPage initialMode="login" />
            ) : !isCompletedUser ? (
              <Navigate to="/onboarding" replace />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/register"
          element={
            !user ? (
              <AuthPage initialMode="signup" />
            ) : !isCompletedUser ? (
              <Navigate to="/onboarding" replace />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/auth"
          element={
            <Navigate
              to={user ? (isCompletedUser ? '/' : '/onboarding') : '/login'}
              replace
            />
          }
        />
        <Route
          path="/onboarding"
          element={
            !user ? (
              <Navigate to="/login" replace />
            ) : isCompletedUser ? (
              <Navigate to="/" replace />
            ) : (
              <OnboardingWizard />
            )
          }
        />
        <Route path="/u/:handle" element={<PublicProfilePage />} />
        <Route
          path="/*"
          element={
            !user ? (
              <Navigate to="/login" replace />
            ) : !isCompletedUser ? (
              <Navigate to="/onboarding" replace />
            ) : (
              <Layout />
            )
          }
        />
      </Routes>
      {user && isCompletedUser && <SpotlightTour />}
      <AnalyticsConsentBanner />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <OnboardingProvider>
            <MemoryProvider>
              <SidebarProvider>
                <OpportunitiesProvider>
                  <MonitoringProvider>
                    <FastCaptureProvider>
                      <WorkspaceProvider>
                        <AppRoutes />
                      </WorkspaceProvider>
                    </FastCaptureProvider>
                  </MonitoringProvider>
                </OpportunitiesProvider>
              </SidebarProvider>
            </MemoryProvider>
          </OnboardingProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
