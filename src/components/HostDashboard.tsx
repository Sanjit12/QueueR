import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  Copy,
  ExternalLink,
  Megaphone,
  Monitor,
  MoreHorizontal,
  Play,
  Plus,
  Power,
  Printer,
  QrCode,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api, loadHostAuth, saveHostAuth, type HostAuth } from '../lib/api';
import { playTurnChime } from '../lib/sound';
import { useStationSocket } from '../lib/useStationSocket';
import { formatDurationCompact } from '../shared/queueLogic';
import type { EndSessionSummary, PublicTicketView } from '../shared/types';
import { BottomSheet } from './BottomSheet';
import { BottomTabBar } from './BottomTabBar';
import { PrintablePoster } from './PrintablePoster';
import { VerificationBadgeCard } from './VerificationBadgeCard';

interface HostDashboardProps {
  stationId: string;
  onNavigate: (path: string) => void;
}

type MobileHostTab = 'queue' | 'qr' | 'controls';

const PRESET_BROADCASTS = [
  'Doctor / agent is on a 10-minute break.',
  'Please keep your ID or reference ready.',
  'Counter closing in 20 minutes.',
];

export function HostDashboard({ stationId, onNavigate }: HostDashboardProps) {
  const [auth, setAuth] = useState<HostAuth | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');
    const urlStaff = params.get('staff');
    if (urlToken || urlStaff) {
      const fromUrl: HostAuth = {
        stationId,
        adminToken: urlToken || undefined,
        staffToken: urlStaff || undefined,
      };
      saveHostAuth(fromUrl);
      // Clean sensitive token from visible address bar
      window.history.replaceState({}, '', `/host/${stationId}`);
      return fromUrl;
    }
    return loadHostAuth(stationId);
  });

  const [role, setRole] = useState<'admin' | 'staff' | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [stationMeta, setStationMeta] = useState<{ name: string; hasPin: boolean } | null>(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [mobileTab, setMobileTab] = useState<MobileHostTab>('queue');
  const [activeCounter, setActiveCounter] = useState<string>('Counter 1');
  const [walkInInfo, setWalkInInfo] = useState('');
  const [walkInPriority, setWalkInPriority] = useState(false);
  const [addingWalkIn, setAddingWalkIn] = useState(false);

  const [announcementInput, setAnnouncementInput] = useState('');
  const [newCounterName, setNewCounterName] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [walkInSheetOpen, setWalkInSheetOpen] = useState(false);
  const [broadcastSheetOpen, setBroadcastSheetOpen] = useState(false);
  const [menuSheetOpen, setMenuSheetOpen] = useState(false);
  const [showPoster, setShowPoster] = useState(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [summaryCard, setSummaryCard] = useState<EndSessionSummary | null>(null);
  const [qrCountdown, setQrCountdown] = useState<number>(60);

  // Verify initial host authorization
  useEffect(() => {
    let active = true;
    setAuthChecked(false);
    api
      .fetchStation(stationId, { hostAuth: auth })
      .then((res) => {
        if (!active) return;
        setStationMeta({ name: res.snapshot.name, hasPin: res.snapshot.hasPin });
        if (res.role === 'admin' || res.role === 'staff') {
          setRole(res.role);
          if (res.role === 'admin' && res.staffToken && auth && !auth.staffToken) {
            const updated = { ...auth, staffToken: res.staffToken };
            saveHostAuth(updated);
            setAuth(updated);
          }
          if (res.snapshot.counters.length > 0) {
            setActiveCounter((prev) =>
              res.snapshot.counters.includes(prev) ? prev : res.snapshot.counters[0]
            );
          }
          if (res.snapshot.status === 'closed' && res.snapshot.lastSummary) {
            setSummaryCard(res.snapshot.lastSummary);
          }
        } else {
          setRole(null);
        }
        setAuthChecked(true);
      })
      .catch((err) => {
        if (!active) return;
        setActionError(err instanceof Error ? err.message : 'Station not found.');
        setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [stationId, auth?.adminToken, auth?.staffToken]);

  const wsToken = auth?.adminToken || auth?.staffToken || null;
  const { snapshot, setSnapshot, connectionStatus } = useStationSocket({
    stationId,
    role: 'host',
    token: wsToken,
    enabled: Boolean(role && wsToken),
  });

  // Keep activeCounter valid whenever counters change
  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.counters.length > 0 && !snapshot.counters.includes(activeCounter)) {
      setActiveCounter(snapshot.counters[0]);
    }
    if (snapshot.status === 'closed' && snapshot.lastSummary) {
      setSummaryCard(snapshot.lastSummary);
    } else if (snapshot.status === 'active') {
      setSummaryCard(null);
    }
  }, [snapshot, activeCounter]);

  // Countdown for rotating QR
  useEffect(() => {
    if (!snapshot?.rotatingQrEnabled || !snapshot.qrTokenExpiresAt) return;
    const update = () => {
      const rem = Math.max(0, Math.ceil((snapshot.qrTokenExpiresAt! - Date.now()) / 1000));
      setQrCountdown(rem);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [snapshot?.rotatingQrEnabled, snapshot?.qrTokenExpiresAt]);

  const waitingTickets = useMemo(
    () => (snapshot ? snapshot.tickets.filter((t) => t.status === 'waiting') : []),
    [snapshot]
  );

  const servingTickets = useMemo(
    () => (snapshot ? snapshot.tickets.filter((t) => t.status === 'serving') : []),
    [snapshot]
  );

  const servingAtActiveCounter = useMemo(
    () => servingTickets.find((t) => t.counter === activeCounter) ?? null,
    [servingTickets, activeCounter]
  );

  const joinUrl = useMemo(() => {
    if (!snapshot) return '';
    const base = `${window.location.origin}/q/${snapshot.id}`;
    if (snapshot.rotatingQrEnabled && snapshot.currentQrToken) {
      return `${base}?qr=${encodeURIComponent(snapshot.currentQrToken)}`;
    }
    return base;
  }, [snapshot]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setActionError('Could not copy to clipboard in this browser.');
    }
  };

  const handleUnlockWithPin = async (e: FormEvent) => {
    e.preventDefault();
    if (!unlockPin.trim()) {
      setUnlockError('Enter your 4–6 digit station PIN.');
      return;
    }
    setUnlocking(true);
    setUnlockError(null);
    try {
      const res = await api.unlockStationWithPin(stationId, unlockPin.trim());
      const nextAuth: HostAuth = {
        stationId: res.stationId,
        adminToken: res.adminToken,
        staffToken: res.staffToken,
      };
      saveHostAuth(nextAuth);
      setAuth(nextAuth);
      setRole('admin');
      setSnapshot(res.snapshot);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Invalid PIN.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleCallNext = async () => {
    if (!auth) return;
    setBusyAction('call-next');
    setActionError(null);
    try {
      const res = await api.callNext(auth, activeCounter);
      setSnapshot(res.snapshot);
      if (res.calledTicketId) {
        playTurnChime(false);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to advance queue.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTicketAction = async (
    ticket: PublicTicketView,
    action: 'complete' | 'skip' | 'push_back' | 'call_specific'
  ) => {
    if (!auth) return;
    setBusyAction(`${action}-${ticket.id}`);
    setActionError(null);
    try {
      const res = await api.ticketAction(auth, ticket.id, action, activeCounter);
      setSnapshot(res.snapshot);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddWalkIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth) return;
    setAddingWalkIn(true);
    setActionError(null);
    try {
      const res = await api.addWalkIn(auth, walkInInfo.trim(), walkInPriority);
      setSnapshot(res.snapshot);
      setWalkInInfo('');
      setWalkInPriority(false);
      setWalkInSheetOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not add walk-in ticket.');
    } finally {
      setAddingWalkIn(false);
    }
  };

  const handleSendAnnouncement = async (text: string) => {
    if (!auth) return;
    setBusyAction('announcement');
    setActionError(null);
    try {
      const res = await api.setAnnouncement(auth, text);
      setSnapshot(res.snapshot);
      if (text) setAnnouncementInput('');
      setBroadcastSheetOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update broadcast.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTogglePause = async () => {
    if (!auth || !snapshot) return;
    setBusyAction('pause');
    try {
      const nextStatus = snapshot.status === 'paused' ? 'active' : 'paused';
      const res = await api.updateSettings(auth, { status: nextStatus });
      setSnapshot(res.snapshot);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update station status.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleRotatingQr = async () => {
    if (!auth || !snapshot) return;
    setBusyAction('rotating-qr');
    try {
      const res = await api.updateSettings(auth, {
        rotatingQrEnabled: !snapshot.rotatingQrEnabled,
      });
      setSnapshot(res.snapshot);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not toggle rotating QR.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddCounter = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth || !snapshot || !newCounterName.trim()) return;
    const nextCounters = [...snapshot.counters, newCounterName.trim()];
    try {
      const res = await api.updateSettings(auth, { counters: nextCounters });
      setSnapshot(res.snapshot);
      setNewCounterName('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not add counter.');
    }
  };

  const handleEndSession = async () => {
    if (!auth) return;
    setBusyAction('end-session');
    setActionError(null);
    try {
      const res = await api.endSession(auth);
      setSnapshot(res.snapshot);
      setSummaryCard(res.summary);
      setConfirmEndOpen(false);
      setMenuSheetOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not end session.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReopenSession = async () => {
    if (!auth) return;
    setBusyAction('reopen');
    setActionError(null);
    try {
      const res = await api.reopenSession(auth);
      setSnapshot(res.snapshot);
      setSummaryCard(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not reopen session.');
    } finally {
      setBusyAction(null);
    }
  };

  // Loading state
  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="text-sm font-medium text-slate-600">Loading host console…</div>
      </div>
    );
  }

  // PIN unlock / unauthorized screen
  if (!role) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-5 py-12 pb-28 md:pb-12">
        <div className="mx-auto my-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-xs">
          <div className="font-display text-lg font-bold text-blue-700">QueueR</div>
          <h1 className="mt-3 font-display text-2xl font-bold text-slate-900">
            Unlock Host Console
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {stationMeta
              ? `Enter the station PIN for ${stationMeta.name}, or open your saved Backup Admin Link.`
              : 'This station was not found or requires your station PIN.'}
          </p>

          {stationMeta?.hasPin ? (
            <form onSubmit={handleUnlockWithPin} className="mt-6 space-y-4">
              <div>
                <label htmlFor="unlock-pin" className="block text-sm font-semibold text-slate-900">
                  Station PIN
                </label>
                <input
                  id="unlock-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={unlockPin}
                  onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 4–6 digit PIN"
                  className="mt-1.5 min-h-[50px] w-full rounded-2xl border border-slate-300 bg-slate-50/70 px-4 font-mono text-lg tracking-widest focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>
              {unlockError && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {unlockError}
                </p>
              )}
              <button
                type="submit"
                disabled={unlocking}
                className="touch-press min-h-[50px] w-full rounded-2xl bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {unlocking ? 'Verifying…' : 'Unlock Station'}
              </button>
            </form>
          ) : (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
              {actionError ||
                'No PIN is set on this station. Open it using the Backup Admin Link copied when the queue was created.'}
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4 text-center">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="text-sm font-semibold text-slate-600 hover:text-slate-900"
            >
              Return to QueueR Home
            </button>
          </div>
        </div>
        <BottomTabBar activeTab="host" onNavigate={onNavigate} />
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="text-sm font-medium text-slate-600">Connecting to live queue…</div>
      </div>
    );
  }

  const nextWaiting = waitingTickets[0] ?? null;
  const backupAdminUrl = auth?.adminToken
    ? `${window.location.origin}/host/${snapshot.id}?token=${encodeURIComponent(auth.adminToken)}`
    : null;
  const staffShareUrl = auth?.staffToken
    ? `${window.location.origin}/host/${snapshot.id}?staff=${encodeURIComponent(auth.staffToken)}`
    : null;

  const isAcceptingScans = snapshot.status !== 'paused';

  return (
    <div className="min-h-screen bg-slate-50 pb-24 text-slate-900 md:pb-10">
      {/* Compact Sticky App Header (52px mobile, 60px desktop) */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-[52px] max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:h-[60px]">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              aria-label="QueueR Home"
              className="touch-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="hidden shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-slate-900 lg:inline"
            >
              QueueR
            </button>
            <span aria-hidden="true" className="hidden text-slate-300 lg:inline">
              /
            </span>
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-bold leading-tight text-slate-900 sm:text-base">
                {snapshot.name}
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 lg:hidden">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectionStatus === 'connected'
                      ? 'bg-emerald-600'
                      : connectionStatus === 'reconnecting'
                        ? 'bg-amber-500'
                        : 'bg-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {connectionStatus === 'connected'
                    ? 'Live'
                    : connectionStatus === 'reconnecting'
                      ? 'Reconnecting'
                      : 'Syncing'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Code {snapshot.joinCode}</span>
              </div>
            </div>
            <span aria-hidden="true" className="hidden text-slate-300 lg:inline">
              ·
            </span>
            <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 lg:inline-flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'connected'
                    ? 'bg-emerald-600'
                    : connectionStatus === 'reconnecting'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              {connectionStatus === 'connected'
                ? 'Live'
                : connectionStatus === 'reconnecting'
                  ? 'Reconnecting…'
                  : 'Syncing'}
            </span>
          </div>

          {/* Mobile Compact Header Actions */}
          <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
            <button
              type="button"
              onClick={() => onNavigate(`/display/${snapshot.id}`)}
              aria-label="Open TV Display"
              className="touch-press inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
            >
              <Monitor className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setMenuSheetOpen(true)}
              aria-label="Station options menu"
              className="touch-press inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Desktop Header Actions */}
          <div className="hidden shrink-0 items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={() => onNavigate(`/display/${snapshot.id}`)}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Monitor className="h-4 w-4" aria-hidden="true" />
              TV Display
            </button>
            <button
              type="button"
              onClick={() => setShowPoster(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print Poster
            </button>
            {role === 'admin' && snapshot.status !== 'closed' && (
              <button
                type="button"
                onClick={() => setConfirmEndOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-800 hover:bg-red-100"
              >
                <Power className="h-4 w-4" aria-hidden="true" />
                End Session
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="no-print mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
        {actionError && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            <span className="min-w-0 break-words">{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="shrink-0 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Session Closed / End-of-Day Summary Card */}
        {snapshot.status === 'closed' ? (
          <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
            <div className="text-xs font-semibold text-emerald-700">
              Session Closed · All Customer Data Permanently Wiped
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold text-slate-900">
              End-of-Day Summary — {summaryCard?.stationName ?? snapshot.name}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Every customer serial number and verification note was deleted from memory. Screenshot
              this summary if you want daily records.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-4 border-y border-slate-200 py-5 sm:grid-cols-4">
              <div>
                <div className="text-xs text-slate-500">Total Served</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {summaryCard?.totalServed ?? snapshot.stats.totalServed}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">No-Shows</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {summaryCard?.totalSkipped ?? snapshot.stats.totalSkipped}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Avg Serve Time</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {formatDurationCompact(summaryCard?.avgServeSeconds ?? snapshot.avgServeSeconds)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Peak Hour</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {summaryCard?.peakHourLabel ?? '—'}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
              {snapshot.reusable && role === 'admin' && (
                <button
                  type="button"
                  onClick={handleReopenSession}
                  disabled={busyAction === 'reopen'}
                  className="touch-press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {busyAction === 'reopen'
                    ? 'Opening Fresh Queue…'
                    : 'Open Fresh Session (#1) on Same Wall QR'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('/create')}
                className="touch-press min-h-[48px] rounded-2xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                Start a New Station
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Native Segmented Control (Queue / QR & Share / Controls) */}
            <div
              role="tablist"
              aria-label="Host Console Sections"
              className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/80 p-1 lg:hidden"
            >
              {(
                [
                  { id: 'queue', label: `Queue (${waitingTickets.length})`, icon: Users },
                  { id: 'qr', label: 'QR & Share', icon: QrCode },
                  { id: 'controls', label: 'Controls', icon: SlidersHorizontal },
                ] as const
              ).map((seg) => {
                const Icon = seg.icon;
                const selected = mobileTab === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setMobileTab(seg.id)}
                    className={`touch-press inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-all whitespace-nowrap ${
                      selected
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{seg.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6">
              {/* LEFT MAIN WORKSPACE: QUEUE & NOW SERVING (8 cols on desktop, 'queue' tab on mobile) */}
              <div
                className={`space-y-4 lg:col-span-8 lg:block lg:space-y-6 ${
                  mobileTab === 'queue' ? 'block' : 'hidden'
                }`}
              >
                {/* Compact Station Metrics Strip */}
                <div className="grid grid-cols-3 gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-4 sm:p-5">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 sm:text-xs">
                      Waiting
                    </div>
                    <div
                      data-testid="host-waiting-count"
                      className="mt-0.5 font-mono text-2xl font-bold text-slate-900 tabular-nums"
                    >
                      {waitingTickets.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 sm:text-xs">Served</div>
                    <div className="mt-0.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {snapshot.stats.totalServed}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 sm:text-xs">
                      Avg Time
                    </div>
                    <div className="mt-0.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {formatDurationCompact(snapshot.avgServeSeconds)}
                    </div>
                  </div>
                  <div className="hidden sm:block">
                    <div className="text-xs font-medium text-slate-500">Queue Status</div>
                    <div
                      className={`mt-1 text-base font-semibold ${
                        snapshot.status === 'paused' ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {snapshot.status === 'paused' ? 'Paused' : 'Accepting Scans'}
                    </div>
                  </div>
                </div>

                {/* Active Counter & Now Serving Command Card */}
                <section
                  aria-label="Now Serving Controls"
                  className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
                >
                  {/* Scrollable Counter Selector Tabs */}
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                    <div
                      className="flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5"
                      role="tablist"
                      aria-label="Active Service Counter"
                    >
                      {snapshot.counters.map((counter) => {
                        const servingHere = servingTickets.find((t) => t.counter === counter);
                        const isSelected = activeCounter === counter;
                        return (
                          <button
                            key={counter}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            onClick={() => setActiveCounter(counter)}
                            className={`touch-press min-h-[42px] shrink-0 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                              isSelected
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {counter}
                            {servingHere ? ` · #${servingHere.number}` : ''}
                          </button>
                        );
                      })}
                    </div>
                    <span className="hidden shrink-0 text-xs font-medium text-slate-500 sm:inline">
                      {role === 'admin' ? 'Host Admin' : 'Counter Staff'}
                    </span>
                  </div>

                  {/* Now Serving Stage */}
                  <div className="mt-5 flex flex-col justify-between gap-5 md:flex-row md:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-500">
                        Now Serving at {activeCounter}
                      </div>
                      {servingAtActiveCounter ? (
                        <div className="mt-2">
                          <div className="flex flex-wrap items-baseline gap-3">
                            <span
                              data-testid="host-now-serving-number"
                              className="font-mono text-6xl font-bold leading-none tracking-tight text-slate-900 tabular-nums sm:text-5xl"
                            >
                              #{servingAtActiveCounter.number}
                            </span>
                            <span className="text-xs font-semibold text-slate-500 sm:text-sm">
                              {servingAtActiveCounter.isWalkIn ? 'Walk-in' : 'Mobile QR'}
                              {servingAtActiveCounter.priority ? ' · Priority' : ''}
                            </span>
                          </div>
                          <p
                            data-testid="host-now-serving-info"
                            className="mt-2.5 text-base font-semibold text-slate-800"
                          >
                            {servingAtActiveCounter.info || 'No verification details entered yet'}
                          </p>

                          {servingAtActiveCounter.verification && (
                            <div className="mt-3">
                              <VerificationBadgeCard
                                badge={servingAtActiveCounter.verification}
                                counter={servingAtActiveCounter.counter}
                                compact
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="mt-3">
                          <div className="font-display text-2xl font-bold text-slate-400">
                            Counter idle
                          </div>
                          <p className="mt-1 text-sm text-slate-500">
                            {nextWaiting
                              ? `Ready to call #${nextWaiting.number} to ${activeCounter}.`
                              : 'Waiting for visitors to scan the QR code or add a walk-in.'}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Dominant Primary CTA + Tactile Secondary Controls */}
                    <div className="flex flex-col gap-2.5 sm:min-w-[240px]">
                      <button
                        type="button"
                        onClick={handleCallNext}
                        disabled={
                          busyAction === 'call-next' || (!nextWaiting && !servingAtActiveCounter)
                        }
                        className="touch-press inline-flex min-h-[54px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-blue-700 px-5 text-base font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                      >
                        <Volume2 className="h-5 w-5" aria-hidden="true" />
                        {nextWaiting
                          ? `Call Next (#${nextWaiting.number})`
                          : servingAtActiveCounter
                            ? 'Complete Current'
                            : 'Queue Empty'}
                      </button>

                      {servingAtActiveCounter && (
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => handleTicketAction(servingAtActiveCounter, 'complete')}
                            disabled={busyAction !== null}
                            className="touch-press inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Done
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTicketAction(servingAtActiveCounter, 'push_back')}
                            disabled={busyAction !== null}
                            title="Move back 2 spots in waiting line"
                            className="touch-press inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Back 2
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTicketAction(servingAtActiveCounter, 'skip')}
                            disabled={busyAction !== null}
                            className="touch-press inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                            No-Show
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                {/* Mobile 2-Up Quick Action Triggers (Walk-in Sheet + Broadcast Sheet) */}
                <div className="grid grid-cols-2 gap-3 lg:hidden">
                  <button
                    type="button"
                    onClick={() => setWalkInSheetOpen(true)}
                    className="touch-press flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 shadow-xs hover:bg-slate-50"
                  >
                    <UserPlus className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    <span>+ Walk-in</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBroadcastSheetOpen(true)}
                    className="touch-press relative flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 shadow-xs hover:bg-slate-50"
                  >
                    <Megaphone className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    <span>Broadcast</span>
                    {snapshot.announcement && (
                      <span
                        aria-label="Active broadcast"
                        className="h-2 w-2 rounded-full bg-amber-500"
                      />
                    )}
                  </button>
                </div>

                {/* Active Broadcast Indicator on Mobile */}
                {snapshot.announcement && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950 lg:hidden">
                    <span className="truncate">Notice: {snapshot.announcement.text}</span>
                    <button
                      type="button"
                      onClick={() => handleSendAnnouncement('')}
                      className="shrink-0 font-bold text-red-700 underline"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {/* Waiting Line Card */}
                <section
                  aria-label="Waiting Line"
                  className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs"
                >
                  <div className="border-b border-slate-100 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">
                          Waiting Line ({waitingTickets.length})
                        </h2>
                        <p className="text-xs text-slate-500">
                          Verification details sync live as visitors type on their phones.
                        </p>
                      </div>
                    </div>

                    {/* Desktop Inline Walk-in / Priority Form */}
                    <form
                      onSubmit={handleAddWalkIn}
                      className="mt-4 hidden items-center gap-2.5 lg:flex"
                    >
                      <label htmlFor="walkin-info" className="sr-only">
                        Walk-in customer name or verification note
                      </label>
                      <input
                        id="walkin-info"
                        type="text"
                        maxLength={140}
                        value={walkInInfo}
                        onChange={(e) => setWalkInInfo(e.target.value)}
                        placeholder="Add walk-in visitor (e.g., Mr. Rahman — Walk-in)"
                        className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                      />
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={walkInPriority}
                          onChange={(e) => setWalkInPriority(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700"
                        />
                        Priority Front
                      </label>
                      <button
                        type="submit"
                        disabled={addingWalkIn}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        <UserPlus className="h-4 w-4" aria-hidden="true" />
                        {walkInPriority ? 'Priority Insert' : 'Add Walk-in'}
                      </button>
                    </form>
                  </div>

                  {waitingTickets.length === 0 ? (
                    <div className="px-6 py-11 text-center">
                      <div className="text-sm font-semibold text-slate-700">
                        No one is waiting right now
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Visitors scanning the QR code or entering code{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {snapshot.joinCode}
                        </span>{' '}
                        will appear here in real time.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100" data-testid="host-waiting-list">
                      {waitingTickets.map((ticket, index) => (
                        <li
                          key={ticket.id}
                          className="flex min-h-[68px] flex-col justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:px-5"
                        >
                          <div className="flex min-w-0 items-center gap-3.5">
                            <span className="w-12 shrink-0 font-mono text-xl font-bold text-slate-900 tabular-nums">
                              #{ticket.number}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-slate-900">
                                {ticket.info || 'Waiting visitor (no details added)'}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                <span>{index === 0 ? 'Up next' : `Position ${index + 1}`}</span>
                                <span aria-hidden="true">·</span>
                                <span>{ticket.isWalkIn ? 'Walk-in' : 'Mobile QR'}</span>
                                {ticket.priority && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold text-amber-700">Priority</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2 pl-15 sm:pl-0">
                            <button
                              type="button"
                              onClick={() => handleTicketAction(ticket, 'call_specific')}
                              disabled={busyAction !== null}
                              className="touch-press min-h-[40px] flex-1 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 sm:flex-initial"
                            >
                              Call to {activeCounter}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTicketAction(ticket, 'skip')}
                              disabled={busyAction !== null}
                              aria-label={`Skip ticket #${ticket.number}`}
                              className="touch-press min-h-[40px] whitespace-nowrap rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              Skip
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Desktop 1-Tap Waiting Room Broadcast Bar */}
                <section
                  aria-label="Live Status Broadcast"
                  className="hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-xs lg:block"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Megaphone className="h-4 w-4 text-blue-700" aria-hidden="true" />
                      <h2 className="font-display text-base font-bold text-slate-900">
                        1-Tap Waiting Room Broadcast
                      </h2>
                    </div>
                    {snapshot.announcement && (
                      <button
                        type="button"
                        onClick={() => handleSendAnnouncement('')}
                        className="text-xs font-semibold text-red-700 hover:underline"
                      >
                        Clear active notice
                      </button>
                    )}
                  </div>

                  {snapshot.announcement && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-950">
                      Active notice: {snapshot.announcement.text}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {PRESET_BROADCASTS.map((msg) => (
                      <button
                        key={msg}
                        type="button"
                        onClick={() => handleSendAnnouncement(msg)}
                        className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                      >
                        {msg}
                      </button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (announcementInput.trim()) {
                        handleSendAnnouncement(announcementInput.trim());
                      }
                    }}
                    className="mt-3 flex gap-2"
                  >
                    <label htmlFor="broadcast-input" className="sr-only">
                      Custom broadcast message
                    </label>
                    <input
                      id="broadcast-input"
                      type="text"
                      maxLength={160}
                      value={announcementInput}
                      onChange={(e) => setAnnouncementInput(e.target.value)}
                      placeholder="Type a short notice for everyone waiting…"
                      className="min-h-[42px] flex-1 rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-700 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!announcementInput.trim() || busyAction === 'announcement'}
                      className="min-h-[42px] whitespace-nowrap rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Broadcast
                    </button>
                  </form>
                </section>
              </div>

              {/* RIGHT RAIL ON DESKTOP / DEDICATED TABS ON MOBILE (4 cols) */}
              <aside className="space-y-5 lg:col-span-4 lg:space-y-6">
                {/* Live QR & Share Card */}
                <div
                  className={`rounded-3xl border border-slate-200 bg-white p-5 shadow-xs lg:block ${
                    mobileTab === 'qr' ? 'block' : 'hidden'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Station Join QR
                    </h2>
                    <span className="text-xs font-medium text-slate-500">
                      {snapshot.reusable ? 'Reusable Wall QR' : 'One-Time Session'}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-5">
                    <div className="rounded-2xl bg-white p-3.5 shadow-xs">
                      <QRCodeSVG value={joinUrl} size={184} level="M" />
                    </div>
                    <div className="mt-4 text-xs font-medium text-slate-500">4-Digit Join Code</div>
                    <div
                      data-testid="host-join-code"
                      className="mt-0.5 font-mono text-4xl font-bold tracking-[0.2em] text-slate-900 tabular-nums"
                    >
                      {snapshot.joinCode}
                    </div>
                    {snapshot.rotatingQrEnabled && (
                      <div className="mt-2 font-mono text-xs font-semibold text-blue-700 tabular-nums">
                        Rotating token refreshes in {qrCountdown}s
                      </div>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => copyText('customer', joinUrl)}
                      className="touch-press inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      {copiedKey === 'customer' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedKey === 'customer' ? 'Copied' : 'Copy Join Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/q/${snapshot.id}?manual=1`)}
                      className="touch-press inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Customer View
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowPoster(true)}
                    className="touch-press mt-2.5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    Print Wall Poster
                  </button>
                </div>

                {/* Station Controls & Recovery Links */}
                <div
                  className={`space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs lg:block ${
                    mobileTab === 'controls' ? 'block' : 'hidden'
                  }`}
                >
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Station Controls
                  </h2>

                  {role === 'admin' ? (
                    <>
                      {/* Native Switch: Accepting New Scans */}
                      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Accepting New Scans
                          </div>
                          <div className="text-xs text-slate-500">
                            Pause intake temporarily without closing.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isAcceptingScans}
                          aria-label="Accepting New Scans"
                          onClick={handleTogglePause}
                          disabled={busyAction === 'pause'}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                            isAcceptingScans ? 'bg-blue-700' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                              isAcceptingScans ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Native Switch: 60s Rotating QR */}
                      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            60s Rotating QR
                          </div>
                          <div className="text-xs text-slate-500">
                            Stop remote screenshot sharing on screens.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={snapshot.rotatingQrEnabled}
                          aria-label="60s Rotating QR"
                          onClick={handleToggleRotatingQr}
                          disabled={busyAction === 'rotating-qr'}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                            snapshot.rotatingQrEnabled ? 'bg-blue-700' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                              snapshot.rotatingQrEnabled ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Add Counter */}
                      <form onSubmit={handleAddCounter} className="border-b border-slate-100 pb-4">
                        <label
                          htmlFor="host-add-counter"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Add Service Counter
                        </label>
                        <div className="mt-2 flex gap-2">
                          <input
                            id="host-add-counter"
                            type="text"
                            maxLength={30}
                            value={newCounterName}
                            onChange={(e) => setNewCounterName(e.target.value)}
                            placeholder="e.g., Counter 3"
                            className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-slate-50/70 px-3 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="touch-press inline-flex min-h-[42px] items-center gap-1 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Add
                          </button>
                        </div>
                      </form>

                      {/* Backup Admin & Staff Links */}
                      <div className="space-y-2">
                        {backupAdminUrl && (
                          <button
                            type="button"
                            onClick={() => copyText('admin', backupAdminUrl)}
                            className="touch-press flex min-h-[46px] w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                          >
                            <span>Copy Backup Admin Link (Keep Secret)</span>
                            {copiedKey === 'admin' ? (
                              <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                            ) : (
                              <Copy className="h-4 w-4 text-slate-500" aria-hidden="true" />
                            )}
                          </button>
                        )}

                        {staffShareUrl && (
                          <button
                            type="button"
                            onClick={() => copyText('staff', staffShareUrl)}
                            className="touch-press flex min-h-[46px] w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                          >
                            <span>Invite Counter Staff Link</span>
                            {copiedKey === 'staff' ? (
                              <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                            ) : (
                              <Copy className="h-4 w-4 text-slate-500" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setConfirmEndOpen(true)}
                        className="touch-press flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-800 hover:bg-red-100 lg:hidden"
                      >
                        <Power className="h-4 w-4" aria-hidden="true" />
                        End &amp; Wipe Session
                      </button>
                    </>
                  ) : (
                    <p className="text-xs leading-relaxed text-slate-600">
                      Signed in as Counter Staff. You can call tickets, add walk-ins, and send
                      broadcasts. Only the station host can change station settings or close the
                      session.
                    </p>
                  )}
                </div>
              </aside>
            </div>
          </>
        )}
      </main>

      {/* Mobile Walk-in / Priority Insert Bottom Sheet */}
      <BottomSheet
        open={walkInSheetOpen}
        onClose={() => setWalkInSheetOpen(false)}
        title="Add Walk-in Visitor"
        subtitle="Issue a live serial number for someone without a phone."
      >
        <form onSubmit={handleAddWalkIn} className="space-y-4">
          <div>
            <label
              htmlFor="sheet-walkin-info"
              className="block text-sm font-semibold text-slate-900"
            >
              Visitor Name or Note
            </label>
            <input
              id="sheet-walkin-info"
              type="text"
              maxLength={140}
              value={walkInInfo}
              onChange={(e) => setWalkInInfo(e.target.value)}
              placeholder="e.g., Mr. Rahman — Walk-in"
              className="mt-1.5 min-h-[48px] w-full rounded-2xl border border-slate-300 bg-slate-50/70 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5">
            <div>
              <div className="text-sm font-semibold text-slate-900">Priority Front</div>
              <div className="text-xs text-slate-500">
                Place this ticket at the very front of the waiting line.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={walkInPriority}
              aria-label="Priority Front"
              onClick={() => setWalkInPriority((prev) => !prev)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                walkInPriority ? 'bg-blue-700' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  walkInPriority ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <button
            type="submit"
            disabled={addingWalkIn}
            className="touch-press inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {addingWalkIn
              ? 'Adding…'
              : walkInPriority
                ? 'Insert Priority Ticket'
                : 'Add Walk-in Ticket'}
          </button>
        </form>
      </BottomSheet>

      {/* Mobile Broadcast Bottom Sheet */}
      <BottomSheet
        open={broadcastSheetOpen}
        onClose={() => setBroadcastSheetOpen(false)}
        title="Waiting Room Broadcast"
        subtitle="Instantly displays on every waiting phone and TV screen."
      >
        <div className="space-y-4">
          {snapshot.announcement && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950">
              <span>{snapshot.announcement.text}</span>
              <button
                type="button"
                onClick={() => handleSendAnnouncement('')}
                className="shrink-0 text-xs font-bold text-red-700 underline"
              >
                Clear
              </button>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              1-Tap Quick Notices
            </div>
            {PRESET_BROADCASTS.map((msg) => (
              <button
                key={msg}
                type="button"
                onClick={() => handleSendAnnouncement(msg)}
                className="touch-press flex min-h-[48px] w-full items-center rounded-2xl border border-slate-200 bg-slate-50 px-4 text-left text-sm font-medium text-slate-800 hover:bg-slate-100"
              >
                {msg}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (announcementInput.trim()) {
                handleSendAnnouncement(announcementInput.trim());
              }
            }}
            className="space-y-2.5 border-t border-slate-100 pt-4"
          >
            <label
              htmlFor="sheet-broadcast-input"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Custom Notice
            </label>
            <input
              id="sheet-broadcast-input"
              type="text"
              maxLength={160}
              value={announcementInput}
              onChange={(e) => setAnnouncementInput(e.target.value)}
              placeholder="Type a short notice for everyone waiting…"
              className="min-h-[48px] w-full rounded-2xl border border-slate-300 bg-slate-50/70 px-4 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!announcementInput.trim() || busyAction === 'announcement'}
              className="touch-press min-h-[48px] w-full rounded-2xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Send Broadcast
            </button>
          </form>
        </div>
      </BottomSheet>

      {/* Mobile Station Menu Bottom Sheet */}
      <BottomSheet
        open={menuSheetOpen}
        onClose={() => setMenuSheetOpen(false)}
        title={snapshot.name}
        subtitle={`Join Code ${snapshot.joinCode} · ${role === 'admin' ? 'Host Admin' : 'Counter Staff'}`}
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              setMenuSheetOpen(false);
              onNavigate(`/display/${snapshot.id}`);
            }}
            className="touch-press flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900"
          >
            <Monitor className="h-4 w-4 text-blue-700" aria-hidden="true" />
            Open Waiting Room TV Display
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuSheetOpen(false);
              setShowPoster(true);
            }}
            className="touch-press flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900"
          >
            <Printer className="h-4 w-4 text-slate-700" aria-hidden="true" />
            Print Wall QR Poster
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuSheetOpen(false);
              onNavigate(`/q/${snapshot.id}?manual=1`);
            }}
            className="touch-press flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900"
          >
            <ExternalLink className="h-4 w-4 text-slate-700" aria-hidden="true" />
            Preview Customer Pass
          </button>
          {role === 'admin' && snapshot.status !== 'closed' && (
            <button
              type="button"
              onClick={() => {
                setMenuSheetOpen(false);
                setConfirmEndOpen(true);
              }}
              className="touch-press flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-800"
            >
              <Power className="h-4 w-4 text-red-700" aria-hidden="true" />
              End &amp; Wipe Session
            </button>
          )}
        </div>
      </BottomSheet>

      {/* End Session Confirmation Bottom Sheet */}
      <BottomSheet
        open={confirmEndOpen}
        onClose={() => setConfirmEndOpen(false)}
        title="End session & wipe all tickets?"
        subtitle="Permanent privacy wipe for this session."
      >
        <p className="text-sm leading-relaxed text-slate-600">
          All serial numbers and customer verification details will be permanently deleted right
          away, and connected phones will show that this session has ended. You&apos;ll see a daily
          summary card right after.
        </p>
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setConfirmEndOpen(false)}
            className="touch-press min-h-[48px] rounded-2xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleEndSession}
            disabled={busyAction === 'end-session'}
            className="touch-press min-h-[48px] rounded-2xl bg-red-700 px-5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
          >
            {busyAction === 'end-session' ? 'Ending…' : 'End & Wipe Session'}
          </button>
        </div>
      </BottomSheet>

      {showPoster && (
        <PrintablePoster
          station={snapshot}
          joinUrl={`${window.location.origin}/q/${snapshot.id}`}
          onClose={() => setShowPoster(false)}
        />
      )}

      <BottomTabBar activeTab="host" onNavigate={onNavigate} />
    </div>
  );
}
