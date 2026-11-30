import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Monitor, QrCode, ShieldCheck, Users } from 'lucide-react';
import { api, getRecentHostStations, saveHostAuth } from '../lib/api';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

interface LiveDemoInfo {
  id: string;
  joinCode: string;
  name: string;
  category: string;
  status: string;
  waitingCount: number;
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [demoInfo, setDemoInfo] = useState<LiveDemoInfo | null>(null);
  const [openingDemoHost, setOpeningDemoHost] = useState(false);
  const [recentStations, setRecentStations] = useState<string[]>([]);

  useEffect(() => {
    setRecentStations(getRecentHostStations());
    api
      .lookupStation('city-care')
      .then((data) => setDemoInfo(data))
      .catch(() => {});
  }, []);

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim();
    if (!cleaned) {
      setJoinError('Enter a 4-digit queue code (for example, 1024).');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const station = await api.lookupStation(cleaned);
      onNavigate(`/q/${station.id}?manual=1`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Queue code not found.');
    } finally {
      setJoining(false);
    }
  };

  const handleOpenDemoHost = async () => {
    setOpeningDemoHost(true);
    try {
      const res = await api.getDemoHostAccess();
      saveHostAuth({
        stationId: res.stationId,
        adminToken: res.adminToken,
        staffToken: res.staffToken,
      });
      onNavigate(`/host/${res.stationId}`);
    } catch {
      onNavigate('/create');
    } finally {
      setOpeningDemoHost(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            QueueR
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#join"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Join Queue
            </a>
            <a
              href="#demo"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Live Demo
            </a>
            <a
              href="#how-it-works"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#capabilities"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Features
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/create')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Start a Queue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Split */}
        <section id="join" className="mx-auto max-w-7xl px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            {/* Left Dominant Column */}
            <div className="flex flex-col justify-between lg:col-span-7">
              <div>
                <p className="text-sm font-medium text-blue-700">
                  Free · Zero login · Real-time QR waiting lines
                </p>
                <h1 className="mt-3 max-w-2xl font-display text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl [text-wrap:balance]">
                  Turn any waiting room into a calm, real-time queue.
                </h1>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
                  Service stations generate a QR code in seconds. Visitors scan to get a live
                  serial number, update verification details for the desk, and get alerted the
                  moment their turn arrives. When the session ends, all customer data is permanently
                  wiped.
                </p>

                {/* Primary Join-by-Code + Host Launcher */}
                <div className="mt-8 max-w-xl rounded-2xl border border-slate-200 bg-white p-5">
                  <form onSubmit={handleJoinSubmit} noValidate>
                    <label
                      htmlFor="join-code-input"
                      className="block text-sm font-semibold text-slate-900"
                    >
                      Have a 4-digit queue code?
                    </label>
                    <div className="mt-2.5 flex flex-col gap-3 sm:flex-row">
                      <input
                        id="join-code-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={24}
                        value={joinCode}
                        onChange={(e) => {
                          setJoinCode(e.target.value);
                          if (joinError) setJoinError(null);
                        }}
                        placeholder="Enter 4-digit code (try 1024)"
                        className="min-h-[48px] flex-1 rounded-lg border border-slate-300 bg-white px-4 font-mono text-base font-medium tracking-wider text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={joining}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {joining ? 'Checking…' : 'Join Queue'}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    {joinError && (
                      <p role="alert" className="mt-2 text-sm font-medium text-red-700">
                        {joinError}
                      </p>
                    )}
                  </form>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm">
                    <span className="text-slate-500">Running a clinic, store, or service desk?</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('/create')}
                      className="font-semibold text-blue-700 underline-offset-4 hover:underline whitespace-nowrap"
                    >
                      Create your station QR →
                    </button>
                  </div>
                </div>
              </div>

