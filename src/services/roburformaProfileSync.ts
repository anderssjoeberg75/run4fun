import { AppSettings, RoburformaAccount } from '../types/workout';
import { fetchHeartRateZones, fetchRoburformaBody } from './roburforma';

export interface RoburformaProfileSyncResult {
  success: boolean;
  message?: string;
  /** False when RoburformaAI has no heart rate zones (no age/max HR in its profile). */
  hasZones: boolean;
}

/**
 * Copies weight, age, max/resting heart rate and heart rate zones from RoburformaAI into the
 * app settings. Values RoburformaAI does not have are left as they are.
 */
export async function syncRoburformaProfile(
  account: RoburformaAccount,
  updateSettings: (changes: Partial<AppSettings>) => unknown
): Promise<RoburformaProfileSyncResult> {
  const [zones, body] = await Promise.all([
    fetchHeartRateZones(account),
    fetchRoburformaBody(account),
  ]);
  if (!zones.success) return { success: false, message: zones.message, hasZones: true };

  const changes: Partial<AppSettings> = { roburformaHeartRate: zones.data ?? null };
  if (body.success) {
    changes.roburformaBody = body.data ?? null;
    if (body.data?.weightKg != null) changes.weightKg = body.data.weightKg;
    if (body.data?.age != null) changes.age = body.data.age;
  }
  await updateSettings(changes);
  return { success: true, hasZones: zones.data != null };
}
