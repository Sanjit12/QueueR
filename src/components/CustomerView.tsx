import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  Bell,
  BellRing,
  Check,
  ChevronLeft,
  Globe,
  LogOut,
  Megaphone,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  api,
  clearCustomerAuth,
  loadCustomerAuth,
  saveCustomerAuth,
  type CustomerAuth,
} from '../lib/api';
import {
  fireBrowserNotification,
  playTurnChime,
  requestBrowserNotifications,
} from '../lib/sound';
import { useStationSocket } from '../lib/useStationSocket';
import { TRANSLATIONS } from '../shared/i18n';
import { computeCustomerPosition } from '../shared/queueLogic';
import type { LanguageCode } from '../shared/types';
import { BottomSheet } from './BottomSheet';
import { BottomTabBar } from './BottomTabBar';
import { VerificationBadgeCard } from './VerificationBadgeCard';

interface CustomerViewProps {
  stationId: string;
  onNavigate: (path: string) => void;
}

const LANGUAGES: LanguageCode[] = ['en', 'bn', 'hi', 'es'];

const QUICK_NOTE_CHIPS = ['At waiting area', 'Have ID ready', 'Follow-up visit'];

export function CustomerView({ stationId, onNavigate }: CustomerViewProps) {
  const [lang, setLang] = useState<LanguageCode>('en');
  const t = TRANSLATIONS[lang];

  const [customerAuth, setCustomerAuth] = useState<CustomerAuth | null>(() =>
    loadCustomerAuth(stationId)
  );
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [stationClosedBeforeJoin, setStationClosedBeforeJoin] = useState(false);

  const [infoInput, setInfoInput] = useState('');
  const [infoInitialized, setInfoInitialized] = useState(false);
  const [savingInfo, setSavingInfo] = useState(false);
  const [infoSavedToast, setInfoSavedToast] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifyState, setNotifyState] = useState<'idle' | 'granted' | 'denied'>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') return 'granted';
      if (Notification.permission === 'denied') return 'denied';
    }
    return 'idle';
  });

  const [langSheetOpen, setLangSheetOpen] = useState(false);
  const [optionsSheetOpen, setOptionsSheetOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const previousStatusRef = useRef<string | null>(null);
  const previousAheadRef = useRef<number | null>(null);
  const autoJoinedRef = useRef(false);

  const { snapshot, setSnapshot, connectionStatus, errorMessage } = useStationSocket({
    stationId,
    role: 'customer',
    token: customerAuth?.ownerToken ?? null,
    enabled: true,
  });

  // Auto-join on arrival if station is active and customer doesn't have an active ticket yet
  const performJoin = async (forceFresh = false) => {
    setJoining(true);
    setJoinError(null);
    setStationClosedBeforeJoin(false);

    const params = new URLSearchParams(window.location.search);
    const qrToken = params.get('qr');
    const viaManualCode = params.get('manual') === '1' || !qrToken;

    try {
      const existing = forceFresh ? null : loadCustomerAuth(stationId);
      const res = await api.joinQueue(stationId, {
        ownerToken: existing?.ownerToken ?? null,
        qrToken,
        viaManualCode,
      });
      const nextAuth: CustomerAuth = {
        stationId,
        ticketId: res.ticketId,
        ownerToken: res.ownerToken,
      };
      saveCustomerAuth(nextAuth);
      setCustomerAuth(nextAuth);
      setSnapshot(res.snapshot);
      const myTicket = res.snapshot.tickets.find((tk) => tk.id === res.ticketId);
      if (myTicket?.info !== undefined) {
        setInfoInput(myTicket.info);
        setInfoInitialized(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to join this queue.';
      if (msg.toLowerCase().includes('closed')) {
        setStationClosedBeforeJoin(true);
      }
      setJoinError(msg);
    } finally {
      setJoining(false);
    }
  };

  useEffect(() => {
    if (autoJoinedRef.current) return;
    if (!snapshot) return;
    if (snapshot.status === 'closed') {
      setStationClosedBeforeJoin(true);
      return;
    }

    const existing = loadCustomerAuth(stationId);
    const hasTicketInSnapshot = existing
      ? snapshot.tickets.some((tk) => tk.id === existing.ticketId)
      : false;

    if (!existing || !hasTicketInSnapshot) {
      if (snapshot.status === 'active') {
        autoJoinedRef.current = true;
        performJoin(false);
      }
    } else if (!infoInitialized) {
      const mine = snapshot.tickets.find((tk) => tk.id === existing.ticketId);
      if (mine && mine.info !== undefined) {
        setInfoInput(mine.info);
        setInfoInitialized(true);
      }
    }
  }, [snapshot, stationId, infoInitialized]);

  const position = useMemo(() => {
    if (!snapshot || !customerAuth) return null;
    return computeCustomerPosition(snapshot, customerAuth.ticketId);
  }, [snapshot, customerAuth]);

  const myTicket = position?.ticket ?? null;

  // Trigger audio chime, vibration, and browser notification when turn arrives or up next
  useEffect(() => {
    if (!myTicket || !snapshot) return;
    const prevStatus = previousStatusRef.current;
    const prevAhead = previousAheadRef.current;

    if (prevStatus && prevStatus !== 'serving' && myTicket.status === 'serving') {
      if (soundEnabled) playTurnChime(true);
      fireBrowserNotification(
        `${snapshot.name}: #${myTicket.number} — It's your turn!`,
        myTicket.counter ? `Please proceed to ${myTicket.counter}.` : 'Please proceed to the desk.'
      );
    } else if (
      myTicket.status === 'waiting' &&
      prevAhead !== null &&
      prevAhead > 1 &&
      position &&
      position.peopleAhead <= 1
    ) {
      if (soundEnabled) playTurnChime(false);
      fireBrowserNotification(
        `${snapshot.name}: Get ready (#${myTicket.number})`,
        position.peopleAhead === 0
          ? 'You are next in line!'
          : 'Only 1 person ahead of you.'
      );
    }

    previousStatusRef.current = myTicket.status;
    previousAheadRef.current = position?.peopleAhead ?? null;
  }, [myTicket?.status, myTicket?.counter, position?.peopleAhead, soundEnabled, snapshot]);

  const handleSaveInfo = async (e: FormEvent) => {
    e.preventDefault();
    if (!customerAuth) return;
    setSavingInfo(true);
    setActionMessage(null);
    try {
      const res = await api.updateTicketInfo(
        stationId,
        customerAuth.ticketId,
        infoInput.trim(),
        { ownerToken: customerAuth.ownerToken }
      );
      setSnapshot(res.snapshot);
      setInfoSavedToast(true);
      window.setTimeout(() => setInfoSavedToast(false), 2600);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Could not update info.');
    } finally {
      setSavingInfo(false);
    }
  };

  const handleStepBack = async () => {
    if (!customerAuth) return;
    setBusyAction('step-back');
    setActionMessage(null);
    try {
      const res = await api.stepBackTicket(stationId, customerAuth.ticketId, customerAuth.ownerToken);
      setSnapshot(res.snapshot);
      setOptionsSheetOpen(false);
      setActionMessage('You let 1 person go ahead of you.');
      window.setTimeout(() => setActionMessage(null), 3200);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Unable to step back right now.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLeaveQueue = async () => {
    if (!customerAuth) return;
    setBusyAction('leave');
    setActionMessage(null);
    try {
      const res = await api.leaveTicket(stationId, customerAuth.ticketId, customerAuth.ownerToken);
      setSnapshot(res.snapshot);
      setConfirmLeave(false);
      setOptionsSheetOpen(false);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Unable to leave queue.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRejoin = () => {
    clearCustomerAuth(stationId);
    setCustomerAuth(null);
    setInfoInput('');
    setInfoInitialized(false);
    performJoin(true);
  };

  const handleEnableNotifications = async () => {
    const result = await requestBrowserNotifications();
    if (result === 'granted') {
      setNotifyState('granted');
      playTurnChime(false);
    } else if (result === 'denied') {
      setNotifyState('denied');
    }
  };

  const handleAppendQuickNote = (chip: string) => {
    setInfoInput((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return chip;
      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return trimmed;
      const combined = `${trimmed} · ${chip}`;
      return combined.slice(0, 140);
    });
  };

  if (errorMessage) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-5 py-12 pb-28 md:pb-12">
        <div className="mx-auto my-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <h1 className="font-display text-2xl font-bold text-slate-900">Queue not found</h1>
          <p className="mt-2 text-sm text-slate-600">{errorMessage}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="touch-press mt-6 min-h-[48px] w-full rounded-2xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Enter another code
          </button>
        </div>
        <BottomTabBar activeTab="ticket" onNavigate={onNavigate} />
      </div>
    );
  }

  const isYourTurn = myTicket?.status === 'serving';
  const isUpNext = myTicket?.status === 'waiting' && (position?.peopleAhead ?? 99) === 0;
  const nowServingLabel =
    snapshot && snapshot.servingTickets.length > 0
      ? snapshot.servingTickets.map((tk) => `#${tk.number}`).join(', ')
      : '—';

  // Progress ring calculation (visual closeness to front of line)
  const peopleAhead = position?.peopleAhead ?? 0;
  const waitingTotal = Math.max(snapshot?.waitingCount ?? 1, peopleAhead + 1, 1);
  const progressRatio = isYourTurn
    ? 1
    : peopleAhead === 0
      ? 0.94
      : Math.max(0.14, Math.min(0.88, 1 - peopleAhead / (waitingTotal + 1)));
  const ringRadius = 30;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressRatio);

  return (
    <div
      className={`min-h-screen pb-24 transition-colors duration-300 md:pb-10 ${
        isYourTurn ? 'bg-emerald-50/90' : 'bg-slate-50'
      } text-slate-900`}
    >
      {/* Compact Native App Header (52px height — total sticky with bottom bar = 116px / 13.7%) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-[52px] max-w-4xl items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              aria-label="Back to QueueR Home"
              className="touch-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold leading-tight text-slate-900 sm:text-base">
                {snapshot?.name ?? 'QueueR'}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectionStatus === 'connected' ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {connectionStatus === 'connected' ? t.liveConnected : t.reconnecting}
                </span>
                {snapshot?.joinCode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">#{snapshot.joinCode}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLangSheetOpen(true)}
              aria-label={`Language: ${TRANSLATIONS[lang].langName}`}
              className="touch-press inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span className="uppercase">{lang}</span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-label={soundEnabled ? t.soundOn : t.soundOff}
              className="touch-press inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-blue-700" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
        {/* Live Broadcast Banner */}
        {snapshot?.announcement && snapshot.status !== 'closed' && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950"
          >
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>{snapshot.announcement.text}</span>
          </div>
        )}

        {/* Paused Notice */}
        {snapshot?.status === 'paused' && (
          <div
            role="status"
            className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950"
          >
            {t.pausedBanner}
          </div>
        )}

        {/* Action feedback toast */}
        {actionMessage && (
          <div
            role="status"
            className="mb-4 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-semibold text-blue-900"
          >
            {actionMessage}
          </div>
        )}

        {/* Session Ended State */}
        {snapshot?.status === 'closed' || stationClosedBeforeJoin ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-xs">
            <h1 className="font-display text-2xl font-bold text-slate-900">{t.endedTitle}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{t.endedSubtitle}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="touch-press mt-6 min-h-[48px] w-full rounded-2xl bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-800 sm:w-auto"
            >
              QueueR Home
            </button>
          </div>
        ) : joinError && !myTicket ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-red-200 bg-white p-7 text-center shadow-xs">
            <h1 className="font-display text-xl font-bold text-slate-900">Could not join line</h1>
            <p className="mt-2 text-sm text-red-700">{joinError}</p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => performJoin(false)}
                className="touch-press min-h-[48px] rounded-2xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="touch-press min-h-[48px] rounded-2xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700"
              >
                Home
              </button>
            </div>
          </div>
        ) : !myTicket || joining ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-xs">
            <div className="font-display text-lg font-bold text-slate-900">
              Issuing your live serial number…
            </div>
            <p className="mt-1.5 text-sm text-slate-500">
              Syncing with {snapshot?.name ?? 'station'}.
            </p>
          </div>
        ) : myTicket.status === 'completed' ||
          myTicket.status === 'skipped' ||
          myTicket.status === 'left' ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-xs">
            <div className="font-mono text-2xl font-bold text-slate-400 tabular-nums">
              #{myTicket.number}
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold text-slate-900">
              {myTicket.status === 'completed'
                ? t.completedTitle
                : myTicket.status === 'skipped'
                  ? t.skippedTitle
                  : t.leftTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {myTicket.status === 'completed'
                ? t.completedSubtitle
                : myTicket.status === 'skipped'
                  ? t.skippedSubtitle
                  : t.leftSubtitle}
            </p>
            {snapshot?.status === 'active' && (
              <button
                type="button"
                onClick={handleRejoin}
                className="touch-press mt-6 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 sm:w-auto"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {t.rejoinQueue}
              </button>
            )}
          </div>
        ) : (
          /* Active Waiting or Serving View — Digital Wallet Pass on Mobile, 2-Column on Desktop */
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
            {/* Digital Wallet Pass Card */}
            <section
              key={isYourTurn ? 'serving' : 'waiting'}
              aria-label="Your Live Ticket"
              className={`animate-pass-enter relative overflow-hidden rounded-3xl border shadow-xs lg:col-span-7 ${
                isYourTurn
                  ? 'border-emerald-600 bg-emerald-700 text-white'
                  : isUpNext
                    ? 'border-amber-300 bg-white text-slate-900'
                    : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              {/* Pass Top Header Band */}
              <div
                className={`flex items-center justify-between gap-3 px-5 pt-5 pb-3 sm:px-7 sm:pt-6 ${
                  isYourTurn ? 'border-b border-emerald-600/60' : 'border-b border-slate-100'
                }`}
              >
                <div className="min-w-0">
                  <div
                    className={`text-xs font-semibold ${
                      isYourTurn ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    {t.yourTicket}
                  </div>
                  <div
                    className={`truncate font-display text-sm font-bold ${
                      isYourTurn ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {snapshot?.category ?? 'Live Service Pass'}
                  </div>
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold ${
                    isYourTurn
                      ? 'text-emerald-100'
                      : isUpNext
                        ? 'text-amber-700'
                        : 'text-blue-700'
                  }`}
                >
                  {isYourTurn
                    ? 'Active call'
                    : isUpNext
                      ? t.getReadyTitle
                      : t.waitingStatus}
                </span>
              </div>

              {/* Pass Main Serial + Progress Ring / Counter Callout */}
              <div className="px-5 py-6 sm:px-7 sm:py-7">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div
                      data-testid="customer-ticket-number"
                      className="font-mono text-7xl font-bold leading-none tracking-tight tabular-nums sm:text-8xl"
                    >
                      #{myTicket.number}
                    </div>
                    {myTicket.priority && (
                      <div
                        className={`mt-2 text-xs font-semibold ${
                          isYourTurn ? 'text-emerald-100' : 'text-amber-700'
                        }`}
                      >
                        Priority Queue Ticket
                      </div>
                    )}
                  </div>

                  {isYourTurn ? (
                    myTicket.counter && (
                      <div className="text-right">
                        <div className="text-xs font-medium text-emerald-100">{t.proceedTo}</div>
                        <div
                          data-testid="customer-assigned-counter"
                          className="mt-1 font-display text-2xl font-bold leading-tight text-white sm:text-3xl"
                        >
                          {myTicket.counter}
                        </div>
                      </div>
                    )
                  ) : (
                    /* Radial SVG Progress Ring showing closeness to front */
                    <div
                      className="relative flex h-[76px] w-[76px] shrink-0 items-center justify-center"
                      aria-hidden="true"
                    >
                      <svg className="h-full w-full -rotate-90" viewBox="0 0 72 72">
                        <circle
                          cx="36"
                          cy="36"
                          r={ringRadius}
                          fill="none"
                          stroke="#E2E8F0"
                          strokeWidth="6"
                        />
                        <circle
                          cx="36"
                          cy="36"
                          r={ringRadius}
                          fill="none"
                          stroke={isUpNext ? '#D97706' : '#1D4ED8'}
                          strokeWidth="6"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringOffset}
                          className="transition-[stroke-dashoffset] duration-500 ease-out"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="font-mono text-base font-bold leading-none text-slate-900 tabular-nums">
                          {isUpNext ? 'Next' : peopleAhead}
                        </span>
                        {!isUpNext && (
                          <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                            ahead
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {isYourTurn && (
                  <div className="mt-6 space-y-4">
                    <div>
                      <div
                        data-testid="customer-turn-banner"
                        className="font-display text-2xl font-bold text-white"
                      >
                        {t.yourTurnTitle}
                      </div>
                      <p className="mt-1 text-sm text-emerald-50">{t.yourTurnSubtitle}</p>
                    </div>
                    {myTicket.verification && (
                      <VerificationBadgeCard
                        badge={myTicket.verification}
                        counter={myTicket.counter}
                        label={t.liveVerification}
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Wallet Pass Perforated Divider + Live Metrics Strip (Waiting State) */}
              {!isYourTurn && (
                <>
                  <div className="relative flex h-5 items-center" aria-hidden="true">
                    <span className="ticket-notch-left" />
                    <div className="mx-5 w-full border-t border-dashed border-slate-200" />
                    <span className="ticket-notch-right" />
                  </div>

                  <div className="px-5 pt-4 pb-6 sm:px-7">
                    {isUpNext && (
                      <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
                        {t.getReadyTitle} — {t.getReadySubtitle}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <div className="text-[11px] font-medium text-slate-500">
                          {t.nowServing}
                        </div>
                        <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                          {nowServingLabel}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500">
                          {t.peopleAhead}
                        </div>
                        <div
                          data-testid="customer-people-ahead"
                          className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums"
                        >
                          {peopleAhead}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500">{t.estWait}</div>
                        <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                          ~{position?.estimatedWaitMinutes ?? 1} {t.min}
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Verification Info + Native Thumb-Zone Controls */}
            <section className="space-y-4 lg:col-span-5">
              {/* Editable Desk Verification Card */}
              <form
                onSubmit={handleSaveInfo}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <label
                      htmlFor="customer-info-input"
                      className="block font-display text-base font-bold text-slate-900"
                    >
                      {t.verificationHeading}
                    </label>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {snapshot?.promptLabel ?? 'Name or reason for visit'}
                    </p>
                  </div>
                  {infoSavedToast && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.savedInfo}
                    </span>
                  )}
                </div>

                <input
                  id="customer-info-input"
                  type="text"
                  maxLength={140}
                  value={infoInput}
                  onChange={(e) => setInfoInput(e.target.value)}
                  placeholder={t.verificationPlaceholder}
                  className="mt-3 min-h-[48px] w-full rounded-2xl border border-slate-300 bg-slate-50/70 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:ring-2 focus:ring-blue-700/20 focus:outline-none"
                />

                {/* 1-Tap Quick Fill Helper Buttons */}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {QUICK_NOTE_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleAppendQuickNote(chip)}
                      className="touch-press min-h-[32px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={savingInfo}
                  className="touch-press mt-3.5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingInfo ? 'Saving…' : t.saveInfo}
                </button>
              </form>

              {/* 2-Column Tactile Action Tiles */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  className={`touch-press flex min-h-[56px] flex-col items-start justify-center rounded-2xl border px-4 py-3 text-left transition-colors ${
                    notifyState === 'granted'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    {notifyState === 'granted' ? (
                      <BellRing className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Bell className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    )}
                    {notifyState === 'granted' ? t.notifyEnabled : 'Turn Alerts'}
                  </span>
                  <span className="mt-0.5 text-[11px] font-medium text-slate-500">
                    {notifyState === 'granted' ? 'Sound + push active' : 'Tap to enable'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setConfirmLeave(false);
                    setOptionsSheetOpen(true);
                  }}
                  className="touch-press flex min-h-[56px] flex-col items-start justify-center rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left text-slate-900 transition-colors hover:bg-slate-50"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <SlidersHorizontal className="h-4 w-4 text-slate-700" aria-hidden="true" />
                    Queue Options
                  </span>
                  <span className="mt-0.5 text-[11px] font-medium text-slate-500">
                    Step back or leave
                  </span>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* Organic Growth Footer */}
        <footer className="mt-8 border-t border-slate-200/80 pt-5 text-center text-xs text-slate-500">
          <span>{t.poweredBy}</span>
          <span aria-hidden="true" className="mx-2">
            ·
          </span>
          <button
            type="button"
            onClick={() => onNavigate('/create')}
            className="font-semibold text-blue-700 hover:underline"
          >
            {t.startYourOwn} →
          </button>
        </footer>
      </main>

      {/* Native Language Picker Bottom Sheet */}
      <BottomSheet
        open={langSheetOpen}
        onClose={() => setLangSheetOpen(false)}
        title="Display Language"
        subtitle="Switch labels on your digital queue pass instantly."
      >
        <div className="space-y-2">
          {LANGUAGES.map((code) => {
            const selected = lang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => {
                  setLang(code);
                  setLangSheetOpen(false);
                }}
                className={`touch-press flex min-h-[52px] w-full items-center justify-between rounded-2xl border px-4 text-sm font-semibold transition-colors ${
                  selected
                    ? 'border-blue-700 bg-blue-50 text-blue-900'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span>{TRANSLATIONS[code].langName}</span>
                {selected && <Check className="h-4 w-4 text-blue-700" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* Native Queue Options Bottom Sheet (Step Back + Leave Queue) */}
      <BottomSheet
        open={optionsSheetOpen}
        onClose={() => {
          setOptionsSheetOpen(false);
          setConfirmLeave(false);
        }}
        title="Queue Options"
        subtitle={myTicket ? `Manage ticket #${myTicket.number} at ${snapshot?.name ?? 'station'}` : undefined}
      >
        <div className="space-y-3">
          {myTicket?.status === 'waiting' && (
            <button
              type="button"
              onClick={handleStepBack}
              disabled={!position?.canStepBack || busyAction === 'step-back'}
              className="touch-press flex min-h-[56px] w-full items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 text-left transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-slate-700">
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">{t.stepBackBtn}</div>
                  <div className="text-xs text-slate-500">
                    {position?.canStepBack
                      ? 'Running a minute late? Swap with the person behind you.'
                      : 'No one behind you to swap with right now.'}
                  </div>
                </div>
              </div>
            </button>
          )}

          {!confirmLeave ? (
            <button
              type="button"
              onClick={() => setConfirmLeave(true)}
              className="touch-press flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-red-200 bg-red-50/70 px-4 text-left text-red-800 transition-colors hover:bg-red-50"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-red-700">
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <div className="text-sm font-bold">{t.leaveQueueBtn}</div>
                <div className="text-xs text-red-700/80">
                  Release your spot immediately so others move up.
                </div>
              </div>
            </button>
          ) : (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
              <div className="text-sm font-bold text-red-950">
                Release ticket #{myTicket?.number}?
              </div>
              <p className="mt-1 text-xs text-red-800">
                Your current serial number will be cancelled and removed from the live line.
              </p>
              <div className="mt-4 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="touch-press min-h-[46px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700"
                >
                  Keep Spot
                </button>
                <button
                  type="button"
                  onClick={handleLeaveQueue}
                  disabled={busyAction === 'leave'}
                  className="touch-press min-h-[46px] flex-1 rounded-xl bg-red-700 px-3 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                >
                  {busyAction === 'leave' ? 'Leaving…' : 'Yes, Leave Line'}
                </button>
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      <BottomTabBar activeTab="ticket" onNavigate={onNavigate} />
    </div>
  );
}
