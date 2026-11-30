import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerificationBadge,
  callNextTicket,
  computeCustomerPosition,
  createInitialServerStation,
  createStationSnapshot,
  endSessionAndWipe,
  enqueueTicket,
  formatHourLabel,
  mutateTicketStatus,
  reopenStationSession,
  stepBackOneSpot,
} from './queueLogic';

function makeTestStation(now = 1_760_000_000_000) {
  return createInitialServerStation({
    id: 'clinic-1',
    joinCode: '4829',
    name: 'City Dental Clinic',
    category: 'Clinic',
    promptLabel: 'Patient name & visit reason',
    reusable: true,
    adminToken: 'admin_secret',
    staffToken: 'staff_secret',
    pinHash: 'hash_1234',
    counters: ['Room 1', 'Room 2'],
    rotatingQrEnabled: false,
    now,
  });
}

test('enqueueTicket assigns sequential numbers and orders priority tickets ahead of standard tickets without renumbering', () => {
  const now = 1_760_000_000_000;
  const station = makeTestStation(now);

  const t1 = enqueueTicket(station, {
    id: 't1',
    info: 'Amina',
    ownerToken: 'tok1',
    isWalkIn: false,
    priority: false,
    now,
  });
  const t2 = enqueueTicket(station, {
    id: 't2',
    info: 'Rafiq',
    ownerToken: 'tok2',
    isWalkIn: false,
    priority: false,
    now: now + 1000,
  });
  const urgent = enqueueTicket(station, {
    id: 't3',
    info: 'Senior Citizen - Urgent',
    ownerToken: null,
    isWalkIn: true,
    priority: true,
    now: now + 2000,
  });

  assert.equal(t1.number, 1);
  assert.equal(t2.number, 2);
  assert.equal(urgent.number, 3);
  // Queue order must place urgent (#3) first without changing #1 or #2
  assert.deepEqual(
    station.tickets.map((t) => t.number),
    [3, 1, 2]
  );
});

test('callNextTicket advances queue per counter, generates matching verification badge, and updates rolling average serve time', () => {
  const now = 1_760_000_000_000;
  const station = makeTestStation(now);

  enqueueTicket(station, { id: 't1', info: 'Amina', ownerToken: 'tok1', isWalkIn: false, priority: false, now });
  enqueueTicket(station, { id: 't2', info: 'Rafiq', ownerToken: 'tok2', isWalkIn: false, priority: false, now: now + 1000 });
  enqueueTicket(station, { id: 't3', info: 'Nadia', ownerToken: 'tok3', isWalkIn: false, priority: false, now: now + 2000 });

  // Room 1 calls #1
  const firstCall = callNextTicket(station, 'Room 1', now + 10_000);
  assert.equal(firstCall.completedTicket, null);
  assert.equal(firstCall.calledTicket?.number, 1);
  assert.equal(firstCall.calledTicket?.counter, 'Room 1');
  assert.ok(firstCall.calledTicket?.verification?.code.startsWith('V-'));

  // Room 2 calls #2 concurrently (multi-counter routing)
  const secondCall = callNextTicket(station, 'Room 2', now + 20_000);
  assert.equal(secondCall.calledTicket?.number, 2);
  assert.equal(secondCall.calledTicket?.counter, 'Room 2');

  // Room 1 calls next after 120 seconds -> completes #1 and calls #3
  const thirdCall = callNextTicket(station, 'Room 1', now + 130_000);
  assert.equal(thirdCall.completedTicket?.number, 1);
  assert.equal(thirdCall.completedTicket?.status, 'completed');
  assert.equal(thirdCall.calledTicket?.number, 3);
  assert.equal(station.stats.totalServed, 1);
  assert.equal(station.avgServeSeconds, 120);
});

