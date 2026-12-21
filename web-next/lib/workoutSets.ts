import type { WorkoutSet } from './types/workout';

export function readWorkoutSets(value: unknown): WorkoutSet[][] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((exercise) => {
    const sets = Array.isArray(exercise) ? exercise : exercise?.sets;
    if (!Array.isArray(sets)) return [];
    return sets.map((set) => ({
      reps: String(set?.reps ?? ''),
      load: String(set?.load ?? ''),
      interval: String(set?.interval ?? ''),
    }));
  });
}

export function serializeWorkoutSets(value: WorkoutSet[][]) {
  return value.map((sets) => ({ sets }));
}

export function summarizeWorkoutSets(sets: WorkoutSet[], key: keyof WorkoutSet) {
  if (!sets.length) return '';
  return sets.every((set) => set[key] === sets[0][key])
    ? sets[0][key]
    : sets.map((set) => set[key] || '-').join(' / ');
}
