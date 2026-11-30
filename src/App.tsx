import { useCallback, useEffect, useState } from 'react';
import { CreateStationPage } from './components/CreateStationPage';
import { CustomerView } from './components/CustomerView';
import { DisplayView } from './components/DisplayView';
import { HostDashboard } from './components/HostDashboard';
import { LandingPage } from './components/LandingPage';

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

  const route = parseRoute(pathname);

  switch (route.page) {
    case 'create':
      return <CreateStationPage onNavigate={navigate} />;
    case 'host':
      return <HostDashboard stationId={route.stationId} onNavigate={navigate} />;
    case 'customer':
      return <CustomerView stationId={route.stationId} onNavigate={navigate} />;
    case 'display':
      return <DisplayView stationId={route.stationId} onNavigate={navigate} />;
    case 'landing':
    default:
      return <LandingPage onNavigate={navigate} />;
  }
}
