import type {
  CustomerTicketPosition,
  EndSessionSummary,
  PublicTicketView,
  ServerStation,
  ServerTicket,
  StationCategory,
  StationSnapshot,
  VerificationBadge,
} from './types';

const VERIFICATION_COLORS: Array<{
  colorName: VerificationBadge['colorName'];
  colorHex: string;
}> = [
  { colorName: 'Emerald', colorHex: '#15803D' },
  { colorName: 'Cobalt', colorHex: '#1D4ED8' },
  { colorName: 'Amber', colorHex: '#B45309' },
  { colorName: 'Teal', colorHex: '#0F766E' },
  { colorName: 'Indigo', colorHex: '#4338CA' },
  { colorName: 'Rose', colorHex: '#BE123C' },
];

const VERIFICATION_SYMBOLS: VerificationBadge['symbolName'][] = [
  'Compass',
  'Shield',
  'Sun',
  'Anchor',
  'Spark',
  'Diamond',
];

export const DEFAULT_AVG_SERVE_SECONDS = 180; // 3 minutes default baseline
export const MAX_SERVE_SAMPLES = 8;

/**
 * Generates a deterministic anti-fake verification badge from ticket ID and call timestamp.
 * Both the Host dashboard and the Customer's phone receive the exact same badge from the server.
 */
export function buildVerificationBadge(
  ticketId: string,
  ticketNumber: number,
  calledAt: number
): VerificationBadge {
  let hash = 2166136261;
  const seed = `${ticketId}:${ticketNumber}:${calledAt}`;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash >>> 0;
  const color = VERIFICATION_COLORS[positive % VERIFICATION_COLORS.length];
  const symbolName =
    VERIFICATION_SYMBOLS[Math.floor(positive / 7) % VERIFICATION_SYMBOLS.length];
  const digits = String((positive % 900) + 100);
  return {
    colorName: color.colorName,
    colorHex: color.colorHex,
    symbolName,
    code: `V-${digits}`,
  };
}

/**
 * Computes waiting tickets in exact service order (priority tickets stay ahead of standard tickets
 * in the order they were inserted, preserving each ticket's issued serial number).
 */
export function getWaitingQueue(tickets: Array<ServerTicket | PublicTicketView>): Array<ServerTicket | PublicTicketView> {
  return tickets.filter((t) => t.status === 'waiting');
}

export function getServingTickets(tickets: Array<ServerTicket | PublicTicketView>): Array<ServerTicket | PublicTicketView> {
  return tickets.filter((t) => t.status === 'serving');
}

/**
 * Computes how many people are ahead of a specific waiting ticket and estimated wait time.
 */
export function computeCustomerPosition(
  station: Pick<StationSnapshot, 'tickets' | 'avgServeSeconds' | 'counters'>,
  ticketId: string
): CustomerTicketPosition | null {
  const ticket = station.tickets.find((t) => t.id === ticketId);
  if (!ticket) return null;

  const waiting = station.tickets.filter((t) => t.status === 'waiting');
  if (ticket.status === 'serving') {
    return {
      ticket,
      peopleAhead: 0,
      estimatedWaitMinutes: 0,
      canStepBack: false,
    };
  }

  if (ticket.status !== 'waiting') {
    return {
      ticket,
      peopleAhead: 0,
      estimatedWaitMinutes: 0,
      canStepBack: false,
    };
  }

  const index = waiting.findIndex((t) => t.id === ticketId);
  const peopleAhead = Math.max(0, index);
  const activeCounters = Math.max(1, station.counters.length);
  const effectiveAvgSeconds = Math.max(30, station.avgServeSeconds || DEFAULT_AVG_SERVE_SECONDS);
  // Add 1 slot for the currently served person if counters are busy, or scale directly by peopleAhead + 1
  const servingCount = station.tickets.filter((t) => t.status === 'serving').length;
  const slotsBeforeMe = peopleAhead + (servingCount > 0 ? 1 : 0);
  const estimatedWaitMinutes = Math.max(
    1,
    Math.ceil((slotsBeforeMe * effectiveAvgSeconds) / activeCounters / 60)
  );

  return {
    ticket,
    peopleAhead,
    estimatedWaitMinutes,
    canStepBack: index >= 0 && index < waiting.length - 1,
  };
}

/**
 * Inserts a new ticket into a station (either standard join, walk-in, or priority insert).
 * Priority tickets are placed at the front of waiting tickets (behind any existing priority waiting tickets)
 * without renumbering anyone else's serial number.
 */
