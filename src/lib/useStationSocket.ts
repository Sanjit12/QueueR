import { useEffect, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import type { StationSnapshot } from '../shared/types';
import {
  api,
  buildStationSnapshot,
  ensureDemoStation,
  loadCustomerAuth,
  type FirestoreStationDoc,
  type FirestoreTicketDoc,
} from './api';
import { db, handleFirestoreError, OperationType } from './firebase';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

interface UseStationSocketOptions {
  stationId: string | null;
  role: 'host' | 'customer' | 'display';
  token?: string | null;
  enabled?: boolean;
  onSnapshot?: (snapshot: StationSnapshot) => void;
}

/**
 * Globally scalable real-time station subscription backed by Firebase Firestore `onSnapshot`.
 * Strictly enforces split-collection PII isolation:
 *  - TV Display (`display`) NEVER subscribes to `ticketNotes`.
 *  - Customer (`customer`) ONLY subscribes to their own `ticketNotes/{ticketId}`.
 *  - Host (`host`) subscribes to `ticketNotes` for live desk verification.
 */
export function useStationSocket({
  stationId,
  role,
  token,
  enabled = true,
  onSnapshot: onSnapshotCb,
}: UseStationSocketOptions) {
  const [snapshot, setSnapshot] = useState<StationSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const onSnapshotRef = useRef(onSnapshotCb);
  onSnapshotRef.current = onSnapshotCb;

  useEffect(() => {
    if (!stationId || !enabled) return;

    let cancelled = false;
    let stationDoc: FirestoreStationDoc | null = null;
    let ticketDocs: FirestoreTicketDoc[] = [];
    let notesMap = new Map<string, string>();
    const unsubs: Array<() => void> = [];

    const emitSnapshot = () => {
      if (cancelled || !stationDoc) return;
      const viewerTicketId = role === 'customer' ? loadCustomerAuth(stationId)?.ticketId ?? null : null;
      const next = buildStationSnapshot(stationDoc, ticketDocs, notesMap, role, viewerTicketId);
      setSnapshot(next);
      setConnectionStatus('connected');
      setErrorMessage(null);
      onSnapshotRef.current?.(next);
    };

    const startListeners = async () => {
      setConnectionStatus('connecting');
      setErrorMessage(null);

      if (stationId === 'city-care') {
        try {
          await ensureDemoStation();
        } catch {
          // Handled by listener below
        }
      }
      if (cancelled) return;

      // 1. Live Station Document Listener
      const stationPath = `stations/${stationId}`;
      const unsubStation = onSnapshot(
        doc(db, 'stations', stationId),
        (docSnap) => {
          if (cancelled) return;
          if (!docSnap.exists()) {
            setErrorMessage('Queue session not found or has expired.');
            setConnectionStatus('error');
            return;
          }
          stationDoc = docSnap.data() as FirestoreStationDoc;
          emitSnapshot();
        },
        (error) => {
          if (cancelled) return;
          setConnectionStatus('error');
          setErrorMessage('Unable to sync with live queue.');
          try {
            handleFirestoreError(error, OperationType.GET, stationPath);
          } catch {
            // Logged by handleFirestoreError
          }
        }
      );
      unsubs.push(unsubStation);

      // 2. Live Public Tickets Listener (Zero PII)
      const ticketsPath = `stations/${stationId}/tickets`;
      const ticketsQuery = query(
        collection(db, 'stations', stationId, 'tickets'),
        where('stationId', '==', stationId)
      );
      const unsubTickets = onSnapshot(
        ticketsQuery,
        (querySnap) => {
          if (cancelled) return;
          ticketDocs = querySnap.docs.map((d) => d.data() as FirestoreTicketDoc);
          emitSnapshot();
        },
        (error) => {
          if (cancelled) return;
          try {
            handleFirestoreError(error, OperationType.LIST, ticketsPath);
          } catch {
            // Logged by handleFirestoreError
          }
        }
      );
      unsubs.push(unsubTickets);

      // 3. Role-Scoped Verification Notes Listener (TV Display NEVER attaches this!)
      if (role === 'host') {
        const notesPath = `stations/${stationId}/ticketNotes`;
        const notesQuery = query(
          collection(db, 'stations', stationId, 'ticketNotes'),
          where('stationId', '==', stationId)
        );
        const unsubNotes = onSnapshot(
          notesQuery,
          (querySnap) => {
            if (cancelled) return;
            const nextMap = new Map<string, string>();
            for (const d of querySnap.docs) {
              const info = d.data().info;
              if (typeof info === 'string') nextMap.set(d.id, info);
            }
            notesMap = nextMap;
            emitSnapshot();
          },
          (error) => {
            if (cancelled) return;
            try {
              handleFirestoreError(error, OperationType.LIST, notesPath);
            } catch {
              // Logged by handleFirestoreError
            }
          }
        );
        unsubs.push(unsubNotes);
      } else if (role === 'customer') {
        const myTicketId = loadCustomerAuth(stationId)?.ticketId ?? null;
        if (myTicketId) {
          const notePath = `stations/${stationId}/ticketNotes/${myTicketId}`;
          const unsubOwnNote = onSnapshot(
            doc(db, 'stations', stationId, 'ticketNotes', myTicketId),
            (docSnap) => {
              if (cancelled) return;
              const nextMap = new Map<string, string>();
              if (docSnap.exists()) {
                nextMap.set(myTicketId, String(docSnap.data().info ?? ''));
              }
              notesMap = nextMap;
              emitSnapshot();
            },
            (error) => {
              if (cancelled) return;
              try {
                handleFirestoreError(error, OperationType.GET, notePath);
              } catch {
                // Logged by handleFirestoreError
              }
            }
          );
          unsubs.push(unsubOwnNote);
        }
      }
    };

    void startListeners();

    return () => {
      cancelled = true;
      for (const unsub of unsubs) {
        try {
          unsub();
        } catch {
          // Ignore unsubscribe errors
        }
      }
    };
  }, [stationId, role, token, enabled]);

  // Automatic 60-second QR rotation when host has rotating QR active
  useEffect(() => {
    if (role !== 'host' || !stationId || !snapshot?.rotatingQrEnabled || snapshot.status !== 'active') {
      return;
    }
    const msUntilExpiry = Math.max(
      2_000,
      (snapshot.qrTokenExpiresAt ?? Date.now() + 60_000) - Date.now()
    );
    const timer = window.setTimeout(() => {
      void api.rotateQrToken(stationId);
    }, msUntilExpiry);
    return () => window.clearTimeout(timer);
  }, [role, stationId, snapshot?.rotatingQrEnabled, snapshot?.qrTokenExpiresAt, snapshot?.status]);

  return {
    snapshot,
    setSnapshot,
    connectionStatus,
    errorMessage,
  };
}
