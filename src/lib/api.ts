import type { EndSessionSummary, StationCategory, StationSnapshot } from '../shared/types';

export interface HostAuth {
  stationId: string;
  adminToken?: string;
  staffToken?: string;
}

export interface CustomerAuth {
  stationId: string;
  ticketId: string;
  ownerToken: string;
}

const HOST_STORAGE_PREFIX = 'queuer_host_';
const CUSTOMER_STORAGE_PREFIX = 'queuer_ticket_';
const RECENT_STATIONS_KEY = 'queuer_recent_stations';
const LAST_CUSTOMER_STATION_KEY = 'queuer_last_customer_station';

export function saveHostAuth(auth: HostAuth): void {
  try {
    localStorage.setItem(HOST_STORAGE_PREFIX + auth.stationId, JSON.stringify(auth));
    const recent = getRecentHostStations();
    const filtered = recent.filter((id) => id !== auth.stationId);
    filtered.unshift(auth.stationId);
    localStorage.setItem(RECENT_STATIONS_KEY, JSON.stringify(filtered.slice(0, 6)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHostAuth(stationId: string): HostAuth | null {
  try {
    const raw = localStorage.getItem(HOST_STORAGE_PREFIX + stationId);
    return raw ? (JSON.parse(raw) as HostAuth) : null;
  } catch {
    return null;
  }
}

export function getRecentHostStations(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STATIONS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomerAuth(auth: CustomerAuth): void {
  try {
    localStorage.setItem(CUSTOMER_STORAGE_PREFIX + auth.stationId, JSON.stringify(auth));
    localStorage.setItem(LAST_CUSTOMER_STATION_KEY, auth.stationId);
  } catch {
    // Ignore
  }
}

export function loadCustomerAuth(stationId: string): CustomerAuth | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE_PREFIX + stationId);
    return raw ? (JSON.parse(raw) as CustomerAuth) : null;
  } catch {
    return null;
  }
}

export function getLastCustomerStationId(): string | null {
  try {
    const sid = localStorage.getItem(LAST_CUSTOMER_STATION_KEY);
    if (!sid) return null;
    return loadCustomerAuth(sid) ? sid : null;
  } catch {
    return null;
  }
}

export function clearCustomerAuth(stationId: string): void {
  try {
    localStorage.removeItem(CUSTOMER_STORAGE_PREFIX + stationId);
    if (localStorage.getItem(LAST_CUSTOMER_STATION_KEY) === stationId) {
      localStorage.removeItem(LAST_CUSTOMER_STATION_KEY);
    }
  } catch {
    // Ignore
  }
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { code?: string; status?: number };
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

function hostHeaders(auth: HostAuth): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.adminToken) headers['X-Admin-Token'] = auth.adminToken;
  if (auth.staffToken) headers['X-Staff-Token'] = auth.staffToken;
  return headers;
}

export const api = {
  async lookupStation(codeOrId: string): Promise<{
    id: string;
    joinCode: string;
    name: string;
    category: StationCategory;
    status: string;
    waitingCount: number;
    reusable: boolean;
    hasPin: boolean;
  }> {
    const res = await fetch(`/api/lookup/${encodeURIComponent(codeOrId.trim())}`);
    return handleJson(res);
  },

  async getDemoHostAccess(): Promise<{
    stationId: string;
    adminToken: string;
    staffToken: string;
    snapshot: StationSnapshot;
  }> {
    const res = await fetch('/api/demo/host-access', { method: 'POST' });
    return handleJson(res);
  },

  async createStation(payload: {
    name: string;
    category: StationCategory;
    promptLabel: string;
    reusable: boolean;
    pin?: string;
    counters: string[];
    rotatingQrEnabled: boolean;
  }): Promise<{
    stationId: string;
    adminToken: string;
    staffToken: string;
    snapshot: StationSnapshot;
  }> {
    const res = await fetch('/api/stations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async unlockStationWithPin(stationId: string, pin: string): Promise<{
    stationId: string;
    adminToken: string;
    staffToken: string;
    snapshot: StationSnapshot;
  }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(stationId)}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    return handleJson(res);
  },

  async fetchStation(
    stationId: string,
    opts?: { hostAuth?: HostAuth | null; ownerToken?: string | null; mode?: 'display' | 'customer' }
  ): Promise<{ role: string; staffToken?: string; snapshot: StationSnapshot }> {
    const headers: Record<string, string> = {};
    if (opts?.hostAuth?.adminToken) headers['X-Admin-Token'] = opts.hostAuth.adminToken;
    if (opts?.hostAuth?.staffToken) headers['X-Staff-Token'] = opts.hostAuth.staffToken;
    if (opts?.ownerToken) headers['X-Ticket-Token'] = opts.ownerToken;
    const qs = opts?.mode === 'display' ? '?mode=display' : '';
    const res = await fetch(`/api/stations/${encodeURIComponent(stationId)}${qs}`, { headers });
    return handleJson(res);
  },

  async joinQueue(
    stationId: string,
    payload: { ownerToken?: string | null; info?: string; qrToken?: string | null; viaManualCode?: boolean }
  ): Promise<{
    ticketId: string;
    ownerToken: string;
    restored: boolean;
    snapshot: StationSnapshot;
  }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(stationId)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleJson(res);
  },

  async updateTicketInfo(
    stationId: string,
    ticketId: string,
    info: string,
    auth: { ownerToken?: string; hostAuth?: HostAuth }
  ): Promise<{ ok: boolean; snapshot: StationSnapshot }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth.ownerToken) headers['X-Ticket-Token'] = auth.ownerToken;
    if (auth.hostAuth?.adminToken) headers['X-Admin-Token'] = auth.hostAuth.adminToken;
    if (auth.hostAuth?.staffToken) headers['X-Staff-Token'] = auth.hostAuth.staffToken;
    const res = await fetch(
      `/api/stations/${encodeURIComponent(stationId)}/tickets/${encodeURIComponent(ticketId)}/info`,
      { method: 'PATCH', headers, body: JSON.stringify({ info }) }
    );
    return handleJson(res);
  },

  async stepBackTicket(
    stationId: string,
    ticketId: string,
    ownerToken: string
  ): Promise<{ ok: boolean; snapshot: StationSnapshot }> {
    const res = await fetch(
      `/api/stations/${encodeURIComponent(stationId)}/tickets/${encodeURIComponent(ticketId)}/step-back`,
      { method: 'POST', headers: { 'X-Ticket-Token': ownerToken } }
    );
    return handleJson(res);
  },

  async leaveTicket(
    stationId: string,
    ticketId: string,
    ownerToken: string
  ): Promise<{ ok: boolean; snapshot: StationSnapshot }> {
    const res = await fetch(
      `/api/stations/${encodeURIComponent(stationId)}/tickets/${encodeURIComponent(ticketId)}/leave`,
      { method: 'POST', headers: { 'X-Ticket-Token': ownerToken } }
    );
    return handleJson(res);
  },

  async callNext(
    auth: HostAuth,
    counter: string
  ): Promise<{ calledTicketId: string | null; snapshot: StationSnapshot }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(auth.stationId)}/call-next`, {
      method: 'POST',
      headers: hostHeaders(auth),
      body: JSON.stringify({ counter }),
    });
    return handleJson(res);
  },

  async addWalkIn(
    auth: HostAuth,
    info: string,
    priority: boolean
  ): Promise<{ ticketId: string; snapshot: StationSnapshot }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(auth.stationId)}/walk-in`, {
      method: 'POST',
      headers: hostHeaders(auth),
      body: JSON.stringify({ info, priority }),
    });
    return handleJson(res);
  },

  async ticketAction(
    auth: HostAuth,
    ticketId: string,
    action: 'complete' | 'skip' | 'push_back' | 'call_specific',
    counter?: string
  ): Promise<{ snapshot: StationSnapshot }> {
    const res = await fetch(
      `/api/stations/${encodeURIComponent(auth.stationId)}/tickets/${encodeURIComponent(ticketId)}/action`,
      {
        method: 'POST',
        headers: hostHeaders(auth),
        body: JSON.stringify({ action, counter }),
      }
    );
    return handleJson(res);
  },

  async setAnnouncement(auth: HostAuth, text: string): Promise<{ snapshot: StationSnapshot }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(auth.stationId)}/announcement`, {
      method: 'POST',
      headers: hostHeaders(auth),
      body: JSON.stringify({ text }),
    });
    return handleJson(res);
  },

  async updateSettings(
    auth: HostAuth,
    settings: { status?: 'active' | 'paused'; counters?: string[]; rotatingQrEnabled?: boolean }
  ): Promise<{ snapshot: StationSnapshot }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(auth.stationId)}/settings`, {
      method: 'PATCH',
      headers: hostHeaders(auth),
      body: JSON.stringify(settings),
    });
    return handleJson(res);
  },

  async endSession(auth: HostAuth): Promise<{ summary: EndSessionSummary; snapshot: StationSnapshot }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(auth.stationId)}/end`, {
      method: 'POST',
      headers: hostHeaders(auth),
    });
    return handleJson(res);
  },

  async reopenSession(auth: HostAuth): Promise<{ snapshot: StationSnapshot }> {
    const res = await fetch(`/api/stations/${encodeURIComponent(auth.stationId)}/reopen`, {
      method: 'POST',
      headers: hostHeaders(auth),
    });
    return handleJson(res);
  },
};
