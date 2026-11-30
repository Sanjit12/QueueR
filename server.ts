import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import {
  callNextTicket,
  createInitialServerStation,
  createStationSnapshot,
  endSessionAndWipe,
  enqueueTicket,
  mutateTicketStatus,
  reopenStationSession,
  stepBackOneSpot,
} from './src/shared/queueLogic';
import type { ServerStation, StationCategory } from './src/shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours auto-cleanup
const ROTATING_QR_INTERVAL_MS = 60 * 1000; // 60 seconds

// Authoritative in-memory store (ephemeral by design)
const stations = new Map<string, ServerStation>();
const joinCodeToId = new Map<string, string>();
const previousQrTokens = new Map<string, { token: string; validUntil: number }>();

// Lightweight sliding-window rate limiter per IP
const ipHits = new Map<string, number[]>();
function isRateLimited(ip: string, limit = 40, windowMs = 60_000): boolean {
  const now = Date.now();
  const list = (ipHits.get(ip) ?? []).filter((ts) => now - ts < windowMs);
  list.push(now);
  ipHits.set(ip, list);
  return list.length > limit;
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(pin, salt, 32);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function generateJoinCode(): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    const code = String(crypto.randomInt(1000, 10000));
    if (!joinCodeToId.has(code)) return code;
  }
  return String(crypto.randomInt(10000, 99999));
}

function slugifyId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const suffix = crypto.randomBytes(2).toString('hex');
  const candidate = base ? `${base}-${suffix}` : `q-${suffix}`;
  return stations.has(candidate) ? `${candidate}-${crypto.randomBytes(1).toString('hex')}` : candidate;
}

function refreshRotatingToken(station: ServerStation, now: number): boolean {
  if (!station.rotatingQrEnabled) return false;
  if (!station.currentQrToken || !station.qrTokenExpiresAt || now >= station.qrTokenExpiresAt) {
    if (station.currentQrToken) {
      previousQrTokens.set(station.id, {
        token: station.currentQrToken,
        validUntil: now + 30_000, // 30s grace period for mid-scan users
      });
    }
    station.currentQrToken = crypto.randomBytes(4).toString('hex');
    station.qrTokenExpiresAt = now + ROTATING_QR_INTERVAL_MS;
    return true;
  }
  return false;
}

function resolveStation(idOrCode: string): ServerStation | undefined {
  const trimmed = idOrCode.trim();
  const byId = stations.get(trimmed);
  if (byId) return byId;
  const mappedId = joinCodeToId.get(trimmed);
  if (mappedId) return stations.get(mappedId);
  return undefined;
}

// WebSocket room tracking
interface ClientConn {
  ws: WebSocket;
  stationId: string;
  audience: 'host' | 'customer' | 'display';
  ownerToken: string | null;
}

const roomClients = new Map<string, Set<ClientConn>>();

function addClientToRoom(conn: ClientConn): void {
  let set = roomClients.get(conn.stationId);
  if (!set) {
    set = new Set();
    roomClients.set(conn.stationId, set);
  }
  set.add(conn);
}

function removeClientFromRoom(conn: ClientConn): void {
  const set = roomClients.get(conn.stationId);
  if (!set) return;
  set.delete(conn);
  if (set.size === 0) roomClients.delete(conn.stationId);
}

function broadcastStation(station: ServerStation): void {
  const clients = roomClients.get(station.id);
  if (!clients || clients.size === 0) return;
  const now = Date.now();
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const snap = createStationSnapshot(station, client.audience, now, client.ownerToken);
    client.ws.send(JSON.stringify({ type: 'station:state', payload: snap }));
  }
}

function seedDemoStation(): void {
  const now = Date.now();
  const demoId = 'city-care';
  const demoCode = '1024';
  const station = createInitialServerStation({
    id: demoId,
    joinCode: demoCode,
    name: 'City Care Clinic',
    category: 'Clinic',
    promptLabel: 'Patient name & reason for visit',
    reusable: true,
    adminToken: 'demo_admin_token_city_care',
    staffToken: 'demo_staff_token_city_care',
    pinHash: hashPin('1234'),
    counters: ['Room 1', 'Room 2'],
    rotatingQrEnabled: false,
    now: now - 45 * 60 * 1000,
  });

  enqueueTicket(station, {
    id: 'demo_t1',
    info: 'Amina Rahman — Blood pressure follow-up',
    ownerToken: 'demo_owner_1',
    isWalkIn: false,
    priority: false,
    now: now - 22 * 60 * 1000,
  });
  enqueueTicket(station, {
    id: 'demo_t2',
    info: 'Kamrul Hasan — Lab report review',
    ownerToken: 'demo_owner_2',
    isWalkIn: false,
    priority: false,
    now: now - 16 * 60 * 1000,
  });
  enqueueTicket(station, {
    id: 'demo_t3',
    info: 'Mrs. Siddiqua (Walk-in) — Prescription refill',
    ownerToken: null,
    isWalkIn: true,
    priority: false,
    now: now - 9 * 60 * 1000,
  });

  // Put #1 currently serving at Room 1
  callNextTicket(station, 'Room 1', now - 4 * 60 * 1000);
  station.stats.totalServed = 11;
  station.avgServeSeconds = 210;
  station.serveSamples = [180, 240, 195, 215, 220];

  stations.set(demoId, station);
  joinCodeToId.set(demoCode, demoId);
}