              {recentStations.length > 0 && (
                <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-slate-600">
                  <span className="font-medium text-slate-500">Recent host stations:</span>
                  {recentStations.map((sid) => (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => onNavigate(`/host/${sid}`)}
                      className="font-mono text-xs font-semibold text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-blue-700"
                    >
                      {sid}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right Interactive Live Sandbox Station Card */}
            <div id="demo" className="lg:col-span-5">
              <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>Live Interactive Station</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      Code {demoInfo?.joinCode ?? '1024'}
                    </span>
                  </div>

                  <h2 className="mt-2 font-display text-2xl font-bold text-slate-900">
                    {demoInfo?.name ?? 'City Care Clinic'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {demoInfo?.category ?? 'Clinic'} ·{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {demoInfo?.waitingCount ?? 2} waiting
                    </span>{' '}
                    · Multi-counter rooms
                  </p>

                  <div className="mt-6 divide-y divide-slate-100 border-y border-slate-200">
                    <div className="flex items-center justify-between py-3.5 text-sm">
                      <span className="text-slate-600">Host &amp; Counter Console</span>
                      <span className="text-xs font-medium text-slate-500">Call next · Walk-ins</span>
                    </div>
                    <div className="flex items-center justify-between py-3.5 text-sm">
                      <span className="text-slate-600">Customer Mobile Ticket</span>
                      <span className="text-xs font-medium text-slate-500">Live serial · Verification</span>
                    </div>
                    <div className="flex items-center justify-between py-3.5 text-sm">
                      <span className="text-slate-600">Waiting Room TV Display</span>
                      <span className="text-xs font-medium text-slate-500">Voice alerts · QR board</span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 space-y-2.5">
                  <button
                    type="button"
                    onClick={handleOpenDemoHost}
                    disabled={openingDemoHost}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                  >
                    {openingDemoHost ? 'Opening Host Console…' : 'Open Live Host Dashboard'}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('/q/city-care?manual=1')}
                      className="flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                    >
                      Join as Visitor
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/display/city-care')}
                      className="flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                    >
                      Open TV Display
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-t border-slate-200 bg-white py-16">
          <div className="mx-auto max-w-7xl px-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              How QueueR works in 30 seconds
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Built for zero friction at real-world service counters—no accounts, no app installs,
              and no leftover personal data.
            </p>

            <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3">
              <div className="border-t border-slate-200 pt-5">
                <div className="font-mono text-sm font-semibold text-blue-700">01</div>
                <h3 className="mt-2 font-display text-lg font-semibold text-slate-900">
                  Start a Station &amp; Share QR
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Name your counter, choose a reusable wall QR (with optional PIN) or a one-time
                  session, and print or display your QR code alongside a 4-digit fallback code.
                </p>
              </div>

              <div className="border-t border-slate-200 pt-5">
                <div className="font-mono text-sm font-semibold text-blue-700">02</div>
                <h3 className="mt-2 font-display text-lg font-semibold text-slate-900">
                  Visitors Scan &amp; Verify
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Customers receive an instant serial number persisted in their browser. They can
                  edit their verification note for the desk, step back a spot, or leave anytime.
                </p>
              </div>

              <div className="border-t border-slate-200 pt-5">
                <div className="font-mono text-sm font-semibold text-blue-700">03</div>
                <h3 className="mt-2 font-display text-lg font-semibold text-slate-900">
                  Advance Live &amp; Wipe Clean
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Tap Call Next to notify the next person via WebSockets, audio chime, and a
                  matching anti-fake badge. End the session at closing to wipe every ticket
                  immediately.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Key Real-World Capabilities */}
        <section id="capabilities" className="border-t border-slate-200 bg-slate-50 py-16">
          <div className="mx-auto max-w-7xl px-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Designed for real waiting rooms
            </h2>
            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <QrCode className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Reusable Wall QR + PIN
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Tape one printed QR to your desk forever. Reopen fresh at #1 every morning using
                  your PIN, and wipe customer data every night.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <Users className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Walk-Ins &amp; Multi-Counter
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Insert non-smartphone walk-ins or urgent priority cases, and route one shared
                  waiting line across multiple service counters.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <ShieldCheck className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Anti-Fake Live Badge
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Called tickets display a live ticking clock and matching color-symbol code on
                  both host and customer screens to stop fake screenshots.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <Monitor className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  TV Mode &amp; Voice Calls
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Open the dedicated dark waiting-room board on any tablet or monitor with built-in
                  browser voice announcements and zero personal data exposure.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 text-sm text-slate-500 sm:flex-row">
          <div>QueueR · Free real-time virtual queues without accounts</div>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onNavigate('/create')}
              className="font-medium text-slate-700 hover:text-slate-900"
            >
              Start a Queue
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/display/city-care')}
              className="font-medium text-slate-700 hover:text-slate-900"
            >
              Demo TV Display
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
