import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { AppSettings, Workout } from '../types/workout';
import { SendResult } from '../utils/syncQueue';

/** Run4fun API (api/ in this repo), e.g. https://run4fun.andrix.se. */
const baseUrl = (Constants.expoConfig?.extra?.run4funApiUrl as string | undefined)?.replace(/\/$/, '');

/** Web builds cannot reach the API (CORS); the phone app syncs. */
export const run4funApiAvailable = Platform.OS !== 'web' && !!baseUrl;

const TIMEOUT_MS = 15_000;

async function call(
  method: 'PUT' | 'DELETE',
  path: string,
  apiKey: string,
  body?: unknown
): Promise<SendResult> {
  if (!baseUrl) return 'retry';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : null),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (res.ok) return 'ok';
    // Deleting something the server never had (or already removed) is done.
    if (method === 'DELETE' && res.status === 404) return 'ok';
    // Invalid, expired or read-only RoburformaAI key: wait until the user signs in again.
    if (res.status === 401 || res.status === 403) return 'unauthorized';
    if (res.status === 408 || res.status === 429 || res.status >= 500) return 'retry';
    // Permanent client errors (400, 404 on PUT, 409, 413, 422, …): retrying will never succeed.
    console.warn(`Run4fun API rejected ${method} ${path} with HTTP ${res.status}`);
    return 'rejected';
  } catch {
    return 'retry';
  } finally {
    clearTimeout(timer);
  }
}

export const putWorkout = (apiKey: string, workout: Workout) =>
  call('PUT', `/v1/workouts/${encodeURIComponent(workout.id)}`, apiKey, workout);

export const deleteWorkout = (apiKey: string, id: string) =>
  call('DELETE', `/v1/workouts/${encodeURIComponent(id)}`, apiKey);

export const putSettings = (apiKey: string, settings: AppSettings) =>
  call('PUT', '/v1/settings', apiKey, settings);
