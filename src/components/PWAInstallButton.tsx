import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';
import { BottomSheet } from './BottomSheet';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`touch-press inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 font-semibold text-blue-800 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0 ${
          compact ? 'px-3 text-xs' : 'px-4 text-sm'
        }`}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Install App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`touch-press inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 ${
          compact ? 'px-3 text-xs' : 'px-4 text-sm'
        }`}
      >
        <Smartphone className="h-4 w-4 text-blue-700" aria-hidden="true" />
        {isIOS ? 'Install on iOS' : 'Add to Home'}
      </button>

      <BottomSheet
        open={showGuide}
        onClose={() => setShowGuide(false)}
        title="Install QueueR on Your Phone"
        subtitle="Use QueueR like a native app on iPhone and Android—zero app store download."
      >
        <div className="space-y-4 text-sm text-slate-700">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="font-semibold text-slate-900">iPhone &amp; iPad (Safari)</div>
            <ol className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-700">1.</span>
                <span>
                  Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-slate-800" />{' '}
                  <strong>Share</strong> button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-700">2.</span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-700">3.</span>
                <span>Tap <strong>Add</strong> to launch QueueR full-screen anytime.</span>
              </li>
            </ol>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="font-semibold text-slate-900">Android (Chrome)</div>
            <ol className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-700">1.</span>
                <span>Tap the menu button (<strong>⋮</strong>) in the top-right corner of Chrome.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-700">2.</span>
                <span>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </span>
              </li>
            </ol>
          </div>

          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="touch-press min-h-[48px] w-full rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Got it
          </button>
        </div>
      </BottomSheet>
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-14 right-4 left-4 z-50 mx-auto flex max-w-md items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Offline — will reconnect automatically when signal returns.</span>
    </div>
  );
}
