import { useCallback, useEffect, useState } from 'react';
import { loadRoburformaAccount } from '../storage/workoutRepository';
import { fetchPlannedSessions, PlannedSession } from '../services/roburforma';

export interface PlannedSessionsState {
  /** False until the user has signed in to RoburformaAI under Inställningar. */
  connected: boolean;
  sessions: PlannedSession[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

interface LoadResult {
  connected: boolean;
  sessions: PlannedSession[];
  error: string | null;
}

async function loadSessions(days: number): Promise<LoadResult> {
  const account = await loadRoburformaAccount();
  if (!account) {
    return { connected: false, sessions: [], error: null };
  }
  const res = await fetchPlannedSessions(account, days);
  return res.success
    ? { connected: true, sessions: res.data ?? [], error: null }
    : { connected: true, sessions: [], error: res.message };
}

/** Loads upcoming planned sessions from RoburformaAI (next 7 days). */
export function usePlannedSessions(days = 7): PlannedSessionsState {
  const [result, setResult] = useState<LoadResult>({ connected: false, sessions: [], error: null });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    loadSessions(days)
      .then((r) => {
        if (!cancelled) setResult(r);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const r = await loadSessions(days);
      // Keep the last good list if a refresh fails (e.g. offline).
      setResult((prev) => (r.error ? { ...prev, error: r.error } : r));
    } finally {
      setLoading(false);
    }
  }, [days]);

  return { ...result, loading, refresh };
}
