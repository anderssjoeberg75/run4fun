import * as Speech from 'expo-speech';

/**
 * Queues a Swedish voice-coach utterance via expo-speech.
 * Only interrupts currently playing speech when `interrupt` is true.
 */
export function say(text: string, { interrupt = false }: { interrupt?: boolean } = {}): void {
  if (interrupt) Speech.stop();
  Speech.speak(text, { language: 'sv-SE', rate: 1.0 });
}
