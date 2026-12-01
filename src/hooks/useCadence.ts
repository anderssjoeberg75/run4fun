import { useEffect, useState } from 'react';
import { Pedometer } from 'expo-sensors';
import {
  addSteps,
  calculateCadence,
  pruneStepSamples,
  recordCadence,
  StepSample,
} from '../utils/cadence';

/** Recalculate even without new steps, so the value clears when the runner stops. */
const REFRESH_MS = 2_000;

export interface CadenceState {
  /** False when the phone has no step counter or permission was denied. */
  available: boolean;
  /** Steps per minute, or null while standing still / measuring. */
  spm: number | null;
}

const IDLE: CadenceState = { available: true, spm: null };

/**
 * Measures steps per minute with the phone's step counter while `active` (a running
 * foot-based workout), and adds the steps to the workout's step count (`getStepCount`).
 * The step counter only delivers updates while the app is open.
 */
export function useCadence(active: boolean): CadenceState {
  const [state, setState] = useState<CadenceState>(IDLE);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let samples: StepSample[] = [];
    let subscription: { remove: () => void } | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    const update = () => {
      const now = Date.now();
      samples = pruneStepSamples(samples, now);
      const spm = calculateCadence(samples, now);
      recordCadence(spm, now);
      setState((prev) => (prev.spm === spm && prev.available ? prev : { available: true, spm }));
    };

    (async () => {
      const available = await Pedometer.isAvailableAsync().catch(() => false);
      const granted =
        available && (await Pedometer.requestPermissionsAsync().catch(() => null))?.granted;
      if (cancelled) return;
      if (!granted) {
        setState({ available: false, spm: null });
        return;
      }
      // Steps are counted from the moment of subscribing.
      samples = [{ at: Date.now(), steps: 0 }];
      let lastSteps = 0;
      subscription = Pedometer.watchStepCount(({ steps }) => {
        // `steps` is cumulative since subscribing, so steps taken while the app was in the
        // background arrive with the next update and are still counted.
        addSteps(steps - lastSteps);
        lastSteps = Math.max(lastSteps, steps);
        samples.push({ at: Date.now(), steps });
        update();
      });
      timer = setInterval(update, REFRESH_MS);
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
      if (timer) clearInterval(timer);
      recordCadence(null);
      setState(IDLE);
    };
  }, [active]);

  return active ? state : IDLE;
}
