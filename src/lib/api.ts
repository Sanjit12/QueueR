import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { buildVerificationBadge, formatHourLabel } from '../shared/queueLogic';
import type {
  Announcement,
  EndSessionSummary,
  PublicTicketView,
  StationCategory,
  StationSnapshot,
  StationStatus,
  TicketStatus,
  VerificationBadge,
} from '../shared/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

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

export interface FirestoreStationDoc {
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
  waitingCount: number;
  avgServeSeconds: number;
  serveSamples: number[];
  sessionStartedAt: number;
  lastActivityAt: number;
  rotatingQrEnabled: boolean;
  currentQrToken: string | null;
  qrTokenExpiresAt: number | null;
  stats: {
    totalJoined: number;
    totalServed: number;
    totalSkipped: number;
    totalLeft: number;
  };
  lastSummary: EndSessionSummary | null;
  ownerUid: string | null;
}

export interface FirestoreTicketDoc {
  id: string;
  stationId: string;
  number: number;
  status: TicketStatus;
  priority: boolean;
  isWalkIn: boolean;
  counter: string | null;
  sortOrder: number;
  joinedAt: number;
  calledAt: number | null;
  completedAt: number | null;
  verification: VerificationBadge | null;
  ownerUid: string | null;
}

const HOST_STORAGE_PREFIX = 'queuer_host_';
const CUSTOMER_STORAGE_PREFIX = 'queuer_ticket_';
const RECENT_STATIONS_KEY = 'queuer_recent_stations';
const LAST_CUSTOMER_STATION_KEY = 'queuer_last_customer_station';

const DEMO_STATION_ID = 'city-care';
const DEMO_JOIN_CODE = '1024';
const DEMO_ADMIN_TOKEN = 'adm_demo_city_care_queuer_2026';
const DEMO_STAFF_TOKEN = 'stf_demo_city_care_queuer_2026';
const DEMO_PIN = '1234';

let demoSeedPromise: Promise<void> | null = null;

