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
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
            <span aria-hidden="true" className="text-slate-300">/</span>
            <span className="font-display text-lg font-bold text-slate-900 whitespace-nowrap">
              QueueR
            </span>
          </div>
          <span className="text-xs font-medium text-slate-500">Zero signup required</span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Start a new queue station
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Configure your service desk in seconds. Your QR code and 4-digit join code are generated
            immediately.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8"
        >
          {/* Station Name */}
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
              placeholder="e.g., Metro Dental Clinic — Reception"
              className="mt-2 min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 focus:outline-none"
            />
          </div>

          {/* Category Selector */}
          <div>
            <span className="block text-sm font-semibold text-slate-900">Station Type</span>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Station Type">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`min-h-[40px] rounded-lg border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    category === cat
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Customer Verification Prompt */}
          <div>
            <label htmlFor="prompt-label" className="block text-sm font-semibold text-slate-900">
              Customer Verification Prompt
            </label>
            <p className="mt-0.5 text-xs text-slate-500">
              What should visitors optionally share so your desk can verify them?
            </p>
            <input
              id="prompt-label"
              type="text"
              maxLength={100}
              value={promptLabel}
              onChange={(e) => setPromptLabel(e.target.value)}
              className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 focus:outline-none"
            />
          </div>

          {/* Counters / Rooms */}
          <div>
            <label htmlFor="new-counter-input" className="block text-sm font-semibold text-slate-900">
              Service Counters or Rooms
            </label>
            <p className="mt-0.5 text-xs text-slate-500">
              Add multiple desks if one shared line feeds several staff members.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {counters.map((counter) => (
                <div
                  key={counter}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-800"
                >
                  <span>{counter}</span>
                  {counters.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCounter(counter)}
                      aria-label={`Remove ${counter}`}
                      className="text-slate-400 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex gap-2">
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
                className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddCounter}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Desk
              </button>
            </div>
          </div>

          {/* Session Mode: Reusable Wall QR vs One-Time */}
          <div className="border-t border-slate-200 pt-6">
            <span className="block text-sm font-semibold text-slate-900">QR Persistence Mode</span>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setReusable(true)}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  reusable
                    ? 'border-blue-700 bg-blue-50/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900">
                  Reusable Wall QR (Recommended)
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Keep one permanent printed QR code on your wall. End session nightly to wipe all
                  visitor data, and reopen fresh at #1 next day.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setReusable(false)}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  !reusable
                    ? 'border-blue-700 bg-blue-50/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900">One-Time Session</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Ephemeral pop-up queue for a single event or day. Everything closes permanently
                  when you end the session.
                </p>
              </button>
            </div>
          </div>

          {/* Optional PIN & Rotating QR */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <label htmlFor="station-pin" className="block text-sm font-semibold text-slate-900">
                Host Recovery PIN (Optional)
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                4–6 digits to reopen or manage this station from another device without signing up.
              </p>
              <input
                id="station-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g., 4321"
                className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-4 font-mono text-sm tracking-widest text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Anti-Share Rotating QR (Screen Mode)
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Rotate the QR link every 60 seconds when displayed on a tablet or TV so remote
                  photos cannot join from home.
                </p>
              </div>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={rotatingQrEnabled}
                  onChange={(e) => setRotatingQrEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                Enable 60-second rotating QR
              </label>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-6">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[46px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-blue-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? 'Creating Station…' : 'Create Queue & Generate QR'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
