'use client';

import { useEffect, useMemo } from 'react';
import { useDocumentData } from '@/lib/firestoreHooks';
import { mapAssignedWorkout } from '@/lib/services/workouts';
import { forgetOwnWorkoutDetail, getCachedOwnWorkoutDetail, getCachedUserWorkouts, invalidateUserWorkouts, rememberOwnWorkoutDetail } from '@/lib/userWorkoutsCache';

export function useOwnWorkoutDetail(uid: string, workoutId: string) {
  const snapshot = useDocumentData(uid && workoutId ? ['users', uid, 'createTreinos', workoutId] : []);
  const accessDenied = Boolean(snapshot.error && 'code' in snapshot.error &&
    ['permission-denied', 'unauthenticated'].includes(String(snapshot.error.code)));
  const liveWorkout = useMemo(() => snapshot.data ? mapAssignedWorkout(workoutId, snapshot.data) : null,
    [snapshot.data, workoutId]);

  let workout = liveWorkout;
  if (accessDenied || !uid || !workoutId) {
    workout = null;
  } else if (!snapshot.hasSnapshot) {
    const detail = getCachedOwnWorkoutDetail(uid, workoutId);
    const listItem = getCachedUserWorkouts(uid, uid, false)?.items.find((item) => item.id === workoutId)
      || getCachedUserWorkouts(uid, uid, true)?.items.find((item) => item.id === workoutId);
    workout = listItem && (!detail || (listItem.updatedAt?.getTime() ?? 0) > (detail.updatedAt?.getTime() ?? 0))
      ? listItem : detail;
  }

  useEffect(() => {
    if (!uid || !workoutId) return;
    if (accessDenied || (snapshot.hasSnapshot && !liveWorkout && !snapshot.error && !snapshot.pendingWrites)) {
      forgetOwnWorkoutDetail(uid, workoutId);
      invalidateUserWorkouts(uid, uid);
    } else if (liveWorkout && !snapshot.pendingWrites && !snapshot.error) {
      rememberOwnWorkoutDetail(uid, liveWorkout);
    }
  }, [liveWorkout, accessDenied, snapshot.error, snapshot.hasSnapshot, snapshot.pendingWrites, uid, workoutId]);

  return { workout, accessDenied, loading: snapshot.loading && !workout, online: snapshot.online, error: snapshot.error, refresh: snapshot.refresh };
}
