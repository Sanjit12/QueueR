import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  Bell,
  BellRing,
  Check,
  LogOut,
  RefreshCw,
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
import { VerificationBadgeCard } from './VerificationBadgeCard';

interface CustomerViewProps {
  stationId: string;
  onNavigate: (path: string) => void;
}

const LANGUAGES: LanguageCode[] = ['en', 'bn', 'hi', 'es'];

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
      setActionMessage('You let 1 person go ahead of you.');
      window.setTimeout(() => setActionMessage(null), 3000);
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

  if (errorMessage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-slate-900">Queue not found</h1>
          <p className="mt-2 text-sm text-slate-600">{errorMessage}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 min-h-[44px] rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Enter another code
          </button>
        </div>
      </div>
    );
  }

  const isYourTurn = myTicket?.status === 'serving';
  const isUpNext = myTicket?.status === 'waiting' && (position?.peopleAhead ?? 99) === 0;
  const nowServingLabel =
    snapshot && snapshot.servingTickets.length > 0
      ? snapshot.servingTickets.map((tk) => `#${tk.number}`).join(', ')
      : '—';

  return (
    <div
      className={`min-h-screen transition-colors duration-300 ${
        isYourTurn ? 'bg-emerald-50' : 'bg-slate-50'
      } text-slate-900`}
    >
      {/* Compact Sticky Top App Bar (<= 10% mobile height) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="truncate font-display text-base font-bold text-slate-900">
              {snapshot?.name ?? 'QueueR'}
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{snapshot?.category ?? 'Live Queue'}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectionStatus === 'connected' ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
                {connectionStatus === 'connected' ? t.liveConnected : t.reconnecting}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="lang-select" className="sr-only">
              Language
            </label>
            <select
              id="lang-select"
              value={lang}
              onChange={(e) => setLang(e.target.value as LanguageCode)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
            >
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {TRANSLATIONS[code].langName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-label={soundEnabled ? t.soundOn : t.soundOff}
              className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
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

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        {/* Live Broadcast Banner */}
        {snapshot?.announcement && snapshot.status !== 'closed' && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
          >
            {snapshot.announcement.text}
          </div>
        )}

        {/* Paused Notice */}
        {snapshot?.status === 'paused' && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
          >
            {t.pausedBanner}
          </div>
        )}

        {/* Session Ended State */}
        {snapshot?.status === 'closed' || stationClosedBeforeJoin ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <h1 className="font-display text-2xl font-bold text-slate-900">{t.endedTitle}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{t.endedSubtitle}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 min-h-[46px] rounded-lg bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-800"
            >
              QueueR Home
            </button>
          </div>
        ) : joinError && !myTicket ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-red-200 bg-white p-8 text-center">
            <h1 className="font-display text-xl font-bold text-slate-900">Could not join line</h1>
            <p className="mt-2 text-sm text-red-700">{joinError}</p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => performJoin(false)}
                className="min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700"
              >
                Home
              </button>
            </div>
          </div>
        ) : !myTicket || joining ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <div className="font-display text-lg font-semibold text-slate-900">
              Issuing your live serial number…
            </div>
            <p className="mt-1 text-sm text-slate-500">Syncing with {snapshot?.name ?? 'station'}.</p>
          </div>
        ) : myTicket.status === 'completed' || myTicket.status === 'skipped' || myTicket.status === 'left' ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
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
                className="mt-6 inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {t.rejoinQueue}
              </button>
            )}
          </div>
        ) : (
          /* Active Waiting or Serving View — expands cleanly to 2 columns on desktop */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Primary Ticket Card */}
            <section
              aria-label="Your Live Ticket"
              className={`rounded-2xl border p-6 sm:p-8 lg:col-span-7 ${
                isYourTurn
                  ? 'border-emerald-300 bg-emerald-700 text-white'
                  : isUpNext
                    ? 'border-amber-300 bg-white text-slate-900'
                    : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <span
                  className={`text-sm font-semibold ${
                    isYourTurn ? 'text-emerald-100' : 'text-slate-500'
                  }`}
                >
                  {t.yourTicket}
                </span>
                <span
                  className={`text-xs font-medium ${
                    isYourTurn ? 'text-emerald-100' : 'text-slate-500'
                  }`}
                >
                  {isYourTurn
                    ? 'Active call'
                    : isUpNext
                      ? t.getReadyTitle
                      : t.waitingStatus}
                </span>
              </div>

              <div className="mt-4 flex items-baseline justify-between gap-4">
                <div
                  data-testid="customer-ticket-number"
                  className="font-mono text-7xl font-bold tracking-tight tabular-nums sm:text-8xl"
                >
                  #{myTicket.number}
                </div>
                {isYourTurn && myTicket.counter && (
                  <div className="text-right">
                    <div className="text-xs font-medium text-emerald-100">{t.proceedTo}</div>
                    <div
                      data-testid="customer-assigned-counter"
                      className="mt-0.5 font-display text-2xl font-bold text-white sm:text-3xl"
                    >
                      {myTicket.counter}
                    </div>
                  </div>
                )}
              </div>

              {isYourTurn ? (
                <div className="mt-6 space-y-4">
                  <div
                    data-testid="customer-turn-banner"
                    className="font-display text-2xl font-bold text-white"
                  >
                    {t.yourTurnTitle}
                  </div>
                  <p className="text-sm text-emerald-50">{t.yourTurnSubtitle}</p>
                  {myTicket.verification && (
                    <VerificationBadgeCard
                      badge={myTicket.verification}
                      counter={myTicket.counter}
                      label={t.liveVerification}
                    />
                  )}
                </div>
              ) : (
                <>
                  {isUpNext && (
                    <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
                      {t.getReadyTitle} — {t.getReadySubtitle}
                    </div>
                  )}

                  {/* Unboxed Tabular Live Metrics */}
                  <div className="mt-6 grid grid-cols-3 gap-4 border-t border-slate-200 pt-5">
                    <div>
                      <div className="text-xs text-slate-500">{t.nowServing}</div>
                      <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                        {nowServingLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">{t.peopleAhead}</div>
                      <div
                        data-testid="customer-people-ahead"
                        className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums"
                      >
                        {position?.peopleAhead ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">{t.estWait}</div>
                      <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                        ~{position?.estimatedWaitMinutes ?? 1} {t.min}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Verification Info + Customer Actions Panel */}
            <section className="space-y-5 lg:col-span-5">
              {/* Editable Desk Verification Info */}
              <form
                onSubmit={handleSaveInfo}
                className="rounded-2xl border border-slate-200 bg-white p-5"
              >
                <label
                  htmlFor="customer-info-input"
                  className="block text-sm font-semibold text-slate-900"
                >
                  {t.verificationHeading}
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  {snapshot?.promptLabel ?? 'Name or reason for visit'}
                </p>
                <input
                  id="customer-info-input"
                  type="text"
                  maxLength={140}
                  value={infoInput}
                  onChange={(e) => setInfoInput(e.target.value)}
                  placeholder={t.verificationPlaceholder}
                  className="mt-3 min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 focus:outline-none"
                />
                <div className="mt-3 flex items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={savingInfo}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingInfo ? 'Saving…' : t.saveInfo}
                  </button>
                  {infoSavedToast && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.savedInfo}
                    </span>
                  )}
                </div>
              </form>

              {/* Thumb-Friendly Customer Controls */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
                {actionMessage && (
                  <div
                    role="status"
                    className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-900"
                  >
                    {actionMessage}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  className={`flex min-h-[46px] w-full items-center justify-between rounded-xl border px-4 text-sm font-semibold transition-colors ${
                    notifyState === 'granted'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    {notifyState === 'granted' ? (
                      <BellRing className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Bell className="h-4 w-4" aria-hidden="true" />
                    )}
                    {notifyState === 'granted' ? t.notifyEnabled : t.notifyBtn}
                  </span>
                  <span className="text-xs font-normal text-slate-500">
                    {notifyState === 'granted' ? 'On' : 'Tap'}
                  </span>
                </button>

                {myTicket.status === 'waiting' && (
                  <button
                    type="button"
                    onClick={handleStepBack}
                    disabled={!position?.canStepBack || busyAction === 'step-back'}
                    className="flex min-h-[46px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ArrowDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      {t.stepBackBtn}
                    </span>
                    <span className="text-xs font-normal text-slate-500">Running late?</span>
                  </button>
                )}

                {!confirmLeave ? (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    {t.leaveQueueBtn}
                  </button>
                ) : (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3.5">
                    <div className="text-xs font-semibold text-red-900">
                      Release ticket #{myTicket.number}?
                    </div>
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={handleLeaveQueue}
                        disabled={busyAction === 'leave'}
                        className="min-h-[40px] flex-1 rounded-lg bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800"
                      >
                        Yes, Leave Line
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmLeave(false)}
                        className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                      >
                        Keep Spot
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* Organic Growth Footer */}
        <footer className="mt-10 border-t border-slate-200 pt-5 text-center text-xs text-slate-500">
          <span>{t.poweredBy}</span>
          <span aria-hidden="true" className="mx-2">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/create')}
            className="font-semibold text-blue-700 hover:underline"
          >
            {t.startYourOwn} →
          </button>
        </footer>
      </main>
    </div>
  );
}