export function saveHostAuth(authData: HostAuth): void {
  try {
    localStorage.setItem(HOST_STORAGE_PREFIX + authData.stationId, JSON.stringify(authData));
    const recent = getRecentHostStations();
    const filtered = recent.filter((id) => id !== authData.stationId);
    filtered.unshift(authData.stationId);
    localStorage.setItem(RECENT_STATIONS_KEY, JSON.stringify(filtered.slice(0, 8)));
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

export function saveCustomerAuth(authData: CustomerAuth): void {
  try {
    localStorage.setItem(CUSTOMER_STORAGE_PREFIX + authData.stationId, JSON.stringify(authData));
    localStorage.setItem(LAST_CUSTOMER_STATION_KEY, authData.stationId);
  } catch {
    // Ignore storage quota errors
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

function getVerifiedUid(): string | null {
  const user = auth.currentUser;
  if (user && user.emailVerified) return user.uid;
  return null;
}

function randomId(prefix: string, bytes = 12): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function slugifyStationId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = randomId('s', 3).slice(2);
  return `${base || 'station'}-${suffix}`;
}

function generateFourDigitCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(1000 + (arr[0] % 9000));
}

async function computePinKey(stationId: string, pin: string): Promise<string> {
  const payload = new TextEncoder().encode(`queuer_pin_v1:${stationId}:${pin.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `pin_${hex}`;
}

export function buildStationSnapshot(
  station: FirestoreStationDoc,
  tickets: FirestoreTicketDoc[],
  notesMap: Map<string, string>,
  role: 'host' | 'customer' | 'display',
  viewerTicketId?: string | null
): StationSnapshot {
  const sorted = [...tickets].sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number);
  const publicTickets: PublicTicketView[] = sorted.map((tk) => {
    const base: PublicTicketView = {
      id: tk.id,
      number: tk.number,
      status: tk.status,
      priority: tk.priority,
      isWalkIn: tk.isWalkIn,
      counter: tk.counter,
      joinedAt: tk.joinedAt,
      calledAt: tk.calledAt,
      verification: tk.verification,
    };
    if (role === 'host') {
      base.info = notesMap.get(tk.id) ?? '';
    } else if (role === 'customer' && viewerTicketId && tk.id === viewerTicketId) {
      base.info = notesMap.get(tk.id) ?? '';
    }
    return base;
  });

  const waitingCount = publicTickets.filter((tk) => tk.status === 'waiting').length;
  const servingTickets = publicTickets.filter((tk) => tk.status === 'serving');

  return {
    id: station.id,
    joinCode: station.joinCode,
    name: station.name,
    category: station.category,
    promptLabel: station.promptLabel,
    reusable: station.reusable,
    hasPin: station.hasPin,
    status: station.status,
    counters: station.counters,
    announcement: station.announcement,
    lastIssuedNumber: station.lastIssuedNumber,
    avgServeSeconds: station.avgServeSeconds,
    sessionStartedAt: station.sessionStartedAt,
    lastActivityAt: station.lastActivityAt,
    rotatingQrEnabled: station.rotatingQrEnabled,
    currentQrToken: station.currentQrToken,
    qrTokenExpiresAt: station.qrTokenExpiresAt,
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
    serverTime: Date.now(),
  };
}

export async function ensureDemoStation(): Promise<void> {
  if (demoSeedPromise) return demoSeedPromise;
  demoSeedPromise = (async () => {
    const stationRef = doc(db, 'stations', DEMO_STATION_ID);
    let snap;
    try {
      snap = await getDoc(stationRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `stations/${DEMO_STATION_ID}`);
    }
    if (snap.exists()) return;

    const now = Date.now();
    const pinKey = await computePinKey(DEMO_STATION_ID, DEMO_PIN);
    const batch = writeBatch(db);

    const stationData = {
      id: DEMO_STATION_ID,
      joinCode: DEMO_JOIN_CODE,
      name: 'City Care Clinic',
      category: 'Clinic' as StationCategory,
      promptLabel: 'Patient name & reason for visit',
      reusable: true,
      hasPin: true,
      status: 'active' as StationStatus,
      counters: ['Room 1', 'Room 2'],
      announcement: null,
      lastIssuedNumber: 3,
      waitingCount: 2,
      avgServeSeconds: 210,
      serveSamples: [180, 240, 210],
      sessionStartedAt: now - 35 * 60 * 1000,
      lastActivityAt: now,
      rotatingQrEnabled: false,
      currentQrToken: null,
      qrTokenExpiresAt: null,
      stats: {
        totalJoined: 14,
        totalServed: 11,
        totalSkipped: 1,
        totalLeft: 0,
      },
      lastSummary: null,
      ownerUid: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(stationRef, stationData);
    batch.set(doc(db, 'joinCodes', DEMO_JOIN_CODE), {
      joinCode: DEMO_JOIN_CODE,
      stationId: DEMO_STATION_ID,
      name: stationData.name,
      category: stationData.category,
      status: stationData.status,
      waitingCount: stationData.waitingCount,
      reusable: true,
      hasPin: true,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'stations', DEMO_STATION_ID, 'access', DEMO_ADMIN_TOKEN), {
      stationId: DEMO_STATION_ID,
      kind: 'admin_token',
      role: 'admin',
      adminToken: DEMO_ADMIN_TOKEN,
      staffToken: DEMO_STAFF_TOKEN,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'stations', DEMO_STATION_ID, 'access', DEMO_STAFF_TOKEN), {
      stationId: DEMO_STATION_ID,
      kind: 'staff_token',
      role: 'staff',
      adminToken: null,
      staffToken: DEMO_STAFF_TOKEN,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'stations', DEMO_STATION_ID, 'access', pinKey), {
      stationId: DEMO_STATION_ID,
      kind: 'pin_lock',
      role: 'admin',
      adminToken: DEMO_ADMIN_TOKEN,
      staffToken: DEMO_STAFF_TOKEN,
      createdAt: serverTimestamp(),
    });

    const demoTickets = [
      {
        id: 'tk_demo_001',
        number: 1,
        status: 'serving' as TicketStatus,
        priority: false,
        isWalkIn: false,
        counter: 'Room 1',
        sortOrder: 1000,
        joinedAt: now - 14 * 60 * 1000,
        calledAt: now - 2 * 60 * 1000,
        completedAt: null,
        verification: buildVerificationBadge('tk_demo_001', 1, now - 2 * 60 * 1000),
        info: 'Amina Rahman — Blood pressure follow-up',
      },
      {
        id: 'tk_demo_002',
        number: 2,
        status: 'waiting' as TicketStatus,
        priority: false,
        isWalkIn: false,
        counter: null,
        sortOrder: 2000,
        joinedAt: now - 9 * 60 * 1000,
        calledAt: null,
        completedAt: null,
        verification: null,
        info: 'David Chen — Prescription renewal',
      },
      {
        id: 'tk_demo_003',
        number: 3,
        status: 'waiting' as TicketStatus,
        priority: false,
        isWalkIn: true,
        counter: null,
        sortOrder: 3000,
        joinedAt: now - 4 * 60 * 1000,
        calledAt: null,
        completedAt: null,
        verification: null,
        info: 'Walk-in — Lab report pickup',
      },
    ];

    for (const tk of demoTickets) {
      batch.set(doc(db, 'stations', DEMO_STATION_ID, 'tickets', tk.id), {
        id: tk.id,
        stationId: DEMO_STATION_ID,
        number: tk.number,
        status: tk.status,
        priority: tk.priority,
        isWalkIn: tk.isWalkIn,
        counter: tk.counter,
        sortOrder: tk.sortOrder,
        joinedAt: tk.joinedAt,
        calledAt: tk.calledAt,
        completedAt: tk.completedAt,
        verification: tk.verification,
        ownerUid: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'stations', DEMO_STATION_ID, 'ticketNotes', tk.id), {
        ticketId: tk.id,
        stationId: DEMO_STATION_ID,
        info: tk.info,
        ownerUid: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch {
      // Another concurrent visitor may have seeded city-care simultaneously
    }
  })().finally(() => {
    demoSeedPromise = null;
  });

  return demoSeedPromise;
}

async function resolveHostRole(
  stationId: string,
  stationData: FirestoreStationDoc,
  hostAuth?: HostAuth | null
): Promise<{ role: 'admin' | 'staff' | null; staffToken?: string }> {
  const uid = getVerifiedUid();
  if (uid && stationData.ownerUid && stationData.ownerUid === uid) {
    return { role: 'admin', staffToken: hostAuth?.staffToken };
  }

  if (hostAuth?.adminToken) {
    const path = `stations/${stationId}/access/${hostAuth.adminToken}`;
    try {
      const snap = await getDoc(doc(db, 'stations', stationId, 'access', hostAuth.adminToken));
      if (snap.exists() && snap.data().role === 'admin') {
        return {
          role: 'admin',
          staffToken: (snap.data().staffToken as string | null) ?? hostAuth.staffToken,
        };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }

  if (hostAuth?.staffToken) {
    const path = `stations/${stationId}/access/${hostAuth.staffToken}`;
    try {
      const snap = await getDoc(doc(db, 'stations', stationId, 'access', hostAuth.staffToken));
      if (snap.exists() && snap.data().role === 'staff') {
        return { role: 'staff', staffToken: hostAuth.staffToken };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }

  return { role: null };
}

async function loadStationWithTickets(
  stationId: string,
  role: 'host' | 'customer' | 'display',
  viewerTicketId?: string | null
): Promise<{ station: FirestoreStationDoc; tickets: FirestoreTicketDoc[]; snapshot: StationSnapshot }> {
  const stationPath = `stations/${stationId}`;
  let stationSnap;
  try {
    stationSnap = await getDoc(doc(db, 'stations', stationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, stationPath);
  }
  if (!stationSnap.exists()) {
    throw new Error('Queue session not found or has expired.');
  }
  const station = stationSnap.data() as FirestoreStationDoc;

  const ticketsPath = `stations/${stationId}/tickets`;
  let ticketsSnap;
  try {
    ticketsSnap = await getDocs(
      query(collection(db, 'stations', stationId, 'tickets'), where('stationId', '==', stationId))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, ticketsPath);
  }
  const tickets = ticketsSnap.docs.map((d) => d.data() as FirestoreTicketDoc);

  const notesMap = new Map<string, string>();
  if (role === 'host') {
    const notesPath = `stations/${stationId}/ticketNotes`;
    try {
      const notesSnap = await getDocs(
        query(collection(db, 'stations', stationId, 'ticketNotes'), where('stationId', '==', stationId))
      );
      for (const d of notesSnap.docs) {
        const data = d.data() as DocumentData;
        if (typeof data.info === 'string') {
          notesMap.set(d.id, data.info);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, notesPath);
    }
  } else if (role === 'customer' && viewerTicketId) {
    const notePath = `stations/${stationId}/ticketNotes/${viewerTicketId}`;
    try {
      const noteSnap = await getDoc(doc(db, 'stations', stationId, 'ticketNotes', viewerTicketId));
      if (noteSnap.exists()) {
        notesMap.set(viewerTicketId, String(noteSnap.data().info ?? ''));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, notePath);
    }
  }

  return {
    station,
    tickets,
    snapshot: buildStationSnapshot(station, tickets, notesMap, role, viewerTicketId),
  };
}

export async function syncUserHostProfile(stationId?: string): Promise<string[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const profilePath = `users/${user.uid}`;
  const profileRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(profileRef);
    const existingIds: string[] = snap.exists()
      ? ((snap.data().stationIds as string[] | undefined) ?? [])
      : [];
    const nextIds = stationId
      ? [stationId, ...existingIds.filter((id) => id !== stationId)].slice(0, 20)
      : existingIds;

    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid: user.uid,
        displayName: (user.displayName || 'QueueR Host').slice(0, 100),
        email: (user.email || '').slice(0, 160),
        stationIds: nextIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (stationId) {
      await updateDoc(profileRef, {
        displayName: (user.displayName || 'QueueR Host').slice(0, 100),
        email: (user.email || '').slice(0, 160),
        stationIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    }
    return nextIds;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }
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
    const cleaned = codeOrId.trim();
    if (cleaned === DEMO_STATION_ID || cleaned === DEMO_JOIN_CODE) {
      await ensureDemoStation();
    }

    if (/^[0-9]{4}$/.test(cleaned)) {
      const path = `joinCodes/${cleaned}`;
      try {
        const snap = await getDoc(doc(db, 'joinCodes', cleaned));
        if (!snap.exists()) {
          throw new Error(`No active queue found for code ${cleaned}.`);
        }
        const data = snap.data();
        return {
          id: data.stationId as string,
          joinCode: data.joinCode as string,
          name: data.name as string,
          category: data.category as StationCategory,
          status: data.status as string,
          waitingCount: Number(data.waitingCount ?? 0),
          reusable: Boolean(data.reusable),
          hasPin: Boolean(data.hasPin),
        };
      } catch (err) {
        if (err instanceof Error && err.message.includes('No active queue')) throw err;
        handleFirestoreError(err, OperationType.GET, path);
      }
    }

    const stationPath = `stations/${cleaned}`;
    try {
      const snap = await getDoc(doc(db, 'stations', cleaned));
      if (!snap.exists()) {
        throw new Error('Queue session not found.');
      }
      const data = snap.data() as FirestoreStationDoc;
      return {
        id: data.id,
        joinCode: data.joinCode,
        name: data.name,
        category: data.category,
        status: data.status,
        waitingCount: Number(data.waitingCount ?? 0),
        reusable: data.reusable,
        hasPin: data.hasPin,
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('Queue session not found')) throw err;
      handleFirestoreError(err, OperationType.GET, stationPath);
    }
  },

  async getDemoHostAccess(): Promise<{
    stationId: string;
    adminToken: string;
    staffToken: string;
    snapshot: StationSnapshot;
  }> {
    await ensureDemoStation();
    const { snapshot } = await loadStationWithTickets(DEMO_STATION_ID, 'host');
    return {
      stationId: DEMO_STATION_ID,
      adminToken: DEMO_ADMIN_TOKEN,
      staffToken: DEMO_STAFF_TOKEN,
      snapshot,
    };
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
    const cleanName = payload.name.trim().slice(0, 80);
    if (!cleanName) throw new Error('Station name is required.');

    const cleanPrompt = (payload.promptLabel.trim() || 'Your name or reference').slice(0, 80);
    const cleanCounters = payload.counters
      .map((c) => c.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    if (cleanCounters.length === 0) cleanCounters.push('Counter 1');

    const cleanPin = payload.pin ? payload.pin.replace(/\D/g, '').slice(0, 6) : '';
    const hasPin = cleanPin.length >= 4;

    const stationId = slugifyStationId(cleanName);
    const adminToken = randomId('adm', 16);
    const staffToken = randomId('stf', 16);
    const ownerUid = getVerifiedUid();

    // Pick a free 4-digit join code via O(1) getDoc probes
    let joinCode = generateFourDigitCode();
    for (let attempt = 0; attempt < 8; attempt++) {
      const existingCode = await getDoc(doc(db, 'joinCodes', joinCode));
      if (!existingCode.exists()) break;
      joinCode = generateFourDigitCode();
    }

    const now = Date.now();
    const rotatingToken = payload.rotatingQrEnabled ? randomId('qr', 8) : null;
    const rotatingExpires = payload.rotatingQrEnabled ? now + 60_000 : null;

    const stationDoc: FirestoreStationDoc = {
      id: stationId,
      joinCode,
      name: cleanName,
      category: payload.category,
      promptLabel: cleanPrompt,
      reusable: Boolean(payload.reusable),
      hasPin,
      status: 'active',
      counters: cleanCounters,
      announcement: null,
      lastIssuedNumber: 0,
      waitingCount: 0,
      avgServeSeconds: 180,
      serveSamples: [],
      sessionStartedAt: now,
      lastActivityAt: now,
      rotatingQrEnabled: Boolean(payload.rotatingQrEnabled),
      currentQrToken: rotatingToken,
      qrTokenExpiresAt: rotatingExpires,
      stats: {
        totalJoined: 0,
        totalServed: 0,
        totalSkipped: 0,
        totalLeft: 0,
      },
      lastSummary: null,
      ownerUid,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'stations', stationId), {
      ...stationDoc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'joinCodes', joinCode), {
      joinCode,
      stationId,
      name: stationDoc.name,
      category: stationDoc.category,
      status: stationDoc.status,
      waitingCount: 0,
      reusable: stationDoc.reusable,
      hasPin: stationDoc.hasPin,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'stations', stationId, 'access', adminToken), {
      stationId,
      kind: 'admin_token',
      role: 'admin',
      adminToken,
      staffToken,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'stations', stationId, 'access', staffToken), {
      stationId,
      kind: 'staff_token',
      role: 'staff',
      adminToken: null,
      staffToken,
      createdAt: serverTimestamp(),
    });

    if (hasPin) {
      const pinKey = await computePinKey(stationId, cleanPin);
      batch.set(doc(db, 'stations', stationId, 'access', pinKey), {
        stationId,
        kind: 'pin_lock',
        role: 'admin',
        adminToken,
        staffToken,
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `stations/${stationId}`);
    }

    if (ownerUid) {
      void syncUserHostProfile(stationId).catch(() => {});
    }

    const snapshot = buildStationSnapshot(stationDoc, [], new Map(), 'host');
    return { stationId, adminToken, staffToken, snapshot };
  },

  async unlockStationWithPin(
    stationId: string,
    pin: string
  ): Promise<{
    stationId: string;
    adminToken: string;
    staffToken: string;
    snapshot: StationSnapshot;
  }> {
    if (stationId === DEMO_STATION_ID) {
      await ensureDemoStation();
    }
    const pinKey = await computePinKey(stationId, pin);
    const accessPath = `stations/${stationId}/access/${pinKey}`;
    let snap;
    try {
      snap = await getDoc(doc(db, 'stations', stationId, 'access', pinKey));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, accessPath);
    }

    if (!snap.exists()) {
      throw new Error('Incorrect station PIN.');
    }

    const data = snap.data();
    const adminToken = String(data.adminToken || '');
    const staffToken = String(data.staffToken || '');
    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { stationId, adminToken, staffToken, snapshot };
  },

  async fetchStation(
    stationId: string,
    opts?: { hostAuth?: HostAuth | null; ownerToken?: string | null; mode?: 'display' | 'customer' }
  ): Promise<{ role: string; staffToken?: string; snapshot: StationSnapshot }> {
    if (stationId === DEMO_STATION_ID) {
      await ensureDemoStation();
    }

    const stationPath = `stations/${stationId}`;
    let stationSnap;
    try {
      stationSnap = await getDoc(doc(db, 'stations', stationId));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, stationPath);
    }
    if (!stationSnap.exists()) {
      throw new Error('Station not found.');
    }

    const station = stationSnap.data() as FirestoreStationDoc;

    if (opts?.mode === 'display') {
      const { snapshot } = await loadStationWithTickets(stationId, 'display');
      return { role: 'display', snapshot };
    }

    if (opts?.hostAuth !== undefined) {
      const hostResult = await resolveHostRole(stationId, station, opts.hostAuth);
      if (hostResult.role) {
        const { snapshot } = await loadStationWithTickets(stationId, 'host');
        return { role: hostResult.role, staffToken: hostResult.staffToken, snapshot };
      }
      const { snapshot } = await loadStationWithTickets(stationId, 'display');
      return { role: 'guest', snapshot };
    }

    const customerAuth = loadCustomerAuth(stationId);
    const { snapshot } = await loadStationWithTickets(
      stationId,
      'customer',
      customerAuth?.ticketId ?? null
    );
    return { role: 'customer', snapshot };
  },

  async joinQueue(
    stationId: string,
    payload: {
      ownerToken?: string | null;
      info?: string;
      qrToken?: string | null;
      viaManualCode?: boolean;
    }
  ): Promise<{
    ticketId: string;
    ownerToken: string;
    restored: boolean;
    snapshot: StationSnapshot;
  }> {
    if (stationId === DEMO_STATION_ID) {
      await ensureDemoStation();
    }

    // Check if existing ticket on this device is still active
    const existingCustomer = loadCustomerAuth(stationId);
    if (existingCustomer && (!payload.ownerToken || payload.ownerToken === existingCustomer.ownerToken)) {
      const existingSnap = await getDoc(
        doc(db, 'stations', stationId, 'tickets', existingCustomer.ticketId)
      );
      if (existingSnap.exists()) {
        const tk = existingSnap.data() as FirestoreTicketDoc;
        if (tk.status === 'waiting' || tk.status === 'serving') {
          const { snapshot } = await loadStationWithTickets(
            stationId,
            'customer',
            existingCustomer.ticketId
          );
          return {
            ticketId: existingCustomer.ticketId,
            ownerToken: existingCustomer.ownerToken,
            restored: true,
            snapshot,
          };
        }
      }
    }

    const ticketId = randomId('tk', 10);
    const ownerToken = randomId('own', 14);
    const ownerUid = getVerifiedUid();
    const initialInfo = (payload.info ?? '').trim().slice(0, 140);
    const stationRef = doc(db, 'stations', stationId);
    const ticketRef = doc(db, 'stations', stationId, 'tickets', ticketId);
    const noteRef = doc(db, 'stations', stationId, 'ticketNotes', ticketId);

    try {
      await runTransaction(db, async (tx) => {
        const stSnap = await tx.get(stationRef);
        if (!stSnap.exists()) {
          throw new Error('Queue station not found.');
        }
        const st = stSnap.data() as FirestoreStationDoc;
        if (st.status === 'closed') {
          throw new Error('This queue session has closed.');
        }
        if (st.status === 'paused') {
          throw new Error('This queue is temporarily paused for new visitors.');
        }
        if (
          st.rotatingQrEnabled &&
          !payload.viaManualCode &&
          st.currentQrToken &&
          payload.qrToken !== st.currentQrToken
        ) {
          throw new Error('This QR code expired. Please scan the live screen QR again.');
        }

        const nextNumber = st.lastIssuedNumber + 1;
        const nextWaiting = st.waitingCount + 1;
        const now = Date.now();

        tx.update(stationRef, {
          lastIssuedNumber: nextNumber,
          waitingCount: nextWaiting,
          stats: {
            ...st.stats,
            totalJoined: st.stats.totalJoined + 1,
          },
          lastActivityAt: now,
          updatedAt: serverTimestamp(),
        });

        tx.update(doc(db, 'joinCodes', st.joinCode), {
          status: st.status,
          waitingCount: nextWaiting,
          updatedAt: serverTimestamp(),
        });

        tx.set(ticketRef, {
          id: ticketId,
          stationId,
          number: nextNumber,
          status: 'waiting' as TicketStatus,
          priority: false,
          isWalkIn: false,
          counter: null,
          sortOrder: nextNumber * 1000,
          joinedAt: now,
          calledAt: null,
          completedAt: null,
          verification: null,
          ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(noteRef, {
          ticketId,
          stationId,
          info: initialInfo,
          ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('closed') ||
          err.message.includes('paused') ||
          err.message.includes('expired') ||
          err.message.includes('not found'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, `stations/${stationId}/tickets/${ticketId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'customer', ticketId);
    return { ticketId, ownerToken, restored: false, snapshot };
  },

  async updateTicketInfo(
    stationId: string,
    ticketId: string,
    info: string,
    _auth?: { ownerToken?: string; hostAuth?: HostAuth }
  ): Promise<{ ok: boolean; snapshot: StationSnapshot }> {
    const cleanInfo = info.trim().slice(0, 140);
    const notePath = `stations/${stationId}/ticketNotes/${ticketId}`;
    const noteRef = doc(db, 'stations', stationId, 'ticketNotes', ticketId);
    try {
      const existingNote = await getDoc(noteRef);
      if (existingNote.exists()) {
        await updateDoc(noteRef, {
          info: cleanInfo,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(noteRef, {
          ticketId,
          stationId,
          info: cleanInfo,
          ownerUid: getVerifiedUid(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, notePath);
    }

    const role = _auth?.hostAuth ? 'host' : 'customer';
    const { snapshot } = await loadStationWithTickets(stationId, role, ticketId);
    return { ok: true, snapshot };
  },

  async stepBackTicket(
    stationId: string,
    ticketId: string,
    _ownerToken: string
  ): Promise<{ ok: boolean; snapshot: StationSnapshot }> {
    const { tickets } = await loadStationWithTickets(stationId, 'customer', ticketId);
    const waiting = tickets
      .filter((t) => t.status === 'waiting')
      .sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number);
    const idx = waiting.findIndex((t) => t.id === ticketId);
    if (idx === -1 || idx >= waiting.length - 1) {
      throw new Error('There is nobody behind you to swap with right now.');
    }

    const current = waiting[idx];
    const behind = waiting[idx + 1];
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', stationId, 'tickets', current.id), {
      sortOrder: behind.sortOrder,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'stations', stationId, 'tickets', behind.id), {
      sortOrder: current.sortOrder,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}/tickets/${ticketId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'customer', ticketId);
    return { ok: true, snapshot };
  },

  async leaveTicket(
    stationId: string,
    ticketId: string,
    _ownerToken: string
  ): Promise<{ ok: boolean; snapshot: StationSnapshot }> {
    const stationRef = doc(db, 'stations', stationId);
    const ticketRef = doc(db, 'stations', stationId, 'tickets', ticketId);
    try {
      await runTransaction(db, async (tx) => {
        const [stSnap, tkSnap] = await Promise.all([tx.get(stationRef), tx.get(ticketRef)]);
        if (!stSnap.exists() || !tkSnap.exists()) throw new Error('Ticket not found.');
        const st = stSnap.data() as FirestoreStationDoc;
        const tk = tkSnap.data() as FirestoreTicketDoc;
        if (tk.status !== 'waiting') return;

        const now = Date.now();
        const nextWaiting = Math.max(0, st.waitingCount - 1);
        tx.update(ticketRef, {
          status: 'left' as TicketStatus,
          completedAt: now,
          updatedAt: serverTimestamp(),
        });
        tx.update(stationRef, {
          waitingCount: nextWaiting,
          stats: {
            ...st.stats,
            totalLeft: st.stats.totalLeft + 1,
          },
          lastActivityAt: now,
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'joinCodes', st.joinCode), {
          status: st.status,
          waitingCount: nextWaiting,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}/tickets/${ticketId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'customer', ticketId);
    return { ok: true, snapshot };
  },

  async callNext(
    hostAuth: HostAuth,
    counter: string
  ): Promise<{ calledTicketId: string | null; snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const { tickets } = await loadStationWithTickets(stationId, 'host');
    const currentServing = tickets.find((t) => t.status === 'serving' && t.counter === counter) ?? null;
    const nextWaiting =
      tickets
        .filter((t) => t.status === 'waiting')
        .sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number)[0] ?? null;

    if (!currentServing && !nextWaiting) {
      const { snapshot } = await loadStationWithTickets(stationId, 'host');
      return { calledTicketId: null, snapshot };
    }

    const stationRef = doc(db, 'stations', stationId);
    try {
      await runTransaction(db, async (tx) => {
        const curRef = currentServing
          ? doc(db, 'stations', stationId, 'tickets', currentServing.id)
          : null;
        const nextRef = nextWaiting
          ? doc(db, 'stations', stationId, 'tickets', nextWaiting.id)
          : null;

        const [stSnap, curSnap, nextSnap] = await Promise.all([
          tx.get(stationRef),
          curRef ? tx.get(curRef) : Promise.resolve(null),
          nextRef ? tx.get(nextRef) : Promise.resolve(null),
        ]);

        if (!stSnap.exists()) throw new Error('Station not found.');
        const st = stSnap.data() as FirestoreStationDoc;
        const now = Date.now();

        let nextServed = st.stats.totalServed;
        let nextSamples = [...st.serveSamples];
        let nextAvg = st.avgServeSeconds;

        if (curRef && curSnap && curSnap.exists() && (curSnap.data() as FirestoreTicketDoc).status === 'serving') {
          const curData = curSnap.data() as FirestoreTicketDoc;
          tx.update(curRef, {
            status: 'completed' as TicketStatus,
            completedAt: now,
            updatedAt: serverTimestamp(),
          });
          nextServed += 1;
          const started = curData.calledAt ?? curData.joinedAt;
          const durSec = Math.max(30, Math.min(7200, Math.round((now - started) / 1000)));
          nextSamples = [...nextSamples, durSec].slice(-30);
          nextAvg = Math.max(
            30,
            Math.min(
              7200,
              Math.round(nextSamples.reduce((acc, v) => acc + v, 0) / nextSamples.length)
            )
          );
        }

        let nextWaitingCount = st.waitingCount;
        if (nextRef && nextSnap && nextSnap.exists() && (nextSnap.data() as FirestoreTicketDoc).status === 'waiting') {
          const nextData = nextSnap.data() as FirestoreTicketDoc;
          tx.update(nextRef, {
            status: 'serving' as TicketStatus,
            counter: counter.slice(0, 40),
            calledAt: now,
            verification: buildVerificationBadge(nextData.id, nextData.number, now),
            updatedAt: serverTimestamp(),
          });
          nextWaitingCount = Math.max(0, nextWaitingCount - 1);
        }

        tx.update(stationRef, {
          waitingCount: nextWaitingCount,
          avgServeSeconds: nextAvg,
          serveSamples: nextSamples,
          stats: {
            ...st.stats,
            totalServed: nextServed,
          },
          lastActivityAt: now,
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'joinCodes', st.joinCode), {
          status: st.status,
          waitingCount: nextWaitingCount,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stations/${stationId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { calledTicketId: nextWaiting?.id ?? null, snapshot };
  },

  async addWalkIn(
    hostAuth: HostAuth,
    info: string,
    priority: boolean
  ): Promise<{ ticketId: string; snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const { tickets } = await loadStationWithTickets(stationId, 'host');
    const waiting = tickets.filter((t) => t.status === 'waiting');
    const minSort = waiting.length > 0 ? Math.min(...waiting.map((t) => t.sortOrder)) : 1000;
    const maxSort = waiting.length > 0 ? Math.max(...waiting.map((t) => t.sortOrder)) : 0;

    const ticketId = randomId('tk', 10);
    const cleanInfo = (info.trim() || (priority ? 'Priority Walk-in' : 'Walk-in Visitor')).slice(
      0,
      140
    );
    const stationRef = doc(db, 'stations', stationId);

    try {
      await runTransaction(db, async (tx) => {
        const stSnap = await tx.get(stationRef);
        if (!stSnap.exists()) throw new Error('Station not found.');
        const st = stSnap.data() as FirestoreStationDoc;
        if (st.status === 'closed') throw new Error('Session is closed.');

        const nextNumber = st.lastIssuedNumber + 1;
        const nextWaiting = st.waitingCount + 1;
        const now = Date.now();
        const sortOrder = priority ? minSort - 1000 : Math.max(maxSort + 1000, nextNumber * 1000);

        tx.update(stationRef, {
          lastIssuedNumber: nextNumber,
          waitingCount: nextWaiting,
          stats: {
            ...st.stats,
            totalJoined: st.stats.totalJoined + 1,
          },
          lastActivityAt: now,
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'joinCodes', st.joinCode), {
          status: st.status,
          waitingCount: nextWaiting,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'stations', stationId, 'tickets', ticketId), {
          id: ticketId,
          stationId,
          number: nextNumber,
          status: 'waiting' as TicketStatus,
          priority: Boolean(priority),
          isWalkIn: true,
          counter: null,
          sortOrder,
          joinedAt: now,
          calledAt: null,
          completedAt: null,
          verification: null,
          ownerUid: getVerifiedUid(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'stations', stationId, 'ticketNotes', ticketId), {
          ticketId,
          stationId,
          info: cleanInfo,
          ownerUid: getVerifiedUid(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `stations/${stationId}/tickets/${ticketId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { ticketId, snapshot };
  },

  async ticketAction(
    hostAuth: HostAuth,
    ticketId: string,
    action: 'complete' | 'skip' | 'push_back' | 'call_specific',
    counter?: string
  ): Promise<{ snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const { tickets } = await loadStationWithTickets(stationId, 'host');
    const waiting = tickets
      .filter((t) => t.status === 'waiting' && t.id !== ticketId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number);
    const activeAtCounter =
      counter && action === 'call_specific'
        ? tickets.find((t) => t.status === 'serving' && t.counter === counter && t.id !== ticketId)
        : null;

    const stationRef = doc(db, 'stations', stationId);
    const ticketRef = doc(db, 'stations', stationId, 'tickets', ticketId);

    try {
      await runTransaction(db, async (tx) => {
        const [stSnap, tkSnap] = await Promise.all([tx.get(stationRef), tx.get(ticketRef)]);
        if (!stSnap.exists() || !tkSnap.exists()) throw new Error('Ticket not found.');
        const st = stSnap.data() as FirestoreStationDoc;
        const tk = tkSnap.data() as FirestoreTicketDoc;
        const now = Date.now();

        let nextWaiting = st.waitingCount;
        let nextServed = st.stats.totalServed;
        let nextSkipped = st.stats.totalSkipped;
        let nextSamples = [...st.serveSamples];
        let nextAvg = st.avgServeSeconds;

        if (action === 'complete') {
          if (tk.status === 'waiting') nextWaiting = Math.max(0, nextWaiting - 1);
          tx.update(ticketRef, {
            status: 'completed' as TicketStatus,
            completedAt: now,
            updatedAt: serverTimestamp(),
          });
          nextServed += 1;
          const started = tk.calledAt ?? tk.joinedAt;
          const durSec = Math.max(30, Math.min(7200, Math.round((now - started) / 1000)));
          nextSamples = [...nextSamples, durSec].slice(-30);
          nextAvg = Math.max(
            30,
            Math.min(7200, Math.round(nextSamples.reduce((a, b) => a + b, 0) / nextSamples.length))
          );
        } else if (action === 'skip') {
          if (tk.status === 'waiting') nextWaiting = Math.max(0, nextWaiting - 1);
          tx.update(ticketRef, {
            status: 'skipped' as TicketStatus,
            completedAt: now,
            updatedAt: serverTimestamp(),
          });
          nextSkipped += 1;
        } else if (action === 'push_back') {
          // Place 2 spots back in waiting line
          let targetSort = now;
          if (waiting.length === 0) {
            targetSort = tk.sortOrder + 1000;
          } else if (waiting.length <= 2) {
            targetSort = waiting[waiting.length - 1].sortOrder + 1000;
          } else {
            targetSort = (waiting[1].sortOrder + waiting[2].sortOrder) / 2;
          }
          if (tk.status === 'serving') nextWaiting += 1;
          tx.update(ticketRef, {
            status: 'waiting' as TicketStatus,
            counter: null,
            calledAt: null,
            verification: null,
            sortOrder: targetSort,
            updatedAt: serverTimestamp(),
          });
        } else if (action === 'call_specific') {
          const targetCounter = (counter || st.counters[0] || 'Counter 1').slice(0, 40);
          if (activeAtCounter) {
            tx.update(doc(db, 'stations', stationId, 'tickets', activeAtCounter.id), {
              status: 'completed' as TicketStatus,
              completedAt: now,
              updatedAt: serverTimestamp(),
            });
            nextServed += 1;
          }
          if (tk.status === 'waiting') nextWaiting = Math.max(0, nextWaiting - 1);
          tx.update(ticketRef, {
            status: 'serving' as TicketStatus,
            counter: targetCounter,
            calledAt: now,
            verification: buildVerificationBadge(tk.id, tk.number, now),
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(stationRef, {
          waitingCount: nextWaiting,
          avgServeSeconds: nextAvg,
          serveSamples: nextSamples,
          stats: {
            ...st.stats,
            totalServed: nextServed,
            totalSkipped: nextSkipped,
          },
          lastActivityAt: now,
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'joinCodes', st.joinCode), {
          status: st.status,
          waitingCount: nextWaiting,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}/tickets/${ticketId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { snapshot };
  },

  async setAnnouncement(hostAuth: HostAuth, text: string): Promise<{ snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const trimmed = text.trim().slice(0, 160);
    const now = Date.now();
    try {
      await updateDoc(doc(db, 'stations', stationId), {
        announcement: trimmed ? { text: trimmed, updatedAt: now } : null,
        lastActivityAt: now,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}`);
    }
    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { snapshot };
  },

  async updateSettings(
    hostAuth: HostAuth,
    settings: { status?: 'active' | 'paused'; counters?: string[]; rotatingQrEnabled?: boolean }
  ): Promise<{ snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const stationRef = doc(db, 'stations', stationId);
    try {
      await runTransaction(db, async (tx) => {
        const stSnap = await tx.get(stationRef);
        if (!stSnap.exists()) throw new Error('Station not found.');
        const st = stSnap.data() as FirestoreStationDoc;
        const now = Date.now();
        const updates: Record<string, unknown> = {
          lastActivityAt: now,
          updatedAt: serverTimestamp(),
        };

        if (settings.status) {
          updates.status = settings.status;
          tx.update(doc(db, 'joinCodes', st.joinCode), {
            status: settings.status,
            waitingCount: st.waitingCount,
            updatedAt: serverTimestamp(),
          });
        }
        if (settings.counters) {
          const clean = settings.counters
            .map((c) => c.trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 20);
          if (clean.length > 0) updates.counters = clean;
        }
        if (typeof settings.rotatingQrEnabled === 'boolean') {
          updates.rotatingQrEnabled = settings.rotatingQrEnabled;
          updates.currentQrToken = settings.rotatingQrEnabled ? randomId('qr', 8) : null;
          updates.qrTokenExpiresAt = settings.rotatingQrEnabled ? now + 60_000 : null;
        }

        tx.update(stationRef, updates);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { snapshot };
  },

  async rotateQrToken(stationId: string): Promise<void> {
    const now = Date.now();
    try {
      await updateDoc(doc(db, 'stations', stationId), {
        currentQrToken: randomId('qr', 8),
        qrTokenExpiresAt: now + 60_000,
        lastActivityAt: now,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore background rotation hiccups when offline
    }
  },

  async endSession(
    hostAuth: HostAuth
  ): Promise<{ summary: EndSessionSummary; snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const { station, tickets } = await loadStationWithTickets(stationId, 'host');
    const now = Date.now();
    const durationMin = Math.max(1, Math.round((now - station.sessionStartedAt) / 60_000));
    const currentHour = new Date(now).getHours();

    const summary: EndSessionSummary = {
      stationId: station.id,
      stationName: station.name,
      sessionDurationMinutes: durationMin,
      totalServed: station.stats.totalServed,
      totalSkipped: station.stats.totalSkipped,
      totalLeft: station.stats.totalLeft,
      avgServeSeconds: station.avgServeSeconds,
      peakHourLabel: formatHourLabel(currentHour),
      endedAt: now,
      reusable: station.reusable,
    };

    // Permanently wipe all tickets and private verification notes in batches
    const notesSnap = await getDocs(
      query(collection(db, 'stations', stationId, 'ticketNotes'), where('stationId', '==', stationId))
    );

    const refsToDelete = [
      ...tickets.map((t) => doc(db, 'stations', stationId, 'tickets', t.id)),
      ...notesSnap.docs.map((d) => d.ref),
    ];

    const chunkSize = 400;
    for (let i = 0; i < refsToDelete.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + chunkSize)) {
        batch.delete(ref);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `stations/${stationId}/tickets`);
      }
    }

    const closeBatch = writeBatch(db);
    closeBatch.update(doc(db, 'stations', stationId), {
      status: 'closed' as StationStatus,
      announcement: null,
      waitingCount: 0,
      lastSummary: summary,
      lastActivityAt: now,
      updatedAt: serverTimestamp(),
    });
    closeBatch.update(doc(db, 'joinCodes', station.joinCode), {
      status: 'closed' as StationStatus,
      waitingCount: 0,
      updatedAt: serverTimestamp(),
    });

    try {
      await closeBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { summary, snapshot };
  },

  async reopenSession(hostAuth: HostAuth): Promise<{ snapshot: StationSnapshot }> {
    const { stationId } = hostAuth;
    const { station } = await loadStationWithTickets(stationId, 'host');
    const now = Date.now();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stations', stationId), {
      status: 'active' as StationStatus,
      announcement: null,
      lastIssuedNumber: 0,
      waitingCount: 0,
      serveSamples: [],
      sessionStartedAt: now,
      lastActivityAt: now,
      stats: {
        totalJoined: 0,
        totalServed: 0,
        totalSkipped: 0,
        totalLeft: 0,
      },
      lastSummary: null,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'joinCodes', station.joinCode), {
      status: 'active' as StationStatus,
      waitingCount: 0,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}`);
    }

    const { snapshot } = await loadStationWithTickets(stationId, 'host');
    return { snapshot };
  },
};
