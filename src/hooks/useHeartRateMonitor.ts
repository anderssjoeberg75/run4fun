import { useEffect, useState } from 'react';
import { HeartRateDevice } from '../types/workout';
import {
  bluetoothProblem,
  connectHeartRateStrap,
  heartRateSupported,
  requestBluetoothPermissions,
} from '../services/heartRateMonitor';
import { clearHeartRate, getLatestHeartRate, recordHeartRate } from '../utils/heartRate';

/** How long to wait before trying to reach the strap again (not worn, out of range, BT off). */
const RETRY_MS = 5_000;

export type HeartRateStatus = 'off' | 'searching' | 'connected';

export interface HeartRateState {
  status: HeartRateStatus;
  bpm: number | null;
  /** Why the strap is not connected, for display. */
  problem: string | null;
}

const OFF: HeartRateState = { status: 'off', bpm: null, problem: null };
const SEARCHING: HeartRateState = { status: 'searching', bpm: null, problem: null };

/**
 * Keeps the paired chest strap connected and publishes its heart rate. Reconnects on its
 * own when the strap drops out. Lives in App so the connection survives tab switches.
 */
export function useHeartRateMonitor(device: HeartRateDevice | null): HeartRateState {
  const deviceId = device?.id ?? null;
  // Tagged with the device it belongs to, so a newly paired strap starts out as "searching".
  const [tagged, setTagged] = useState<{ deviceId: string | null; state: HeartRateState }>({
    deviceId: null,
    state: OFF,
  });

  useEffect(() => {
    if (!deviceId || !heartRateSupported) return;
    const setState = (state: HeartRateState) => setTagged({ deviceId, state });
    let cancelled = false;
    let disconnect: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // Clear stale live BPM if the strap stops sending pulses without disconnecting.
    const staleTimer = setInterval(() => {
      if (getLatestHeartRate() === null) {
        setTagged((prev) =>
          prev.deviceId === deviceId && prev.state.bpm !== null
            ? { deviceId, state: { ...prev.state, bpm: null } }
            : prev
        );
      }
    }, 1_000);

    const dropped = (problem: string | null) => {
      clearHeartRate();
      setState({ status: 'searching', bpm: null, problem });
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
        const close = await connectHeartRateStrap(deviceId!, {
          onHeartRate: (bpm) => {
            recordHeartRate(bpm);
            setState({ status: 'connected', bpm, problem: null });
          },
          onDisconnected: () => {
            disconnect = null;
            if (!cancelled) dropped('Tappade kontakten med pulsbandet.');
          },
        });
        if (cancelled) {
          close();
          return;
        }
        disconnect = close;
        setTagged((prev) => ({
          deviceId,
          state: {
            status: 'connected',
            bpm: prev.deviceId === deviceId ? prev.state.bpm : null,
            problem: null,
          },
        }));
      } catch {
        if (!cancelled) dropped('Hittar inte pulsbandet – sitter det på och är fuktat?');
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
      clearInterval(staleTimer);
      if (retryTimer) clearTimeout(retryTimer);
      disconnect?.();
      clearHeartRate();
      setTagged({ deviceId: null, state: OFF });
    };
  }, [deviceId]);

  if (!deviceId || !heartRateSupported) return OFF;
  return tagged.deviceId === deviceId ? tagged.state : SEARCHING;
}
