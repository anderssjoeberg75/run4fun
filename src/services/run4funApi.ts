import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { AppSettings, Workout } from '../types/workout';
import { SendResult } from '../utils/syncQueue';

/** Run4fun API (separate Run4fun-API repo), e.g. https://run4fun.andrix.se. */
const baseUrl = (Constants.expoConfig?.extra?.run4funApiUrl as string | undefined)?.replace(/\/$/, '');

/** Web builds cannot reach the API (CORS); the phone app syncs. */
export const run4funApiAvailable = Platform.OS !== 'web' && !!baseUrl;

const TIMEOUT_MS = 15_000;

export type SessionExchangeResult =
  | { status: 'ok'; token: string }
  | { status: 'unsupported' | 'unauthorized' | 'retry' };

/**
 * Exchanges the user's RoburformaAI key once for a dedicated Run4fun API session token
 * (`POST /v1/session`) so the RoburformaAI credential is not sent on every sync request.
 * Returns `'unsupported'` if the server has not deployed `/v1/session` yet.
 */
export async function exchangeSessionToken(
  roburformaApiKey: string,
  apiBaseUrl: string | undefined = baseUrl
): Promise<SessionExchangeResult> {
  if (!apiBaseUrl) return { status: 'retry' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBaseUrl}/v1/session`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${roburformaApiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { status: 'unsupported' };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'unauthorized' };
    }
    if (!res.ok) return { status: 'retry' };
    const data = (await res.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof data?.token === 'string' && data.token.trim().length > 0) {
      return { status: 'ok', token: data.token.trim() };
    }
    return { status: 'unsupported' };
  } catch {
    return { status: 'retry' };
  } finally {
    clearTimeout(timer);
  }
}

/** Revokes the dedicated Run4fun API session token on logout (`DELETE /v1/session`). */
export async function revokeSessionToken(
  token: string,
  apiBaseUrl: string | undefined = baseUrl
): Promise<void> {
  if (!apiBaseUrl || !token) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await fetch(`${apiBaseUrl}/v1/session`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
  } catch {
    // Best-effort revocation; local token is always cleared regardless.
  } finally {
    clearTimeout(timer);
  }
}

async function call(
  method: 'PUT' | 'DELETE',
  path: string,
  authToken: string,
  body?: unknown
): Promise<SendResult> {
  if (!baseUrl) return 'retry';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${authToken}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : null),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (res.ok) return 'ok';
    // Deleting something the server never had (or already removed) is done.
    if (method === 'DELETE' && res.status === 404) return 'ok';
    // Invalid, expired or read-only token: wait until re-exchanged or the user signs in again.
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

export const putWorkout = (authToken: string, workout: Workout) =>
  call('PUT', `/v1/workouts/${encodeURIComponent(workout.id)}`, authToken, workout);

export const deleteWorkout = (authToken: string, id: string) =>
  call('DELETE', `/v1/workouts/${encodeURIComponent(id)}`, authToken);

export const putSettings = (authToken: string, settings: AppSettings) =>
  call('PUT', '/v1/settings', authToken, settings);
