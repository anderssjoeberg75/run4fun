import { useEffect, useRef } from 'react';
import * as Speech from 'expo-speech';
import { AppSettings } from '../types/workout';
import { TrackerState } from './useLocationTracker';
import { getStepProgress, PlannedSession } from '../services/roburforma';

function minutesText(seconds: number): string {
  if (seconds < 60) return `${seconds} sekunder`;
  const min = Math.round(seconds / 60);
  return min === 1 ? '1 minut' : `${min} minuter`;
}

/**
 * Announces each step of a planned RoburformaAI session ("Intervall 2 av 4, 3 minuter").
 * Lives in App next to the tracker so it keeps talking when another tab is shown.
 */
export function usePlannedSessionCoach(
  tracker: TrackerState,
  session: PlannedSession | null,
  settings: AppSettings
): void {
  const { status, elapsedSeconds } = tracker;
  const lastAnnounced = useRef<number>(-1);

  useEffect(() => {
    if (status === 'idle' || !session || session.steps.length === 0) {
      lastAnnounced.current = -1;
      return;
    }
    const progress = getStepProgress(session.steps, elapsedSeconds);
    const key = progress.done ? session.steps.length : progress.index;
    if (key === lastAnnounced.current) return;
    lastAnnounced.current = key;
    if (!settings.voiceCoach) return;

    const message = progress.done
      ? 'Passet är klart. Bra jobbat! Avsluta när du är redo.'
      : (() => {
          const step = session.steps[progress.index];
          return `${step.title}, ${minutesText(step.durationSeconds)}.${step.cue ? ` ${step.cue}` : ''}`;
        })();
    Speech.stop();
    Speech.speak(message, { language: 'sv-SE', rate: 1.0 });
  }, [status, elapsedSeconds, session, settings.voiceCoach]);
}