export function enqueueTicket(
  station: ServerStation,
  params: {
    id: string;
    info: string;
    ownerToken: string | null;
    isWalkIn: boolean;
    priority: boolean;
    now: number;
  }
): ServerTicket {
  station.lastIssuedNumber += 1;
  const ticket: ServerTicket = {
    id: params.id,
    number: station.lastIssuedNumber,
    info: params.info.trim().slice(0, 140),
    status: 'waiting',
    priority: params.priority,
    isWalkIn: params.isWalkIn,
    counter: null,
    joinedAt: params.now,
    calledAt: null,
    completedAt: null,
    verification: null,
    ownerToken: params.ownerToken,
  };

  if (params.priority) {
    // Insert right after the last priority waiting ticket, before standard waiting tickets
    const firstStandardWaitingIdx = station.tickets.findIndex(
      (t) => t.status === 'waiting' && !t.priority
    );
    if (firstStandardWaitingIdx === -1) {
      station.tickets.push(ticket);
    } else {
      station.tickets.splice(firstStandardWaitingIdx, 0, ticket);
    }
  } else {
    station.tickets.push(ticket);
  }

  station.stats.totalJoined += 1;
  const hour = new Date(params.now).getHours();
  station.stats.hourlyCounts[hour] = (station.stats.hourlyCounts[hour] ?? 0) + 1;
  station.lastActivityAt = params.now;

  return ticket;
}

/**
 * Updates rolling average serve time when a serving ticket completes.
 */
export function recordServeDuration(station: ServerStation, durationSeconds: number): void {
  const clamped = Math.min(3600, Math.max(15, Math.round(durationSeconds)));
  station.serveSamples.push(clamped);
  if (station.serveSamples.length > MAX_SERVE_SAMPLES) {
    station.serveSamples.shift();
  }
  const sum = station.serveSamples.reduce((acc, v) => acc + v, 0);
  station.avgServeSeconds = Math.round(sum / station.serveSamples.length);
}

/**
 * Calls the next waiting ticket to the specified counter.
 * If that counter already has a ticket in 'serving' status, marks it completed first.
 */
export function callNextTicket(
  station: ServerStation,
  counterName: string,
  now: number
): { completedTicket: ServerTicket | null; calledTicket: ServerTicket | null } {
  const counter = station.counters.includes(counterName)
    ? counterName
    : station.counters[0] ?? 'Counter 1';

  let completedTicket: ServerTicket | null = null;
  const currentAtCounter = station.tickets.find(
    (t) => t.status === 'serving' && t.counter === counter
  );
  if (currentAtCounter) {
    currentAtCounter.status = 'completed';
    currentAtCounter.completedAt = now;
    station.stats.totalServed += 1;
    if (currentAtCounter.calledAt) {
      recordServeDuration(station, (now - currentAtCounter.calledAt) / 1000);
    }
    completedTicket = currentAtCounter;
  }

  const nextWaiting = station.tickets.find((t) => t.status === 'waiting');
  if (!nextWaiting) {
    station.lastActivityAt = now;
    return { completedTicket, calledTicket: null };
  }

  nextWaiting.status = 'serving';
  nextWaiting.counter = counter;
  nextWaiting.calledAt = now;
  nextWaiting.verification = buildVerificationBadge(
    nextWaiting.id,
    nextWaiting.number,
    now
  );
  station.lastActivityAt = now;

  return { completedTicket, calledTicket: nextWaiting };
}

/**
 * Resolves a currently serving or waiting ticket:
 * - 'complete': marks serving ticket as completed & updates avg serve time
 * - 'skip': marks ticket as skipped (no-show)
 * - 'push_back': returns a serving (or waiting) ticket back to waiting 2 spots behind
 */
