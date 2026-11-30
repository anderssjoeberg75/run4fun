import { PlannedSession } from '../services/roburforma';

/** YYYY-MM-DD for the phone's local calendar day (RoburformaAI dates are local too). */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Only the planned sessions for today. */
export function sessionsForToday(sessions: PlannedSession[], now: Date = new Date()): PlannedSession[] {
  const today = localDate(now);
  return sessions.filter((s) => s.date === today);
}
