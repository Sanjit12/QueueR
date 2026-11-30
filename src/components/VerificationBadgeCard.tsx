import { useEffect, useState } from 'react';
import { Anchor, Compass, Diamond, Shield, Sparkles, Sun } from 'lucide-react';
import type { VerificationBadge } from '../shared/types';

interface VerificationBadgeCardProps {
  badge: VerificationBadge;
  counter: string | null;
  compact?: boolean;
  label?: string;
}

function BadgeIcon({ name, className }: { name: VerificationBadge['symbolName']; className?: string }) {
  switch (name) {
    case 'Compass':
      return <Compass className={className} aria-hidden="true" />;
    case 'Shield':
      return <Shield className={className} aria-hidden="true" />;
    case 'Sun':
      return <Sun className={className} aria-hidden="true" />;
    case 'Anchor':
      return <Anchor className={className} aria-hidden="true" />;
    case 'Spark':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'Diamond':
      return <Diamond className={className} aria-hidden="true" />;
  }
}

export function VerificationBadgeCard({
  badge,
  counter,
  compact = false,
  label = 'Live Verification',
}: VerificationBadgeCardProps) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (compact) {
    return (
      <div className="inline-flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white"
          style={{ backgroundColor: badge.colorHex }}
        >
          <BadgeIcon name={badge.symbolName} className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold text-slate-900 tabular-nums">
            <span>{badge.code}</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span>{badge.colorName} {badge.symbolName}</span>
          </div>
          <div className="font-mono text-xs text-slate-500 tabular-nums">{clock}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-emerald-200 bg-white p-4 text-slate-900">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
          {clock}
        </span>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <div
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-white"
          style={{ backgroundColor: badge.colorHex }}
        >
          <BadgeIcon name={badge.symbolName} className="h-7 w-7" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-mono text-xl font-bold tracking-tight text-slate-900 tabular-nums">
            {badge.code}
          </div>
          <div className="mt-0.5 text-sm text-slate-600">
            {badge.colorName} {badge.symbolName}
            {counter ? ` · ${counter}` : ''}
          </div>
        </div>
      </div>
    </div>
  );
}