export function mutateTicketStatus(
  station: ServerStation,
  ticketId: string,
  action: 'complete' | 'skip' | 'push_back' | 'call_specific' | 'leave',
  now: number,
  counterName?: string
): ServerTicket | null {
  const idx = station.tickets.findIndex((t) => t.id === ticketId);
  if (idx === -1) return null;
  const ticket = station.tickets[idx];

  if (action === 'complete') {
    if (ticket.status !== 'serving' && ticket.status !== 'waiting') return ticket;
    ticket.status = 'completed';
    ticket.completedAt = now;
    station.stats.totalServed += 1;
    if (ticket.calledAt) {
      recordServeDuration(station, (now - ticket.calledAt) / 1000);
    }
    station.lastActivityAt = now;
    return ticket;
  }

  if (action === 'skip') {
    if (ticket.status !== 'serving' && ticket.status !== 'waiting') return ticket;
    ticket.status = 'skipped';
    ticket.completedAt = now;
    ticket.counter = null;
    station.stats.totalSkipped += 1;
    station.lastActivityAt = now;
    return ticket;
  }

  if (action === 'leave') {
    if (ticket.status !== 'waiting' && ticket.status !== 'serving') return ticket;
    ticket.status = 'left';
    ticket.completedAt = now;
    ticket.counter = null;
    station.stats.totalLeft += 1;
    station.lastActivityAt = now;
    return ticket;
  }

  if (action === 'call_specific') {
    const counter =
      counterName && station.counters.includes(counterName)
        ? counterName
        : station.counters[0] ?? 'Counter 1';
    // Complete any currently serving ticket at this counter
    const currentAtCounter = station.tickets.find(
      (t) => t.status === 'serving' && t.counter === counter && t.id !== ticketId
    );
    if (currentAtCounter) {
      currentAtCounter.status = 'completed';
      currentAtCounter.completedAt = now;
      station.stats.totalServed += 1;
      if (currentAtCounter.calledAt) {
        recordServeDuration(station, (now - currentAtCounter.calledAt) / 1000);
      }
    }
    ticket.status = 'serving';
    ticket.counter = counter;
    ticket.calledAt = now;
    ticket.verification = buildVerificationBadge(ticket.id, ticket.number, now);
    station.lastActivityAt = now;
    return ticket;
  }

  if (action === 'push_back') {
    // Move ticket back to 'waiting' and place it 2 waiting spots further down
    station.tickets.splice(idx, 1);
    ticket.status = 'waiting';
    ticket.counter = null;
    ticket.calledAt = null;
    ticket.verification = null;

    let waitingSeen = 0;
    let insertAt = station.tickets.length;
    for (let i = 0; i < station.tickets.length; i++) {
      if (station.tickets[i].status === 'waiting') {
        waitingSeen += 1;
        if (waitingSeen === 2) {
          insertAt = i + 1;
          break;
        }
      }
    }
    station.tickets.splice(insertAt, 0, ticket);
    station.lastActivityAt = now;
    return ticket;
  }

  return ticket;
}

/**
 * Allows a waiting customer to gracefully let 1 person go ahead of them without losing their spot.
 */
export function stepBackOneSpot(
  station: ServerStation,
  ticketId: string,
  now: number
): boolean {
  const idx = station.tickets.findIndex(
    (t) => t.id === ticketId && t.status === 'waiting'
  );
  if (idx === -1) return false;

  // Find the next waiting ticket after idx
  let nextWaitingIdx = -1;
  for (let i = idx + 1; i < station.tickets.length; i++) {
    if (station.tickets[i].status === 'waiting') {
      nextWaitingIdx = i;
      break;
    }
  }
  if (nextWaitingIdx === -1) return false;

  const [moved] = station.tickets.splice(idx, 1);
  // After removing idx, nextWaitingIdx shifted left by 1, so inserting at nextWaitingIdx puts it right after
  station.tickets.splice(nextWaitingIdx, 0, moved);
  station.lastActivityAt = now;
  return true;
}

/**
 * Formats an hour (0-23) as a human-readable peak hour label like "11:00 AM".
 */
