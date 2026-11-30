import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react';
import { api, saveHostAuth } from '../lib/api';
import type { StationCategory } from '../shared/types';

interface CreateStationPageProps {
  onNavigate: (path: string) => void;
}

const CATEGORIES: StationCategory[] = [
  'Clinic',
  'Service Counter',
  'Store',
  'Salon',
  'Office',
];

const DEFAULT_PROMPTS: Record<StationCategory, string> = {
  Clinic: 'Patient name & reason for visit',
  'Service Counter': 'Full name & service request',
  Store: 'Name & order or item reference',
  Salon: 'Name & preferred service',
  Office: 'Visitor name & appointment purpose',
};

const DEFAULT_COUNTERS: Record<StationCategory, string[]> = {
  Clinic: ['Room 1'],
  'Service Counter': ['Counter 1'],
  Store: ['Desk 1'],
  Salon: ['Chair 1'],
  Office: ['Window 1'],
};

function NativeSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
        checked ? 'bg-blue-700' : 'bg-slate-300'
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-6 w-6 rounded-full bg-white shadow-xs transition-transform duration-150 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function CreateStationPage({ onNavigate }: CreateStationPageProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<StationCategory>('Clinic');
  const [promptLabel, setPromptLabel] = useState(DEFAULT_PROMPTS.Clinic);
  const [reusable, setReusable] = useState(true);
  const [pin, setPin] = useState('');
  const [counters, setCounters] = useState<string[]>(['Counter 1']);
  const [newCounter, setNewCounter] = useState('');
  const [rotatingQrEnabled, setRotatingQrEnabled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCategoryChange = (nextCat: StationCategory) => {
    setCategory(nextCat);
    if (Object.values(DEFAULT_PROMPTS).includes(promptLabel)) {
      setPromptLabel(DEFAULT_PROMPTS[nextCat]);
    }
    const allDefaults = Object.values(DEFAULT_COUNTERS).flat().concat(['Counter 1']);
    if (counters.length === 1 && allDefaults.includes(counters[0])) {
      setCounters(DEFAULT_COUNTERS[nextCat]);
    }
  };

  const handleAddCounter = () => {
    const trimmed = newCounter.trim();
    if (!trimmed) return;
    if (counters.length >= 8) return;
    if (!counters.includes(trimmed)) {
      setCounters([...counters, trimmed]);
    }
    setNewCounter('');
  };

  const handleRemoveCounter = (target: string) => {
    if (counters.length <= 1) return;
    setCounters(counters.filter((c) => c !== target));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Please enter a station or business name (at least 2 characters).');
      return;
    }
    const trimmedPin = pin.trim();
    if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
      setError('PIN must be 4 to 6 digits (numbers only).');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.createStation({
        name: trimmedName,
        category,
        promptLabel: promptLabel.trim() || DEFAULT_PROMPTS[category],
        reusable,
        pin: trimmedPin || undefined,
        counters,
        rotatingQrEnabled,
      });

      saveHostAuth({
        stationId: res.stationId,
        adminToken: res.adminToken,
        staffToken: res.staffToken,
      });
      onNavigate(`/host/${res.stationId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create queue session.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-28 text-slate-900 md:pb-12">
      {/* Compact Native Mobile App Top Bar (52px) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/92 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-[52px] max-w-3xl items-center justify-between gap-3 px-4 sm:px-6 md:h-16">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Back to home"
            className="touch-press inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </button>
          <span className="font-display text-base font-bold text-slate-900">New Queue Station</span>
          <span className="w-14 text-right text-xs font-medium text-slate-400">Free</span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
        <div className="mb-5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Set up your counter
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Instant QR code and 4-digit join code—ready in seconds with zero login.
          </p>
        </div>

        <form id="create-station-form" onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Card 1: Station Identity */}
          <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
            <div>
              <label htmlFor="station-name" className="block text-sm font-semibold text-slate-900">
                Station or Business Name
              </label>
              <input
                id="station-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g., Metro Dental Clinic"
                className="mt-2 min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:ring-4 focus:ring-blue-700/15 focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <span className="block text-sm font-semibold text-slate-900">Station Type</span>
              <div
                className="mt-2.5 flex gap-2 overflow-x-auto pb-1"
                role="group"
                aria-label="Station Type"
              >
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleCategoryChange(cat)}
                    className={`touch-press min-h-[42px] shrink-0 rounded-xl border px-4 text-sm font-semibold transition-colors whitespace-nowrap ${
                      category === cat
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="prompt-label" className="block text-sm font-semibold text-slate-900">
                Customer Verification Prompt
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                Shown on visitors&apos; phones so they can share details for desk verification.
              </p>
              <input
                id="prompt-label"
                type="text"
                maxLength={100}
                value={promptLabel}
                onChange={(e) => setPromptLabel(e.target.value)}
                className="mt-2 min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Card 2: Service Counters / Rooms */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
            <label
              htmlFor="new-counter-input"
              className="block text-sm font-semibold text-slate-900"
            >
              Service Counters or Rooms
            </label>
            <p className="mt-0.5 text-xs text-slate-500">
              One shared waiting line can feed multiple desks or rooms.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {counters.map((counter) => (
                <div
                  key={counter}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-semibold text-slate-800"
                >
                  <span>{counter}</span>
                  {counters.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCounter(counter)}
                      aria-label={`Remove ${counter}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                id="new-counter-input"
                type="text"
                maxLength={30}
                value={newCounter}
                onChange={(e) => setNewCounter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCounter();
                  }
                }}
                placeholder="Add another desk (e.g., Room 2)"
                className="min-h-[46px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddCounter}
                className="touch-press inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Desk
              </button>
            </div>
          </div>

          {/* Card 3: Native iOS/Android Switch Settings */}
          <div className="divide-y divide-slate-100 rounded-3xl border border-slate-200 bg-white px-5 sm:px-6">
            <div className="flex items-center justify-between gap-4 py-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">Reusable Wall QR</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  Keep the same printed QR every day. End session nightly to wipe customer data,
                  then reopen fresh at #1.
                </p>
              </div>
              <NativeSwitch
                checked={reusable}
                onChange={setReusable}
                label="Reusable Wall QR"
              />
            </div>

            <div className="flex items-center justify-between gap-4 py-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">60-Second Rotating QR</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  For tablet or TV displays—rotates the scan link every minute to prevent remote
                  photo sharing.
                </p>
              </div>
              <NativeSwitch
                checked={rotatingQrEnabled}
                onChange={setRotatingQrEnabled}
                label="Enable 60-second rotating QR"
              />
            </div>

            <div className="py-4">
              <label htmlFor="station-pin" className="block text-sm font-semibold text-slate-900">
                Host Recovery PIN (Optional)
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                4–6 digits so you can unlock this station from any phone or computer without an
                account.
              </p>
              <input
                id="station-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g., 4321"
                className="mt-2.5 min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 font-mono text-base tracking-widest text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none sm:max-w-xs"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
            >
              {error}
            </div>
          )}

          {/* Desktop Submit Row */}
          <div className="hidden items-center justify-end gap-3 pt-2 md:flex">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="touch-press inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? 'Creating Station…' : 'Create Queue & Generate QR'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </main>

      {/* Mobile Sticky Bottom Primary CTA (stays within 15% sticky height cap: 52px + 72px = 124px / 844px = 14.6%) */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 px-4 py-3 backdrop-blur-md pb-safe md:hidden">
        <button
          type="submit"
          form="create-station-form"
          disabled={submitting}
          className="touch-press flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
        >
          {submitting ? 'Creating Station…' : 'Create Queue & Generate QR'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
