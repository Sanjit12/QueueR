import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Volume2, VolumeX } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { playTurnChime, speakAnnouncement } from '../lib/sound';
import { useStationSocket } from '../lib/useStationSocket';
import { formatDurationCompact } from '../shared/queueLogic';

interface DisplayViewProps {
  stationId: string;
  onNavigate: (path: string) => void;
}

export function DisplayView({ stationId, onNavigate }: DisplayViewProps) {
  const { snapshot, connectionStatus, errorMessage } = useStationSocket({
    stationId,
    role: 'display',
    enabled: true,
  });

  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const lastAnnouncedKeyRef = useRef<string>('');

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Announce newly called tickets via Web Speech API when voice alerts are toggled on
  useEffect(() => {
    if (!snapshot || !voiceEnabled) return;
    const latestServing = [...snapshot.servingTickets].sort(
      (a, b) => (b.calledAt ?? 0) - (a.calledAt ?? 0)
    )[0];
    if (!latestServing || !latestServing.calledAt) return;

    const callKey = `${latestServing.id}:${latestServing.calledAt}`;
    if (lastAnnouncedKeyRef.current && lastAnnouncedKeyRef.current !== callKey) {
      playTurnChime(false);
      speakAnnouncement(
        `Ticket number ${latestServing.number}, please proceed to ${latestServing.counter ?? 'the counter'}.`
      );
    }
    lastAnnouncedKeyRef.current = callKey;
  }, [snapshot, voiceEnabled]);

  const waitingUpNext = useMemo(
    () => (snapshot ? snapshot.tickets.filter((t) => t.status === 'waiting').slice(0, 6) : []),
    [snapshot]
  );

  const joinUrl = useMemo(() => {
    if (!snapshot) return '';
    const base = `${window.location.origin}/q/${snapshot.id}`;
    if (snapshot.rotatingQrEnabled && snapshot.currentQrToken) {
      return `${base}?qr=${encodeURIComponent(snapshot.currentQrToken)}`;
    }
    return base;
  }, [snapshot]);

  if (errorMessage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090D16] px-6 text-slate-100">
        <div className="text-center">
          <h1 className="font-display text-2xl font-bold">Display Unavailable</h1>
          <p className="mt-2 text-sm text-slate-400">{errorMessage}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-slate-900"
          >
            Back to QueueR
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#090D16] text-slate-100">
      {/* Top Board Bar */}
      <header className="flex items-center justify-between gap-6 border-b border-slate-800 px-6 py-4 sm:px-10">
        <div className="flex min-w-0 items-center gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Exit TV Display"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-bold tracking-tight text-white">
              {snapshot?.name ?? 'QueueR Waiting Room Display'}
            </h1>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>{snapshot?.category ?? 'Live Display'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {connectionStatus === 'connected' ? 'Live sync' : 'Reconnecting…'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !voiceEnabled;
              setVoiceEnabled(next);
              if (next) {
                speakAnnouncement('Voice announcements enabled.');
              }
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              voiceEnabled
                ? 'border-emerald-500/60 bg-emerald-950/60 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {voiceEnabled ? (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
            {voiceEnabled ? 'Voice Calls On' : 'Enable Voice Calls'}
          </button>
          <div className="font-mono text-2xl font-semibold text-white tabular-nums">{clock}</div>
        </div>
      </header>

      {/* Main Waiting Room Board */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-8 px-6 py-8 sm:px-10 lg:grid-cols-12">
        {/* Left 8 cols: NOW SERVING + UP NEXT */}
        <section className="flex flex-col justify-between gap-8 lg:col-span-8">
          {snapshot?.status === 'closed' ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center">
              <h2 className="font-display text-4xl font-bold text-white">
                Queue Currently Closed
              </h2>
              <p className="mt-3 text-lg text-slate-400">
                Please check back during operating hours.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-1 flex-col">
                <div className="text-sm font-semibold tracking-wide text-emerald-400">
                  Now Serving
                </div>
                <div className="mt-4 grid flex-1 grid-cols-1 gap-5 sm:grid-cols-2">
                  {(snapshot?.counters ?? ['Counter 1']).map((counter) => {
                    const serving = snapshot?.servingTickets.find((t) => t.counter === counter);
                    return (
                      <div
                        key={counter}
                        className={`flex min-h-[260px] flex-col justify-between rounded-2xl border p-8 ${
                          serving
                            ? 'border-emerald-500/40 bg-slate-900'
                            : 'border-slate-800 bg-slate-900/50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-base font-medium text-slate-300">
                          <span>{counter}</span>
                          {serving?.verification && (
                            <span className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                              {serving.verification.code}
                            </span>
                          )}
                        </div>
                        <div
                          data-testid={`display-serving-${counter}`}
                          className={`my-4 font-mono text-8xl font-bold tracking-tight tabular-nums xl:text-9xl ${
                            serving ? 'text-white' : 'text-slate-700'
                          }`}
                        >
                          {serving ? `#${serving.number}` : '—'}
                        </div>
                        <div className="text-xs font-medium text-slate-400">
                          {serving
                            ? 'Please proceed to this desk now'
                            : 'Counter available for next call'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Up Next Strip */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-300">Up Next</span>
                  <span className="font-mono text-sm text-slate-400 tabular-nums">
                    {snapshot?.waitingCount ?? 0} waiting · Avg serve{' '}
                    {formatDurationCompact(snapshot?.avgServeSeconds ?? 180)}
                  </span>
                </div>
                {waitingUpNext.length === 0 ? (
                  <p className="mt-4 text-base text-slate-500">
                    No waiting tickets — scan the QR code to be next.
                  </p>
                ) : (
                  <div className="mt-4 flex flex-wrap gap-3">
                    {waitingUpNext.map((tk) => (
                      <div
                        key={tk.id}
                        className="rounded-xl border border-slate-700 bg-slate-800/80 px-5 py-3 font-mono text-3xl font-bold text-slate-100 tabular-nums"
                      >
                        #{tk.number}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* Right 4 cols: Giant QR Code + 4-Digit Code */}
        <aside className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center lg:col-span-4">
          <div>
            <div className="font-display text-2xl font-bold text-white">Scan to Join Queue</div>
            <p className="mt-1.5 text-sm text-slate-400">
              No app download or login needed. Get notified live on your phone.
            </p>

            <div className="mx-auto mt-6 inline-flex rounded-2xl bg-white p-5">
              {joinUrl && <QRCodeSVG value={joinUrl} size={220} level="M" />}
            </div>
          </div>

          <div className="mt-6 border-t border-slate-800 pt-6">
            <div className="text-xs font-medium text-slate-400">Or enter 4-digit join code</div>
            <div
              data-testid="display-join-code"
              className="mt-1 font-mono text-5xl font-bold tracking-[0.2em] text-white tabular-nums"
            >
              {snapshot?.joinCode ?? '----'}
            </div>
          </div>
        </aside>
      </main>

      {/* Bottom Broadcast Bar when Host Sends Announcement */}
      {snapshot?.announcement && snapshot.status !== 'closed' && (
        <div
          role="status"
          className="border-t border-amber-500/40 bg-amber-950/80 px-6 py-4 text-center text-lg font-semibold text-amber-100"
        >
          {snapshot.announcement.text}
        </div>
      )}
    </div>
  );
}