export function formatHourLabel(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const period = normalized >= 12 ? 'PM' : 'AM';
  const display12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${display12}:00 ${period}`;
}

/**
 * Produces the End-of-Day Summary card right before wiping all customer tickets and personal info.
 */
export function buildEndSessionSummary(
  station: ServerStation,
  now: number
): EndSessionSummary {
  let peakHour = new Date(station.sessionStartedAt).getHours();
  let peakCount = -1;
  for (const [hourKey, count] of Object.entries(station.stats.hourlyCounts)) {
    if (count > peakCount) {
      peakCount = count;
      peakHour = Number(hourKey);
    }
  }

  const durationMinutes = Math.max(
    1,
    Math.round((now - station.sessionStartedAt) / 60000)
  );

  return {
    stationId: station.id,
    stationName: station.name,
    sessionDurationMinutes: durationMinutes,
    totalServed: station.stats.totalServed,
    totalSkipped: station.stats.totalSkipped,
    totalLeft: station.stats.totalLeft,
    avgServeSeconds: station.avgServeSeconds,
    peakHourLabel: peakCount > 0 ? formatHourLabel(peakHour) : '—',
    endedAt: now,
    reusable: station.reusable,
  };
}

/**
 * Ends the session: computes summary and wipes ALL ticket personal info and serials immediately.
 */
export function endSessionAndWipe(
  station: ServerStation,
  now: number
): EndSessionSummary {
  const summary = buildEndSessionSummary(station, now);
  station.tickets = [];
  station.announcement = null;
  station.status = 'closed';
  station.lastSummary = summary;
  station.lastActivityAt = now;
  return summary;
}

/**
 * Reopens a reusable wall station for a fresh daily session starting cleanly at #1.
 */
export function reopenStationSession(station: ServerStation, now: number): void {
  station.tickets = [];
  station.lastIssuedNumber = 0;
  station.announcement = null;
  station.status = 'active';
  station.sessionStartedAt = now;
  station.lastActivityAt = now;
  station.serveSamples = [];
  station.avgServeSeconds = DEFAULT_AVG_SERVE_SECONDS;
  station.stats = {
    totalJoined: 0,
    totalServed: 0,
    totalSkipped: 0,
    totalLeft: 0,
    hourlyCounts: {},
  };
}

/**
 * Creates a sanitized snapshot for a specific audience:
 * - 'host': includes customer verification `info` for all tickets
 * - 'customer': includes `info` ONLY for the ticket matching `viewerOwnerToken`
 * - 'display': TV/waiting-room display — strips all personal `info` for waiting room privacy
 */
export function createStationSnapshot(
  station: ServerStation,
  audience: 'host' | 'customer' | 'display',
  now: number,
  viewerOwnerToken?: string | null
): StationSnapshot {
  const publicTickets: PublicTicketView[] = station.tickets.map((t) => {
    const base: PublicTicketView = {
      id: t.id,
      number: t.number,
      status: t.status,
      priority: t.priority,
      isWalkIn: t.isWalkIn,
      counter: t.counter,
      joinedAt: t.joinedAt,
      calledAt: t.calledAt,
      verification: t.verification,
    };
    if (
      audience === 'host' ||
      (audience === 'customer' && viewerOwnerToken && t.ownerToken === viewerOwnerToken)
    ) {
      base.info = t.info;
    }
    return base;
  });

  const waitingCount = publicTickets.filter((t) => t.status === 'waiting').length;
  const servingTickets = publicTickets.filter((t) => t.status === 'serving');

  return {
    id: station.id,
    joinCode: station.joinCode,
    name: station.name,
    category: station.category,
    promptLabel: station.promptLabel,
    reusable: station.reusable,
    hasPin: Boolean(station.pinHash),
    status: station.status,
    counters: [...station.counters],
    announcement: station.announcement,
    lastIssuedNumber: station.lastIssuedNumber,
    avgServeSeconds: station.avgServeSeconds,
    sessionStartedAt: station.sessionStartedAt,
    lastActivityAt: station.lastActivityAt,
    rotatingQrEnabled: station.rotatingQrEnabled,
    currentQrToken: station.rotatingQrEnabled ? station.currentQrToken : null,
    qrTokenExpiresAt: station.rotatingQrEnabled ? station.qrTokenExpiresAt : null,
    tickets: publicTickets,
    waitingCount,
    servingTickets,
    stats: {
      totalJoined: station.stats.totalJoined,
      totalServed: station.stats.totalServed,
      totalSkipped: station.stats.totalSkipped,
      totalLeft: station.stats.totalLeft,
    },
    lastSummary: station.lastSummary,
    serverTime: now,
  };
}

export function createInitialServerStation(params: {
  id: string;
  joinCode: string;
  name: string;
  category: StationCategory;
  promptLabel: string;
  reusable: boolean;
  adminToken: string;
  staffToken: string;
  pinHash: string | null;
  counters: string[];
  rotatingQrEnabled: boolean;
  now: number;
}): ServerStation {
  const cleanCounters = params.counters
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 8);

  return {
    id: params.id,
    joinCode: params.joinCode,
    name: params.name.trim().slice(0, 80),
    category: params.category,
    promptLabel: params.promptLabel.trim().slice(0, 100) || 'Name or verification note',
    reusable: params.reusable,
    adminToken: params.adminToken,
    staffToken: params.staffToken,
    pinHash: params.pinHash,
    status: 'active',
    counters: cleanCounters.length > 0 ? cleanCounters : ['Counter 1'],
    announcement: null,
    lastIssuedNumber: 0,
    avgServeSeconds: DEFAULT_AVG_SERVE_SECONDS,
    serveSamples: [],
    createdAt: params.now,
    sessionStartedAt: params.now,
    lastActivityAt: params.now,
    rotatingQrEnabled: params.rotatingQrEnabled,
    currentQrToken: null,
    qrTokenExpiresAt: null,
    tickets: [],
    stats: {
      totalJoined: 0,
      totalServed: 0,
      totalSkipped: 0,
      totalLeft: 0,
      hourlyCounts: {},
    },
    lastSummary: null,
  };
}

export function formatDurationCompact(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (rem === 0) return `${mins}m`;
  return `${mins}m ${rem}s`;
}
