import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Megaphone,
  Monitor,
  Pause,
  Play,
  Plus,
  Power,
  Printer,
  RotateCcw,
  SkipForward,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api, loadHostAuth, saveHostAuth, type HostAuth } from '../lib/api';
import { playTurnChime } from '../lib/sound';
import { useStationSocket } from '../lib/useStationSocket';
import { formatDurationCompact } from '../shared/queueLogic';
import type { EndSessionSummary, PublicTicketView } from '../shared/types';
import { PrintablePoster } from './PrintablePoster';
import { VerificationBadgeCard } from './VerificationBadgeCard';

interface HostDashboardProps {
  stationId: string;
  onNavigate: (path: string) => void;
}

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

  const [activeCounter, setActiveCounter] = useState<string>('Counter 1');
  const [walkInInfo, setWalkInInfo] = useState('');
  const [walkInPriority, setWalkInPriority] = useState(false);
  const [addingWalkIn, setAddingWalkIn] = useState(false);

  const [announcementInput, setAnnouncementInput] = useState('');
  const [newCounterName, setNewCounterName] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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
      <div className="min-h-screen bg-slate-50 px-6 py-16">
        <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8">
          <div className="font-display text-lg font-bold text-slate-900">QueueR</div>
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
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
                  className="mt-1.5 min-h-[46px] w-full rounded-lg border border-slate-300 px-4 font-mono text-base tracking-widest focus:border-blue-700 focus:outline-none"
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
                className="min-h-[46px] w-full rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {unlocking ? 'Verifying…' : 'Unlock Station'}
              </button>
            </form>
          ) : (
            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
              {actionError || 'No PIN is set on this station. Open it using the Backup Admin Link copied when the queue was created.'}
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4 text-center">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Return to QueueR Home
            </button>
          </div>
        </div>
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Contextual Operational Header */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              QueueR
            </button>
            <span aria-hidden="true" className="text-slate-300">/</span>
            <h1 className="truncate font-display text-base font-semibold text-slate-900">
              {snapshot.name}
            </h1>
            <span aria-hidden="true" className="hidden text-slate-300 sm:inline">·</span>
            <span className="hidden items-center gap-1.5 text-xs font-medium text-slate-500 sm:inline-flex whitespace-nowrap shrink-0">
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(`/display/${snapshot.id}`)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Monitor className="h-4 w-4" aria-hidden="true" />
              TV Display
            </button>
            <button
              type="button"
              onClick={() => setShowPoster(true)}
              className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print Poster
            </button>
            {role === 'admin' && snapshot.status !== 'closed' && (
              <button
                type="button"
                onClick={() => setConfirmEndOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap"
              >
                <Power className="h-4 w-4" aria-hidden="true" />
                End Session
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="no-print mx-auto max-w-7xl px-6 py-6">
        {actionError && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Session Closed / End-of-Day Summary Card */}
        {snapshot.status === 'closed' ? (
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8">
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

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {snapshot.reusable && role === 'admin' && (
                <button
                  type="button"
                  onClick={handleReopenSession}
                  disabled={busyAction === 'reopen'}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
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
                className="min-h-[46px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                Start a New Station
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* LEFT MAIN WORKSPACE (8 cols) */}
            <div className="space-y-6 lg:col-span-8">
              {/* Station Status & Quick Metrics Bar */}
              <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">Waiting Now</div>
                  <div
                    data-testid="host-waiting-count"
                    className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums"
                  >
                    {waitingTickets.length}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">Served Today</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {snapshot.stats.totalServed}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">Avg Serve Time</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {formatDurationCompact(snapshot.avgServeSeconds)}
                  </div>
                </div>
                <div>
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
                className="rounded-xl border border-slate-200 bg-white p-6"
              >
                {/* Counter Selector Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Active Service Counter">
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
                          className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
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
                  <span className="text-xs font-medium text-slate-500">
                    {role === 'admin' ? 'Host Admin' : 'Counter Staff'}
                  </span>
                </div>

                {/* Now Serving Stage */}
                <div className="mt-5 flex flex-col justify-between gap-6 md:flex-row md:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-500">
                      Now Serving at {activeCounter}
                    </div>
                    {servingAtActiveCounter ? (
                      <div className="mt-2">
                        <div className="flex flex-wrap items-baseline gap-3">
                          <span
                            data-testid="host-now-serving-number"
                            className="font-mono text-5xl font-bold tracking-tight text-slate-900 tabular-nums"
                          >
                            #{servingAtActiveCounter.number}
                          </span>
                          <span className="text-sm font-medium text-slate-600">
                            {servingAtActiveCounter.isWalkIn ? 'Walk-in' : 'Mobile QR'}
                            {servingAtActiveCounter.priority ? ' · Priority' : ''}
                          </span>
                        </div>
                        <p
                          data-testid="host-now-serving-info"
                          className="mt-2 text-base font-medium text-slate-800"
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
                        <div className="font-display text-2xl font-semibold text-slate-400">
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

                  {/* Dominant Primary CTA + Secondary Ticket Actions */}
                  <div className="flex flex-col gap-2.5 sm:min-w-[230px]">
                    <button
                      type="button"
                      onClick={handleCallNext}
                      disabled={busyAction === 'call-next' || (!nextWaiting && !servingAtActiveCounter)}
                      className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-base font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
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
                          className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Done
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTicketAction(servingAtActiveCounter, 'push_back')}
                          disabled={busyAction !== null}
                          title="Move back 2 spots in waiting line"
                          className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Back 2
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTicketAction(servingAtActiveCounter, 'skip')}
                          disabled={busyAction !== null}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                        >
                          <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                          No-Show
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Waiting Line + Walk-In / Priority Insert */}
              <section
                aria-label="Waiting Line"
                className="rounded-xl border border-slate-200 bg-white"
              >
                <div className="border-b border-slate-200 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-slate-900">
                        Waiting Line ({waitingTickets.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Live customer verification notes appear automatically as visitors update
                        their phones.
                      </p>
                    </div>
                  </div>

                  {/* Inline Walk-in / Priority Insert Form */}
                  <form
                    onSubmit={handleAddWalkIn}
                    className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center"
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
                      className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                    />
                    <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 whitespace-nowrap">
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
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      {walkInPriority ? 'Priority Insert' : 'Add Walk-in'}
                    </button>
                  </form>
                </div>

                {waitingTickets.length === 0 ? (
                  <div className="px-6 py-12 text-center">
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
                        className="flex flex-col justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-4">
                          <span className="w-12 shrink-0 font-mono text-lg font-bold text-slate-900 tabular-nums">
                            #{ticket.number}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {ticket.info || 'Waiting visitor (no details added)'}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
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

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTicketAction(ticket, 'call_specific')}
                            disabled={busyAction !== null}
                            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                          >
                            Call to {activeCounter}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTicketAction(ticket, 'skip')}
                            disabled={busyAction !== null}
                            aria-label={`Skip ticket #${ticket.number}`}
                            className="min-h-[36px] rounded-lg border border-transparent px-2.5 text-xs font-semibold text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 whitespace-nowrap"
                          >
                            Skip
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* 1-Tap Status Broadcast Bar */}
              <section
                aria-label="Live Status Broadcast"
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    <h2 className="font-display text-base font-semibold text-slate-900">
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
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900">
                    Active notice: {snapshot.announcement.text}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {PRESET_BROADCASTS.map((msg) => (
                    <button
                      key={msg}
                      type="button"
                      onClick={() => handleSendAnnouncement(msg)}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100"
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
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-3.5 text-sm focus:border-blue-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!announcementInput.trim() || busyAction === 'announcement'}
                    className="min-h-[40px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    Broadcast
                  </button>
                </form>
              </section>
            </div>

            {/* RIGHT RAIL: QR CODE, JOIN CODE & STATION CONTROLS (4 cols) */}
            <aside className="space-y-6 lg:col-span-4">
              {/* Live QR Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Station Join QR
                  </h2>
                  <span className="text-xs font-medium text-slate-500">
                    {snapshot.reusable ? 'Reusable Wall QR' : 'One-Time Session'}
                  </span>
                </div>

                <div className="mt-4 flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-5">
                  <div className="rounded-xl bg-white p-3">
                    <QRCodeSVG value={joinUrl} size={176} level="M" />
                  </div>
                  <div className="mt-4 text-xs font-medium text-slate-500">4-Digit Join Code</div>
                  <div
                    data-testid="host-join-code"
                    className="mt-0.5 font-mono text-3xl font-bold tracking-[0.2em] text-slate-900 tabular-nums"
                  >
                    {snapshot.joinCode}
                  </div>
                  {snapshot.rotatingQrEnabled && (
                    <div className="mt-2 font-mono text-xs font-medium text-blue-700 tabular-nums">
                      Rotating token refreshes in {qrCountdown}s
                    </div>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => copyText('customer', joinUrl)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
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
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Customer View
                  </button>
                </div>
              </div>

              {/* Station Settings & Recovery Links (Admin) */}
              {role === 'admin' && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Station Controls
                  </h2>

                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <div className="text-sm font-medium text-slate-900">Accepting New Scans</div>
                      <div className="text-xs text-slate-500">
                        Pause intake temporarily without closing.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      disabled={busyAction === 'pause'}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {snapshot.status === 'paused' ? (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          Resume
                        </>
                      ) : (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          Pause
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <div className="text-sm font-medium text-slate-900">60s Rotating QR</div>
                      <div className="text-xs text-slate-500">
                        Stop remote screenshot sharing on screens.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleRotatingQr}
                      disabled={busyAction === 'rotating-qr'}
                      className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        snapshot.rotatingQrEnabled
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {snapshot.rotatingQrEnabled ? 'Enabled' : 'Off'}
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
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="host-add-counter"
                        type="text"
                        maxLength={30}
                        value={newCounterName}
                        onChange={(e) => setNewCounterName(e.target.value)}
                        placeholder="e.g., Counter 3"
                        className="min-h-[38px] flex-1 rounded-lg border border-slate-300 px-3 text-xs focus:border-blue-700 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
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
                        className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        <span>Copy Backup Admin Link (Keep Secret)</span>
                        {copiedKey === 'admin' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    {staffShareUrl && (
                      <button
                        type="button"
                        onClick={() => copyText('staff', staffShareUrl)}
                        className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        <span>Invite Counter Staff Link</span>
                        {copiedKey === 'staff' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>

      {/* Inline End Session Confirmation Modal */}
      {confirmEndOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm End Session"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-xl font-bold text-slate-900">
              End session &amp; wipe all tickets?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              All serial numbers and customer verification details will be permanently deleted right
              away, and connected phones will show that this session has ended. You&apos;ll see a
              daily summary card right after.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEndSession}
                disabled={busyAction === 'end-session'}
                className="min-h-[42px] rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
              >
                {busyAction === 'end-session' ? 'Ending…' : 'End & Wipe Session'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPoster && (
        <PrintablePoster
          station={snapshot}
          joinUrl={`${window.location.origin}/q/${snapshot.id}`}
          onClose={() => setShowPoster(false)}
        />
      )}
    </div>
  );
}