function authorizeHostOrStaff(
  req: express.Request,
  station: ServerStation,
  requireAdminOnly = false
): 'admin' | 'staff' | null {
  const adminToken = req.header('x-admin-token');
  const staffToken = req.header('x-staff-token');
  if (adminToken && adminToken === station.adminToken) return 'admin';
  if (!requireAdminOnly && staffToken && staffToken === station.staffToken) return 'staff';
  return null;
}

const VALID_CATEGORIES = new Set<StationCategory>([
  'Clinic',
  'Service Counter',
  'Store',
  'Salon',
  'Office',
]);

async function startServer() {
  seedDemoStation();

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Periodic rotating QR refresh (every 10s check) & 24h TTL cleanup
  setInterval(() => {
    const now = Date.now();
    for (const [id, station] of stations.entries()) {
      if (id !== 'city-care' && now - station.lastActivityAt > TTL_MS) {
        if (station.reusable) {
          if (station.status !== 'closed') {
            endSessionAndWipe(station, now);
            broadcastStation(station);
          }
        } else {
          joinCodeToId.delete(station.joinCode);
          stations.delete(id);
        }
        continue;
      }
      if (station.status === 'active' && refreshRotatingToken(station, now)) {
        broadcastStation(station);
      }
    }
  }, 10_000);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeStations: stations.size });
  });

  // Quick lookup by 4-digit code or station ID
  app.get('/api/lookup/:codeOrId', (req, res) => {
    const station = resolveStation(req.params.codeOrId);
    if (!station) {
      res.status(404).json({ error: 'Queue not found. Check the 4-digit code and try again.' });
      return;
    }
    res.json({
      id: station.id,
      joinCode: station.joinCode,
      name: station.name,
      category: station.category,
      status: station.status,
      waitingCount: station.tickets.filter((t) => t.status === 'waiting').length,
      reusable: station.reusable,
      hasPin: Boolean(station.pinHash),
    });
  });

  // Demo host access for the seeded City Care Clinic showcase
  app.post('/api/demo/host-access', (_req, res) => {
    const demo = stations.get('city-care');
    if (!demo) {
      seedDemoStation();
    }
    const station = stations.get('city-care')!;
    res.json({
      stationId: station.id,
      adminToken: station.adminToken,
      staffToken: station.staffToken,
      snapshot: createStationSnapshot(station, 'host', Date.now()),
    });
  });

  // Create a new queue station
  app.post('/api/stations', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip, 30, 60_000)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }

    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Station name must be between 2 and 80 characters.' });
      return;
    }

    const category: StationCategory = VALID_CATEGORIES.has(body.category)
      ? body.category
      : 'Service Counter';
    const promptLabel =
      typeof body.promptLabel === 'string' && body.promptLabel.trim()
        ? body.promptLabel.trim().slice(0, 100)
        : 'Your name or reference note';
    const reusable = Boolean(body.reusable);
    const rotatingQrEnabled = Boolean(body.rotatingQrEnabled);

    const rawPin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
      res.status(400).json({ error: 'Station PIN must be 4 to 6 digits.' });
      return;
    }

    const rawCounters: string[] = Array.isArray(body.counters)
      ? body.counters.filter((c: unknown): c is string => typeof c === 'string')
      : ['Counter 1'];

    const id = slugifyId(name);
    const joinCode = generateJoinCode();
    const adminToken = crypto.randomBytes(24).toString('hex');
    const staffToken = crypto.randomBytes(18).toString('hex');
    const now = Date.now();

    const station = createInitialServerStation({
      id,
      joinCode,
      name,
      category,
      promptLabel,
      reusable,
      adminToken,
      staffToken,
      pinHash: rawPin ? hashPin(rawPin) : null,
      counters: rawCounters,
      rotatingQrEnabled,
      now,
    });

    if (rotatingQrEnabled) {
      refreshRotatingToken(station, now);
    }

    stations.set(id, station);
    joinCodeToId.set(joinCode, id);

    res.status(201).json({
      stationId: id,
      adminToken,
      staffToken,
      snapshot: createStationSnapshot(station, 'host', now),
    });
  });

  // Unlock a reusable station with PIN to regain admin access on a new device
  app.post('/api/stations/:id/unlock', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!station.pinHash) {
      res.status(400).json({ error: 'This station does not have a PIN configured. Use the Backup Admin Link.' });
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin || !verifyPin(pin, station.pinHash)) {
      res.status(403).json({ error: 'Incorrect PIN. Please try again.' });
      return;
    }
    res.json({
      stationId: station.id,
      adminToken: station.adminToken,
      staffToken: station.staffToken,
      snapshot: createStationSnapshot(station, 'host', Date.now()),
    });
  });

  // Get station snapshot (scoped by headers)
  app.get('/api/stations/:id', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Queue session not found or has expired.' });
      return;
    }
    const now = Date.now();
    refreshRotatingToken(station, now);

    const role = authorizeHostOrStaff(req, station, false);
    if (role) {
      res.json({
        role,
        staffToken: role === 'admin' ? station.staffToken : undefined,
        snapshot: createStationSnapshot(station, 'host', now),
      });
      return;
    }

    const ownerToken = req.header('x-ticket-token') || null;
    const mode = req.query.mode === 'display' ? 'display' : 'customer';
    res.json({
      role: mode,
      snapshot: createStationSnapshot(station, mode, now, ownerToken),
    });
  });

  // Customer joins queue (idempotent if existing ownerToken has an active ticket)
  app.post('/api/stations/:id/join', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip, 45, 60_000)) {
      res.status(429).json({ error: 'Too many join attempts. Please wait a moment.' });
      return;
    }

    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Queue session not found.' });
      return;
    }

    const existingOwnerToken =
      typeof req.body?.ownerToken === 'string' && req.body.ownerToken.trim()
        ? req.body.ownerToken.trim()
        : null;

    // Restore existing active ticket if user rescans or reloads
    if (existingOwnerToken) {
      const existing = station.tickets.find(
        (t) =>
          t.ownerToken === existingOwnerToken &&
          (t.status === 'waiting' || t.status === 'serving')
      );
      if (existing) {
        res.json({
          ticketId: existing.id,
          ownerToken: existingOwnerToken,
          restored: true,
          snapshot: createStationSnapshot(station, 'customer', Date.now(), existingOwnerToken),
        });
        return;
      }
    }

    if (station.status === 'closed') {
      res.status(409).json({ error: 'This queue session is currently closed.' });
      return;
    }
    if (station.status === 'paused') {
      res.status(409).json({ error: 'This queue is temporarily paused. Please try again shortly.' });
      return;
    }

    const now = Date.now();
    refreshRotatingToken(station, now);

    // If rotating QR is enabled, enforce token unless joined by manual code entry flag
    if (station.rotatingQrEnabled && !req.body?.viaManualCode) {
      const providedQr = typeof req.body?.qrToken === 'string' ? req.body.qrToken.trim() : '';
      const prev = previousQrTokens.get(station.id);
      const matchesCurrent = providedQr && providedQr === station.currentQrToken;
      const matchesGrace = prev && now <= prev.validUntil && providedQr === prev.token;
      if (!matchesCurrent && !matchesGrace) {
        res.status(403).json({
          error: 'This QR code has expired. Please scan the live screen at the station.',
          code: 'QR_EXPIRED',
        });
        return;
      }
    }

    const ownerToken = existingOwnerToken || crypto.randomBytes(18).toString('hex');
    const info = typeof req.body?.info === 'string' ? req.body.info : '';
    const ticketId = `tk_${crypto.randomBytes(6).toString('hex')}`;

    const ticket = enqueueTicket(station, {
      id: ticketId,
      info,
      ownerToken,
      isWalkIn: false,
      priority: false,
      now,
    });

    broadcastStation(station);

    res.status(201).json({
      ticketId: ticket.id,
      ownerToken,
      restored: false,
      snapshot: createStationSnapshot(station, 'customer', now, ownerToken),
    });
  });

  // Customer updates their verification info
  app.patch('/api/stations/:id/tickets/:ticketId/info', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Queue session not found.' });
      return;
    }
    const ownerToken = req.header('x-ticket-token');
    const hostRole = authorizeHostOrStaff(req, station, false);
    const ticket = station.tickets.find((t) => t.id === req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!hostRole && (!ownerToken || ticket.ownerToken !== ownerToken)) {
      res.status(403).json({ error: 'Not authorized to update this ticket.' });
      return;
    }

    const info = typeof req.body?.info === 'string' ? req.body.info.trim().slice(0, 140) : '';
    ticket.info = info;
    station.lastActivityAt = Date.now();
    broadcastStation(station);

    res.json({
      ok: true,
      snapshot: createStationSnapshot(
        station,
        hostRole ? 'host' : 'customer',
        Date.now(),
        ownerToken
      ),
    });
  });

  // Customer steps back 1 spot
  app.post('/api/stations/:id/tickets/:ticketId/step-back', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Queue session not found.' });
      return;
    }
    const ownerToken = req.header('x-ticket-token');
    const ticket = station.tickets.find((t) => t.id === req.params.ticketId);
    if (!ticket || !ownerToken || ticket.ownerToken !== ownerToken) {
      res.status(403).json({ error: 'Not authorized to modify this ticket.' });
      return;
    }
    const moved = stepBackOneSpot(station, ticket.id, Date.now());
    if (!moved) {
      res.status(400).json({ error: 'You are already at the back of the waiting line.' });
      return;
    }
    broadcastStation(station);
    res.json({
      ok: true,
      snapshot: createStationSnapshot(station, 'customer', Date.now(), ownerToken),
    });
  });

  // Customer leaves queue
  app.post('/api/stations/:id/tickets/:ticketId/leave', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Queue session not found.' });
      return;
    }
    const ownerToken = req.header('x-ticket-token');
    const ticket = station.tickets.find((t) => t.id === req.params.ticketId);
    if (!ticket || !ownerToken || ticket.ownerToken !== ownerToken) {
      res.status(403).json({ error: 'Not authorized to modify this ticket.' });
      return;
    }
    mutateTicketStatus(station, ticket.id, 'leave', Date.now());
    broadcastStation(station);
    res.json({
      ok: true,
      snapshot: createStationSnapshot(station, 'customer', Date.now(), ownerToken),
    });
  });

  // Host/Staff: Call next ticket to a counter
  app.post('/api/stations/:id/call-next', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, false)) {
      res.status(403).json({ error: 'Host authorization required.' });
      return;
    }
    if (station.status === 'closed') {
      res.status(409).json({ error: 'Session is closed. Open a new session first.' });
      return;
    }
    const counter = typeof req.body?.counter === 'string' ? req.body.counter : station.counters[0];
    const now = Date.now();
    const result = callNextTicket(station, counter, now);
    broadcastStation(station);
    res.json({
      calledTicketId: result.calledTicket?.id ?? null,
      snapshot: createStationSnapshot(station, 'host', now),
    });
  });

  // Host/Staff: Add manual walk-in or priority insert
  app.post('/api/stations/:id/walk-in', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, false)) {
      res.status(403).json({ error: 'Host authorization required.' });
      return;
    }
    if (station.status === 'closed') {
      res.status(409).json({ error: 'Session is closed.' });
      return;
    }

    const info = typeof req.body?.info === 'string' ? req.body.info.trim() : '';
    const priority = Boolean(req.body?.priority);
    const now = Date.now();
    const ticket = enqueueTicket(station, {
      id: `tk_${crypto.randomBytes(6).toString('hex')}`,
      info: info || (priority ? 'Priority Guest' : 'Walk-in Guest'),
      ownerToken: null,
      isWalkIn: true,
      priority,
      now,
    });
    broadcastStation(station);
    res.status(201).json({
      ticketId: ticket.id,
      snapshot: createStationSnapshot(station, 'host', now),
    });
  });

  // Host/Staff: Mutate a specific ticket (complete, skip, push_back, call_specific)
  app.post('/api/stations/:id/tickets/:ticketId/action', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, false)) {
      res.status(403).json({ error: 'Host authorization required.' });
      return;
    }
    const action = req.body?.action;
    if (!['complete', 'skip', 'push_back', 'call_specific'].includes(action)) {
      res.status(400).json({ error: 'Invalid ticket action.' });
      return;
    }
    const counter = typeof req.body?.counter === 'string' ? req.body.counter : undefined;
    const now = Date.now();
    const updated = mutateTicketStatus(station, req.params.ticketId, action, now, counter);
    if (!updated) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    broadcastStation(station);
    res.json({ snapshot: createStationSnapshot(station, 'host', now) });
  });

  // Host/Staff: Set or clear 1-tap announcement broadcast
  app.post('/api/stations/:id/announcement', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, false)) {
      res.status(403).json({ error: 'Host authorization required.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 160) : '';
    const now = Date.now();
    station.announcement = text ? { text, updatedAt: now } : null;
    station.lastActivityAt = now;
    broadcastStation(station);
    res.json({ snapshot: createStationSnapshot(station, 'host', now) });
  });

  // Host (Admin): Update station settings (status pause/active, counters, rotatingQrEnabled)
  app.patch('/api/stations/:id/settings', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, true)) {
      res.status(403).json({ error: 'Admin authorization required.' });
      return;
    }
    const now = Date.now();
    if (req.body?.status === 'active' || req.body?.status === 'paused') {
      if (station.status !== 'closed') {
        station.status = req.body.status;
      }
    }
    if (Array.isArray(req.body?.counters)) {
      const cleaned = req.body.counters
        .filter((c: unknown): c is string => typeof c === 'string')
        .map((c: string) => c.trim().slice(0, 30))
        .filter(Boolean)
        .slice(0, 8);
      if (cleaned.length > 0) {
        station.counters = Array.from(new Set(cleaned));
      }
    }
    if (typeof req.body?.rotatingQrEnabled === 'boolean') {
      station.rotatingQrEnabled = req.body.rotatingQrEnabled;
      if (station.rotatingQrEnabled) {
        refreshRotatingToken(station, now);
      } else {
        station.currentQrToken = null;
        station.qrTokenExpiresAt = null;
      }
    }
    station.lastActivityAt = now;
    broadcastStation(station);
    res.json({ snapshot: createStationSnapshot(station, 'host', now) });
  });

  // Host (Admin): End session, produce summary, and wipe all tickets immediately
  app.post('/api/stations/:id/end', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, true)) {
      res.status(403).json({ error: 'Admin authorization required to end session.' });
      return;
    }
    const now = Date.now();
    const summary = endSessionAndWipe(station, now);
    broadcastStation(station);
    res.json({
      summary,
      snapshot: createStationSnapshot(station, 'host', now),
    });
  });

  // Host (Admin): Reopen a reusable wall station for a fresh daily session starting at #1
  app.post('/api/stations/:id/reopen', (req, res) => {
    const station = resolveStation(req.params.id);
    if (!station) {
      res.status(404).json({ error: 'Station not found.' });
      return;
    }
    if (!authorizeHostOrStaff(req, station, true)) {
      res.status(403).json({ error: 'Admin authorization required.' });
      return;
    }
    const now = Date.now();
    reopenStationSession(station, now);
    if (station.rotatingQrEnabled) {
      refreshRotatingToken(station, now);
    }
    broadcastStation(station);
    res.json({ snapshot: createStationSnapshot(station, 'host', now) });
  });

  // Create HTTP server & attach WebSocket server on same port (3000)
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, request) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const stationParam = url.searchParams.get('stationId') || '';
    const roleParam = url.searchParams.get('role') || 'customer';
    const tokenParam = url.searchParams.get('token') || '';

    const station = resolveStation(stationParam);
    if (!station) {
      ws.send(JSON.stringify({ type: 'station:error', payload: { error: 'Queue session not found.' } }));
      ws.close();
      return;
    }

    let audience: 'host' | 'customer' | 'display' = 'customer';
    let ownerToken: string | null = null;

    if (roleParam === 'host') {
      if (tokenParam === station.adminToken || tokenParam === station.staffToken) {
        audience = 'host';
      } else {
        audience = 'display';
      }
    } else if (roleParam === 'display') {
      audience = 'display';
    } else {
      audience = 'customer';
      ownerToken = tokenParam || null;
    }

    const conn: ClientConn = { ws, stationId: station.id, audience, ownerToken };
    addClientToRoom(conn);

    // Initial full state sync
    const snap = createStationSnapshot(station, audience, Date.now(), ownerToken);
    ws.send(JSON.stringify({ type: 'station:state', payload: snap }));

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw));
        if (parsed?.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
        } else if (parsed?.type === 'identify' && typeof parsed.ownerToken === 'string' && audience === 'customer') {
          conn.ownerToken = parsed.ownerToken;
          const fresh = stations.get(conn.stationId);
          if (fresh) {
            ws.send(
              JSON.stringify({
                type: 'station:state',
                payload: createStationSnapshot(fresh, 'customer', Date.now(), conn.ownerToken),
              })
            );
          }
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(conn);
    });
  });

  // Frontend serving: Vite middleware in dev, dist/ static in production
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`QueueR server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start QueueR server:', err);
  process.exit(1);
});