test('push_back returns serving ticket 2 spots back in waiting queue and stepBackOneSpot swaps waiting position', () => {
  const now = 1_760_000_000_000;
  const station = makeTestStation(now);

  for (let i = 1; i <= 4; i++) {
    enqueueTicket(station, {
      id: `t${i}`,
      info: `Guest ${i}`,
      ownerToken: `tok${i}`,
      isWalkIn: false,
      priority: false,
      now: now + i * 1000,
    });
  }

  callNextTicket(station, 'Room 1', now + 10_000); // #1 serving, waiting: [2, 3, 4]
  mutateTicketStatus(station, 't1', 'push_back', now + 15_000);

  const waitingNumbers = station.tickets
    .filter((t) => t.status === 'waiting')
    .map((t) => t.number);
  assert.deepEqual(waitingNumbers, [2, 3, 1, 4]);

  // Customer #2 steps back 1 spot -> waiting becomes [3, 2, 1, 4]
  const stepped = stepBackOneSpot(station, 't2', now + 20_000);
  assert.equal(stepped, true);
  assert.deepEqual(
    station.tickets.filter((t) => t.status === 'waiting').map((t) => t.number),
    [3, 2, 1, 4]
  );

  // Last person (#4) cannot step back further
  assert.equal(stepBackOneSpot(station, 't4', now + 25_000), false);
});

test('createStationSnapshot enforces strict privacy boundaries between host, customer, and TV display', () => {
  const now = 1_760_000_000_000;
  const station = makeTestStation(now);
  enqueueTicket(station, {
    id: 't1',
    info: 'Tanvir — Blood test',
    ownerToken: 'owner_a',
    isWalkIn: false,
    priority: false,
    now,
  });
  enqueueTicket(station, {
    id: 't2',
    info: 'Farhana — Dental cleaning',
    ownerToken: 'owner_b',
    isWalkIn: false,
    priority: false,
    now: now + 1000,
  });

  const hostSnap = createStationSnapshot(station, 'host', now + 5000);
  assert.equal(hostSnap.tickets[0].info, 'Tanvir — Blood test');
  assert.equal(hostSnap.tickets[1].info, 'Farhana — Dental cleaning');

  const customerASnap = createStationSnapshot(station, 'customer', now + 5000, 'owner_a');
  assert.equal(customerASnap.tickets[0].info, 'Tanvir — Blood test');
  assert.equal(customerASnap.tickets[1].info, undefined);

  const tvSnap = createStationSnapshot(station, 'display', now + 5000);
  assert.equal(tvSnap.tickets[0].info, undefined);
  assert.equal(tvSnap.tickets[1].info, undefined);

  const posB = computeCustomerPosition(customerASnap, 't2');
  assert.equal(posB?.peopleAhead, 1);
  assert.equal(posB?.canStepBack, false);
});

test('endSessionAndWipe produces summary and permanently wipes tickets; reopenStationSession resets to #1', () => {
  const now = 1_760_000_000_000;
  const station = makeTestStation(now);

  enqueueTicket(station, { id: 't1', info: 'Private Patient A', ownerToken: 'a', isWalkIn: false, priority: false, now });
  enqueueTicket(station, { id: 't2', info: 'Private Patient B', ownerToken: 'b', isWalkIn: false, priority: false, now: now + 1000 });
  callNextTicket(station, 'Room 1', now + 2000);
  mutateTicketStatus(station, 't1', 'complete', now + 122_000);
  mutateTicketStatus(station, 't2', 'skip', now + 125_000);

  const summary = endSessionAndWipe(station, now + 600_000);
  assert.equal(summary.totalServed, 1);
  assert.equal(summary.totalSkipped, 1);
  assert.equal(summary.sessionDurationMinutes, 10);
  assert.equal(station.tickets.length, 0);
  assert.equal(station.status, 'closed');

  reopenStationSession(station, now + 900_000);
  assert.equal(station.status, 'active');
  assert.equal(station.lastIssuedNumber, 0);
  const freshTicket = enqueueTicket(station, {
    id: 't_day2',
    info: 'Morning Guest',
    ownerToken: 'c',
    isWalkIn: false,
    priority: false,
    now: now + 905_000,
  });
  assert.equal(freshTicket.number, 1);
});

test('verification badge determinism and hour formatting', () => {
  const b1 = buildVerificationBadge('abc', 4, 1700000000);
  const b2 = buildVerificationBadge('abc', 4, 1700000000);
  assert.deepEqual(b1, b2);
  assert.equal(formatHourLabel(0), '12:00 AM');
  assert.equal(formatHourLabel(12), '12:00 PM');
  assert.equal(formatHourLabel(15), '3:00 PM');
});
