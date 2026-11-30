import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { CreateStationPage } from './components/CreateStationPage';
import { CustomerView } from './components/CustomerView';
import { DisplayView } from './components/DisplayView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HostDashboard } from './components/HostDashboard';
import { LandingPage } from './components/LandingPage';
import { OfflineIndicator } from './components/PWAInstallButton';
import { syncUserHostProfile } from './lib/api';
import { auth } from './lib/firebase';

function parseRoute(pathname: string) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return { page: 'landing' as const };
  if (clean === '/create') return { page: 'create' as const };

  const hostMatch = clean.match(/^\/host\/([^/]+)$/);
  if (hostMatch) return { page: 'host' as const, stationId: decodeURIComponent(hostMatch[1]) };

  const joinMatch = clean.match(/^\/q\/([^/]+)$/);
  if (joinMatch) return { page: 'customer' as const, stationId: decodeURIComponent(joinMatch[1]) };

  const displayMatch = clean.match(/^\/display\/([^/]+)$/);
  if (displayMatch) {
    return { page: 'display' as const, stationId: decodeURIComponent(displayMatch[1]) };
  }

  return { page: 'landing' as const };
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  const navigate = useCallback((nextPath: string) => {
    const url = new URL(nextPath, window.location.origin);
    window.history.pushState({}, '', url.pathname + url.search);
    setPathname(url.pathname);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Optional Google Auth sync for hosts who sign in (never blocks zero-login usage)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified) {
        void syncUserHostProfile().catch(() => {});
      }
    });
    return () => unsub();
  }, []);

  const route = parseRoute(pathname);

  return (
    <ErrorBoundary>
      <OfflineIndicator />
      {route.page === 'create' && <CreateStationPage onNavigate={navigate} />}
      {route.page === 'host' && (
        <HostDashboard stationId={route.stationId} onNavigate={navigate} />
      )}
      {route.page === 'customer' && (
        <CustomerView stationId={route.stationId} onNavigate={navigate} />
      )}
      {route.page === 'display' && (
        <DisplayView stationId={route.stationId} onNavigate={navigate} />
      )}
      {route.page === 'landing' && <LandingPage onNavigate={navigate} />}
    </ErrorBoundary>
  );
}
