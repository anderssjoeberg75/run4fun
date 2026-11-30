import { useEffect, useRef, useState } from 'react';
import { HeartRateDevice } from '../types/workout';
import { bluetoothProblem, requestBluetoothPermissions } from '../services/bleManager';
import { connectGlasses, GlassesConnection, glassesSupported } from '../services/engoGlasses';
import { buildGlassesScreen, GlassesMetrics } from '../utils/activelook';
import { createLatestSender } from '../utils/latestSender';

/** How long to wait before trying to reach the glasses again (off, out of range, BT off). */
const RETRY_MS = 5_000;
const REFRESH_MS = 1_000;

export type GlassesStatus = 'off' | 'searching' | 'connected';

export interface GlassesState {
  status: GlassesStatus;
  /** Why the glasses are not connected, for display. */
  problem: string | null;
}

const OFF: GlassesState = { status: 'off', problem: null };
const SEARCHING: GlassesState = { status: 'searching', problem: null };

/**
 * Keeps the paired Engo glasses connected and mirrors the live workout on them once per
 * second (`metrics` null = no workout running). Lives in App so it survives tab switches.
 * Bluetooth failures only change the returned status; they never reach the tracker.
 */
export function useEngoGlasses(
  device: HeartRateDevice | null,
  metrics: GlassesMetrics | null
): GlassesState {
  const deviceId = device?.id ?? null;
  // Read by the refresh timer, so a new value never restarts the connection.
  const metricsRef = useRef(metrics);
  useEffect(() => {
    metricsRef.current = metrics;
  }, [metrics]);
  const [tagged, setTagged] = useState<{ deviceId: string | null; state: GlassesState }>({
    deviceId: null,
    state: OFF,
  });

  useEffect(() => {
    if (!deviceId || !glassesSupported) return;
    const setState = (state: GlassesState) => setTagged({ deviceId, state });
    let cancelled = false;
    let connection: GlassesConnection | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let refreshTimer: ReturnType<typeof setInterval> | null = null;

    const stopRefresh = () => {
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = null;
    };

    const dropped = (problem: string | null) => {
      stopRefresh();
      connection = null;
      setState({ status: 'searching', problem });
      retryTimer = setTimeout(attempt, RETRY_MS);
    };

    async function attempt() {
      retryTimer = null;
      if (cancelled) return;
      try {
        const problem = await bluetoothProblem();
        if (cancelled) return;
        if (problem) {
          dropped(problem);
          return;
        }
        const conn = await connectGlasses(deviceId!, {
          onDisconnected: () => {
            if (!cancelled) dropped('Tappade kontakten med glasögonen.');
          },
        });
        if (cancelled) {
          conn.close();
          return;
        }
        connection = conn;
        setState({ status: 'connected', problem: null });
        const sender = createLatestSender((frames) => conn.sendScreen(frames));
        const refresh = () => sender.push(buildGlassesScreen(metricsRef.current));
        refresh();
        refreshTimer = setInterval(refresh, REFRESH_MS);
      } catch {
        if (!cancelled) dropped('Hittar inte glasögonen – är de på och i närheten?');
      }
    }

    requestBluetoothPermissions()
      .then((granted) => {
        if (cancelled) return;
        if (granted) attempt();
        else setState({ ...OFF, problem: 'Run4fun saknar behörighet att använda Bluetooth.' });
      })
      .catch(() => {
        if (!cancelled) setState({ ...OFF, problem: 'Kunde inte be om Bluetooth-behörighet.' });
      });

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      stopRefresh();
      connection?.close();
      setTagged({ deviceId: null, state: OFF });
    };
  }, [deviceId]);

  if (!deviceId || !glassesSupported) return OFF;
  return tagged.deviceId === deviceId ? tagged.state : SEARCHING;
}
