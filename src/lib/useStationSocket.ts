import { useEffect, useRef, useState } from 'react';
import type { StationSnapshot } from '../shared/types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

interface UseStationSocketOptions {
  stationId: string | null;
  role: 'host' | 'customer' | 'display';
  token?: string | null;
  enabled?: boolean;
  onSnapshot?: (snapshot: StationSnapshot) => void;
}

export function useStationSocket({
  stationId,
  role,
  token,
  enabled = true,
  onSnapshot,
}: UseStationSocketOptions) {
  const [snapshot, setSnapshot] = useState<StationSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  useEffect(() => {
    if (!stationId || !enabled) return;

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempts = 0;

    const connect = () => {
      if (cancelled) return;
      setConnectionStatus(attempts === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        stationId,
        role,
      });
      if (token) params.set('token', token);
      const wsUrl = `${proto}//${window.location.host}/ws?${params.toString()}`;

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (cancelled) return;
        attempts = 0;
        setConnectionStatus('connected');
        setErrorMessage(null);
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'station:state' && msg.payload) {
            const nextSnap = msg.payload as StationSnapshot;
            setSnapshot(nextSnap);
            onSnapshotRef.current?.(nextSnap);
          } else if (msg.type === 'station:error') {
            setErrorMessage(msg.payload?.error || 'Queue session not found.');
            setConnectionStatus('error');
          }
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose will handle reconnect
      };
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      attempts += 1;
      setConnectionStatus('reconnecting');
      const delay = Math.min(8000, 750 * Math.pow(1.6, Math.min(attempts, 6)));
      reconnectTimer = window.setTimeout(connect, delay);
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    };
  }, [stationId, role, token, enabled]);

  return {
    snapshot,
    setSnapshot,
    connectionStatus,
    errorMessage,
  };
}
