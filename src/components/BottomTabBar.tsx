import { LayoutDashboard, PlusCircle, QrCode, Ticket } from 'lucide-react';
import { getLastCustomerStationId, getRecentHostStations } from '../lib/api';

export type ActiveTabKey = 'join' | 'ticket' | 'host' | 'create';

interface BottomTabBarProps {
  activeTab: ActiveTabKey;
  onNavigate: (path: string) => void;
}

export function BottomTabBar({ activeTab, onNavigate }: BottomTabBarProps) {
  const lastCustomerStation = getLastCustomerStationId();
  const recentHostStation = getRecentHostStations()[0] ?? null;

  const tabs: Array<{
    key: ActiveTabKey;
    label: string;
    icon: typeof QrCode;
    onClick: () => void;
    hasBadge?: boolean;
  }> = [
    {
      key: 'join',
      label: 'Join',
      icon: QrCode,
      onClick: () => onNavigate('/'),
    },
    {
      key: 'ticket',
      label: 'My Ticket',
      icon: Ticket,
      hasBadge: Boolean(lastCustomerStation),
      onClick: () => {
        if (lastCustomerStation) {
          onNavigate(`/q/${lastCustomerStation}?manual=1`);
        } else {
          onNavigate('/');
        }
      },
    },
    {
      key: 'host',
      label: 'Host',
      icon: LayoutDashboard,
      hasBadge: Boolean(recentHostStation),
      onClick: () => {
        if (recentHostStation) {
          onNavigate(`/host/${recentHostStation}`);
        } else {
          onNavigate('/create');
        }
      },
    },
    {
      key: 'create',
      label: 'New Queue',
      icon: PlusCircle,
      onClick: () => onNavigate('/create'),
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md pb-safe md:hidden"
    >
      <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center px-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={tab.onClick}
              aria-current={isActive ? 'page' : undefined}
              className={`touch-press relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 h-0.5 w-7 rounded-full bg-blue-700"
                />
              )}
              <span className="relative">
                <Icon
                  className="h-[22px] w-[22px]"
                  strokeWidth={isActive ? 2.4 : 1.9}
                  aria-hidden="true"
                />
                {tab.hasBadge && !isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-blue-700 ring-2 ring-white"
                  />
                )}
              </span>
              <span
                className={`text-[11px] leading-none tracking-tight whitespace-nowrap ${
                  isActive ? 'font-semibold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
