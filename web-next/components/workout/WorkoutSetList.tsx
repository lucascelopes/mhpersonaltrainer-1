import type { WorkoutSet } from '@/lib/types/workout';
import { formatWorkoutMetric } from '@/lib/workoutSets';

export function WorkoutSetList({ sets }: { sets: WorkoutSet[] }) {
  return (
    <ol className="workout-set-list" aria-label="Séries do exercício">
      {sets.map((set, index) => (
        <li key={index}>
          <strong>Série {index + 1}</strong>
          <span>{set.reps || '—'} reps</span>
          <span>{formatWorkoutMetric(set.load, 'kg') || 'Sem carga indicada'}</span>
          <span>{set.interval.trim() ? `${formatWorkoutMetric(set.interval, 's')} de descanso` : 'Sem descanso indicado'}</span>
        </li>
      ))}
    </ol>
  );
}
