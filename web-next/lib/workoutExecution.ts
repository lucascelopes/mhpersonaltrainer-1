import type { UserWorkout } from '@/lib/types/workout';

type WorkoutExecution = Pick<UserWorkout, 'lastSessionAt' | 'lastCompletedAt' | 'lastSessionStatus'>;

export function latestWorkoutExecution({ lastSessionAt, lastCompletedAt, lastSessionStatus }: WorkoutExecution) {
  if (lastSessionAt && (!lastCompletedAt || lastSessionAt >= lastCompletedAt)) {
    if (lastSessionStatus === 'partial') return { date: lastSessionAt, label: 'Execução parcial', partial: true };
    if (lastSessionStatus === 'completed') return { date: lastSessionAt, label: 'Concluído', partial: false };
  }
  return lastCompletedAt ? { date: lastCompletedAt, label: 'Execução registrada', partial: false } : null;
}

export function workoutStatusOn(workout: WorkoutExecution, day: Date) {
  const dayKey = day.toDateString();
  if (workout.lastCompletedAt?.toDateString() === dayKey) return 'completed';
  const latest = latestWorkoutExecution(workout);
  if (latest?.date.toDateString() === dayKey) return latest.partial ? 'partial' : 'completed';
  return null;
}
