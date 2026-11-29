import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppSettings } from '../types/workout';
import { TrackerState } from './useLocationTracker';
import { buildSplitAnnouncement, completedUnits } from '../utils/coach';
import { METERS_PER_UNIT } from '../utils/units';

const KEEP_AWAKE_TAG = 'run4fun-workout';

function speak(text: string) {
  Speech.stop();
  Speech.speak(text, { language: 'sv-SE', rate: 1.0 });
}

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
    if (voiceCoach) speak(message);
  }, [status, autoPaused, haptics, voiceCoach]);

  // Announce every completed km / mile
  const announcedRef = useRef(0);
  useEffect(() => {
    if (status === 'idle') {
      announcedRef.current = 0;
      return;
    }
    const done = completedUnits(distanceMeters, METERS_PER_UNIT[units]);
    if (done <= announcedRef.current) return;
    announcedRef.current = done;

    if (haptics) haptic('success');
    if (voiceCoach) {
      speak(buildSplitAnnouncement(done, units, elapsedSeconds, avgPaceSecondsPerKm));
    }
    // elapsed/pace are read at the moment the unit is completed; they must not retrigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [distanceMeters, status, units, haptics, voiceCoach]);
}
