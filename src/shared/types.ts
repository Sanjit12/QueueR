export type StationStatus = 'active' | 'paused' | 'closed';

export type TicketStatus = 'waiting' | 'serving' | 'completed' | 'skipped' | 'left';

export type StationCategory =
  | 'Clinic'
  | 'Service Counter'
  | 'Store'
  | 'Salon'
  | 'Office';

export type LanguageCode = 'en' | 'bn' | 'hi' | 'es';

export interface VerificationBadge {
  colorName: 'Emerald' | 'Cobalt' | 'Amber' | 'Teal' | 'Indigo' | 'Rose';
  colorHex: string;
  symbolName: 'Compass' | 'Shield' | 'Sun' | 'Anchor' | 'Spark' | 'Diamond';
  code: string;
}

export interface Ticket {
  id: string;
  number: number;
  info: string;
  status: TicketStatus;
  priority: boolean;
  isWalkIn: boolean;
  counter: string | null;
  joinedAt: number;
  calledAt: number | null;
  completedAt: number | null;
  verification: VerificationBadge | null;
}

export interface ServerTicket extends Ticket {
  ownerToken: string | null;
}

export interface Announcement {
  text: string;
  updatedAt: number;
}

export interface SessionStats {
  totalJoined: number;
  totalServed: number;
  totalSkipped: number;
  totalLeft: number;
  hourlyCounts: Record<number, number>;
}

export interface EndSessionSummary {
  stationId: string;
  stationName: string;
  sessionDurationMinutes: number;
  totalServed: number;
  totalSkipped: number;
  totalLeft: number;
  avgServeSeconds: number;
  peakHourLabel: string;
  endedAt: number;
  reusable: boolean;
}

export interface ServerStation {
  id: string;
  joinCode: string;
  name: string;
  category: StationCategory;
  promptLabel: string;
  reusable: boolean;
  adminToken: string;
  staffToken: string;
  pinHash: string | null;
  status: StationStatus;
  counters: string[];
  announcement: Announcement | null;
  lastIssuedNumber: number;
  avgServeSeconds: number;
  serveSamples: number[];
  createdAt: number;
  sessionStartedAt: number;
  lastActivityAt: number;
  rotatingQrEnabled: boolean;
  currentQrToken: string | null;
  qrTokenExpiresAt: number | null;
  tickets: ServerTicket[];
  stats: SessionStats;
  lastSummary: EndSessionSummary | null;
}

export interface PublicTicketView {
  id: string;
  number: number;
  status: TicketStatus;
  priority: boolean;
  isWalkIn: boolean;
  counter: string | null;
  joinedAt: number;
  calledAt: number | null;
  verification: VerificationBadge | null;
  /** Only populated for host/staff or the ticket's own customer */
  info?: string;
}

export interface StationSnapshot {
  id: string;
  joinCode: string;
  name: string;
  category: StationCategory;
  promptLabel: string;
  reusable: boolean;
  hasPin: boolean;
  status: StationStatus;
  counters: string[];
  announcement: Announcement | null;
  lastIssuedNumber: number;
  avgServeSeconds: number;
  sessionStartedAt: number;
  lastActivityAt: number;
  rotatingQrEnabled: boolean;
  currentQrToken: string | null;
  qrTokenExpiresAt: number | null;
  tickets: PublicTicketView[];
  waitingCount: number;
  servingTickets: PublicTicketView[];
  stats: {
    totalJoined: number;
    totalServed: number;
    totalSkipped: number;
    totalLeft: number;
  };
  lastSummary: EndSessionSummary | null;
  serverTime: number;
}

export interface CustomerTicketPosition {
  ticket: PublicTicketView;
  peopleAhead: number;
  estimatedWaitMinutes: number;
  canStepBack: boolean;
}

export interface WSMessage {
  type:
    | 'station:state'
    | 'station:ended'
    | 'station:error'
    | 'pong';
  payload?: unknown;
}
