'use client';

import { useCallback, useEffect, useState } from 'react';
import { listenToUserWorkouts } from '@/lib/services/workouts';
import type { UserWorkout } from '@/lib/types/workout';
import { getCachedUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';

type ListState = {
  scope: string;
  workouts: UserWorkout[];
  error: 'access' | 'unavailable' | null;
};

const EMPTY_WORKOUTS: UserWorkout[] = [];
export const WORKOUT_SYNC_TIMEOUT_MS = 8000;

export function useAssignedWorkoutList(viewerId: string, targetId: string, archived = false) {
  const scope = viewerId && targetId ? JSON.stringify([viewerId, targetId, archived]) : '';
  const [state, setState] = useState<ListState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [offline, setOffline] = useState(false);
  const retry = useCallback(() => {
    setState(null);
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!scope) return;
    const updateConnection = () => setOffline(!navigator.onLine);
    updateConnection();
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    return () => {
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, [scope]);

  useEffect(() => {
    if (!scope) return;
    let active = true;
    const setResult = (workouts: UserWorkout[], error: ListState['error']) => {
      if (active) setState({ scope, workouts, error });
    };
    let needsRetry = false;
    const reportUnavailable = (denied: boolean) => {
      needsRetry = !denied;
      const cached = denied ? null : getCachedUserWorkouts(viewerId, targetId, archived);
      setResult(cached?.items ?? EMPTY_WORKOUTS, denied ? 'access' : 'unavailable');
    };
    const timeout = window.setTimeout(() => reportUnavailable(false), WORKOUT_SYNC_TIMEOUT_MS);
    const unsubscribe = subscribeUserWorkouts(viewerId, targetId, archived, (items, denied) => {
      window.clearTimeout(timeout);
      needsRetry = false;
      setResult(items, denied ? 'access' : null);
    });
    const stop = listenToUserWorkouts(viewerId, targetId, archived, (denied) => {
      window.clearTimeout(timeout);
      reportUnavailable(denied);
    });
    const reconnect = () => { if (needsRetry) retry(); };
    window.addEventListener('online', reconnect);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener('online', reconnect);
      stop();
      unsubscribe();
    };
  }, [scope, viewerId, targetId, archived, attempt, retry]);

  const cached = scope ? getCachedUserWorkouts(viewerId, targetId, archived) : null;
  const current = state?.scope === scope ? state : null;
  return {
    workouts: current?.workouts ?? cached?.items ?? EMPTY_WORKOUTS,
    loading: Boolean(scope && !current && !cached),
    error: current?.error ?? null,
    offline: Boolean(scope && offline),
    retry,
  };
}
