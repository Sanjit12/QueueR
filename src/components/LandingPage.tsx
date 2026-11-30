import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ChevronRight,
  LayoutDashboard,
  Monitor,
  Plus,
  QrCode,
  ShieldCheck,
  Ticket,
  Users,
} from 'lucide-react';
import {
  api,
  getLastCustomerStationId,
  getRecentHostStations,
  saveHostAuth,
} from '../lib/api';
import { BottomTabBar } from './BottomTabBar';
import { CodeDigitInput } from './CodeDigitInput';
import { PWAInstallButton } from './PWAInstallButton';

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
  const [activeTicketStation, setActiveTicketStation] = useState<string | null>(null);

  useEffect(() => {
    setRecentStations(getRecentHostStations());
    setActiveTicketStation(getLastCustomerStationId());
    api
      .lookupStation('city-care')
      .then((data) => setDemoInfo(data))
      .catch(() => {});
  }, []);

  const lookupAndJoin = async (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (cleaned.length < 4) {
      setJoinError('Enter all 4 digits of the queue code (or tap Demo 1024).');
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

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    lookupAndJoin(joinCode);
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
    <div className="min-h-screen bg-slate-50 pb-24 text-slate-900 md:pb-0">
      {/* Mobile Native App Top Bar (52px) + Desktop 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/92 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-[52px] max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 md:h-16">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 md:text-xl"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-700 text-white">
              <QrCode className="h-4 w-4" aria-hidden="true" />
            </span>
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

          <div className="flex items-center gap-2 shrink-0">
            <div className="md:hidden">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/create')}
              className="touch-press hidden md:inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Start a Queue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Active Pass / Station Resume Strip on Device */}
        {(activeTicketStation || recentStations.length > 0) && (
          <section className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
            <div className="flex flex-wrap gap-2.5">
              {activeTicketStation && (
                <button
                  type="button"
                  onClick={() => onNavigate(`/q/${activeTicketStation}?manual=1`)}
                  className="touch-press flex min-h-[48px] flex-1 items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-left sm:flex-none"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                      <Ticket className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-emerald-900">
                        Resume Your Live Ticket
                      </div>
                      <div className="font-mono text-xs text-emerald-700">
                        {activeTicketStation}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                </button>
              )}

              {recentStations[0] && (
                <button
                  type="button"
                  onClick={() => onNavigate(`/host/${recentStations[0]}`)}
                  className="touch-press flex min-h-[48px] flex-1 items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-left sm:flex-none"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                      <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Resume Host Console
                      </div>
                      <div className="font-mono text-xs text-slate-500">{recentStations[0]}</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        )}

        {/* Mobile-First App Hero + Full 1440px Desktop 2-Column Split */}
        <section id="join" className="mx-auto max-w-7xl px-4 pt-6 pb-12 sm:px-6 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12 lg:gap-10">
            {/* Left Primary Action Column */}
            <div className="flex flex-col justify-between lg:col-span-7">
              <div>
                <p className="text-xs font-semibold text-blue-700 sm:text-sm">
                  Free · Zero login · Works on iOS, Android &amp; Desktop
                </p>
                <h1 className="mt-2 max-w-2xl font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl [text-wrap:balance]">
                  Skip the crowded waiting room.
                </h1>
                <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-600 sm:mt-3.5 sm:text-base">
                  Enter a 4-digit code or scan any QueueR station QR to get your live serial
                  number. No signup, no app download, and all customer details wipe when the session
                  ends.
                </p>

                {/* Native-Feel 4-Digit OTP Join Card */}
                <div className="mt-5 max-w-xl rounded-3xl border border-slate-200 bg-white p-5 sm:mt-7 sm:p-6">
                  <form onSubmit={handleJoinSubmit} noValidate>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        Join a Live Queue
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setJoinCode('1024');
                          setJoinError(null);
                        }}
                        className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
                      >
                        Fill demo: 1024
                      </button>
                    </div>

                    <div className="mt-3.5">
                      <CodeDigitInput
                        value={joinCode}
                        onChange={(val) => {
                          setJoinCode(val);
                          if (joinError) setJoinError(null);
                        }}
                        disabled={joining}
                      />
                    </div>

                    {joinError && (
                      <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                        {joinError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={joining}
                      className="touch-press mt-4 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                    >
                      {joining ? 'Checking station…' : 'Join Queue'}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </form>
                </div>

                {/* 2-Up Native Quick Action Tiles */}
                <div className="mt-4 grid max-w-xl grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('/create')}
                    className="touch-press flex min-h-[84px] flex-col justify-between rounded-2xl bg-blue-700 p-4 text-left text-white hover:bg-blue-800"
                  >
                    <Plus className="h-5 w-5 text-blue-100" aria-hidden="true" />
                    <div>
                      <div className="font-display text-sm font-bold">Start a Queue</div>
                      <div className="mt-0.5 text-xs text-blue-100">Create QR in 10s</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenDemoHost}
                    disabled={openingDemoHost}
                    className="touch-press flex min-h-[84px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left text-slate-900 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <LayoutDashboard className="h-5 w-5 text-blue-700" aria-hidden="true" />
                    <div>
                      <div className="font-display text-sm font-bold">
                        {openingDemoHost ? 'Opening…' : 'Try Host Console'}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">Live clinic sandbox</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Interactive Live Station Card */}
            <div id="demo" className="lg:col-span-5">
              <div className="flex h-full flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>Live Interactive Demo</span>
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

                  <div className="mt-5 divide-y divide-slate-100 border-y border-slate-200">
                    <button
                      type="button"
                      onClick={handleOpenDemoHost}
                      disabled={openingDemoHost}
                      className="touch-press flex min-h-[58px] w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                          <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Host &amp; Counter Console
                          </div>
                          <div className="text-xs text-slate-500">
                            Call next · Walk-ins · Broadcasts
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onNavigate('/q/city-care?manual=1')}
                      className="touch-press flex min-h-[58px] w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                          <Ticket className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Customer Mobile Pass
                          </div>
                          <div className="text-xs text-slate-500">
                            Live serial · Anti-fake badge
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onNavigate('/display/city-care')}
                      className="touch-press flex min-h-[58px] w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
                          <Monitor className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Waiting Room TV Display
                          </div>
                          <div className="text-xs text-slate-500">
                            Voice announcements · QR board
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={handleOpenDemoHost}
                    disabled={openingDemoHost}
                    className="touch-press flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                  >
                    {openingDemoHost ? 'Opening…' : 'Open Live Host Dashboard'}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <div className="hidden md:block">
                    <PWAInstallButton />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-t border-slate-200 bg-white py-12 sm:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              How QueueR works in 30 seconds
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
              Designed for one-handed phone use at clinics, pharmacies, salons, and stores.
            </p>

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3 md:gap-8">
              <div className="border-t border-slate-200 pt-4">
                <div className="font-mono text-sm font-semibold text-blue-700">01</div>
                <h3 className="mt-1.5 font-display text-lg font-semibold text-slate-900">
                  Start a Station &amp; Share QR
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Pick a reusable wall QR (with optional PIN) or a one-time session, and print or
                  show your QR code with a 4-digit fallback code.
                </p>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="font-mono text-sm font-semibold text-blue-700">02</div>
                <h3 className="mt-1.5 font-display text-lg font-semibold text-slate-900">
                  Visitors Get a Digital Pass
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Scanning issues a live ticket saved on their phone. Visitors can update their
                  verification note, step back 1 spot, or leave anytime.
                </p>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="font-mono text-sm font-semibold text-blue-700">03</div>
                <h3 className="mt-1.5 font-display text-lg font-semibold text-slate-900">
                  Call Next &amp; Wipe Clean
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Advance the queue with instant WebSocket alerts, sound chimes, and an anti-fake
                  live badge. End session to wipe all personal data.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Key Real-World Capabilities */}
        <section id="capabilities" className="border-t border-slate-200 bg-slate-50 py-12 sm:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Built for real waiting rooms
            </h2>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <QrCode className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Reusable Wall QR + PIN
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Tape one printed QR to your desk forever. Reopen fresh at #1 every morning with
                  your PIN, and wipe visitor data every night.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <Users className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Walk-Ins &amp; Multi-Counter
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Add non-smartphone walk-ins or urgent priority cases, and route one shared line
                  across multiple desks or clinic rooms.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <ShieldCheck className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Anti-Fake Live Badge
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Called passes show a live ticking clock and matching color-symbol code on host
                  and customer phones to stop fake screenshots.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <Monitor className="h-5 w-5 text-blue-700" aria-hidden="true" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  TV Mode &amp; Voice Calls
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Put the dark waiting-room board on any tablet or TV with built-in voice calls and
                  zero personal customer names displayed.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="hidden border-t border-slate-200 bg-white py-8 md:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 text-sm text-slate-500">
          <div>QueueR · Free real-time virtual queues for iOS, Android &amp; web</div>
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

      <BottomTabBar activeTab="join" onNavigate={onNavigate} />
    </div>
  );
}
