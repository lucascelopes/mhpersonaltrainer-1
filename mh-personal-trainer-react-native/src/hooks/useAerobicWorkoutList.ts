import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { listenToAerobicWorkouts } from '../services/workouts';
import type { AerobicWorkout } from '../types/workout';

const FIRST_SNAPSHOT_TIMEOUT_MS = 8000;
const emptyWorkouts: AerobicWorkout[] = [];

type Result = {
  scope: string;
  attempt: number;
  workouts: AerobicWorkout[];
  error: 'access' | 'unavailable' | null;
};

export function useAerobicWorkoutList(viewerId?: string, targetId?: string | null) {
  const scope = viewerId && targetId ? JSON.stringify([viewerId, targetId]) : '';
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const current = result?.scope === scope ? result : null;
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useFocusEffect(useCallback(() => {
    if (!scope || !targetId) return;
    let active = true;
    const reportError = (error: NonNullable<Result['error']>) => {
      if (!active) return;
      setResult((previous) => ({
        scope,
        attempt,
        workouts: error === 'unavailable' && previous?.scope === scope ? previous.workouts : emptyWorkouts,
        error,
      }));
    };
    const timeout = setTimeout(() => reportError('unavailable'), FIRST_SNAPSHOT_TIMEOUT_MS);
    const unsubscribe = listenToAerobicWorkouts(targetId, (workouts) => {
      if (!active) return;
      clearTimeout(timeout);
      setResult({ scope, attempt, workouts, error: null });
    }, (error) => {
      clearTimeout(timeout);
      const code = 'code' in error ? error.code : '';
      reportError(code === 'permission-denied' || code === 'unauthenticated' ? 'access' : 'unavailable');
    });
    return () => {
      active = false;
      clearTimeout(timeout);
      unsubscribe();
    };
  }, [attempt, scope, targetId]));

  return {
    workouts: current?.workouts ?? emptyWorkouts,
    loading: Boolean(scope && !current),
    refreshing: Boolean(current && current.attempt !== attempt),
    error: current?.attempt === attempt ? current.error : null,
    retry,
  };
}
