import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppSettings } from '../types/workout';
import { TrackerState } from './useLocationTracker';
import { buildSplitAnnouncement, completedUnits } from '../utils/coach';
import { say } from '../utils/speech';
import { METERS_PER_UNIT } from '../utils/units';

const KEEP_AWAKE_TAG = 'run4fun-workout';

function haptic(kind: 'impact' | 'success') {
  if (Platform.OS === 'web') return;
  const run =
    kind === 'success'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  run.catch(() => undefined);
}

/**
 * Voice coach, haptic feedback and keep-awake while a workout is running.
 * Lives next to the tracker in App so it keeps working when other tabs are shown.
 */
export function useWorkoutFeedback(tracker: TrackerState, settings: AppSettings): void {
  const { status, autoPaused, distanceMeters, elapsedSeconds, avgPaceSecondsPerKm } = tracker;
  const { voiceCoach, haptics, keepAwake, units } = settings;

  // Keep the screen on during a workout
  const active = status !== 'idle';
  useEffect(() => {
    if (!active || !keepAwake) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [active, keepAwake]);

  // Announce status changes (start, pause, resume, auto-pause)
  const prevStatusRef = useRef(status);
  const prevAutoPausedRef = useRef(autoPaused);
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    const prevAuto = prevAutoPausedRef.current;
    prevStatusRef.current = status;
    prevAutoPausedRef.current = autoPaused;

    let message: string | null = null;
    if (prevStatus === 'idle' && status === 'tracking') message = 'Passet har startat.';
    else if (prevStatus === 'tracking' && status === 'paused') message = 'Passet är pausat.';
    else if (prevStatus === 'paused' && status === 'tracking') message = 'Passet fortsätter.';
    else if (status === 'tracking' && !prevAuto && autoPaused) message = 'Auto-paus.';
    else if (status === 'tracking' && prevAuto && !autoPaused) message = 'Passet fortsätter.';
    if (!message) return;

    if (haptics) haptic('impact');
    if (voiceCoach) say(message);
  }, [status, autoPaused, haptics, voiceCoach]);

  // Announce every completed km / mile, tracked in meters so switching units mid-run
  // neither skips upcoming splits nor triggers a spurious announcement immediately.
  const announcedMetersRef = useRef(0);
  const prevUnitsRef = useRef(units);

  useEffect(() => {
    if (status === 'idle') {
      announcedMetersRef.current = 0;
      prevUnitsRef.current = units;
      return;
    }

    const unitMeters = METERS_PER_UNIT[units];
    if (prevUnitsRef.current !== units) {
      prevUnitsRef.current = units;
      // Align baseline to the already-completed whole units in the new unit without announcing.
      announcedMetersRef.current = completedUnits(distanceMeters, unitMeters) * unitMeters;
      return;
    }

    const done = completedUnits(distanceMeters, unitMeters);
    const doneMeters = done * unitMeters;
    if (doneMeters <= announcedMetersRef.current) return;
    announcedMetersRef.current = doneMeters;

    if (haptics) haptic('success');
    if (voiceCoach) {
      say(buildSplitAnnouncement(done, units, elapsedSeconds, avgPaceSecondsPerKm));
    }
    // elapsed/pace are read at the moment the unit is completed; they must not retrigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [distanceMeters, status, units, haptics, voiceCoach]);
}
