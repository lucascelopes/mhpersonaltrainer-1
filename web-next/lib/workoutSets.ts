import type { UserWorkout, WorkoutSet } from './types/workout';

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

type CompatibilityFields = Pick<UserWorkout, 'treino' | 'seriesRep' | 'repeticoes' | 'carga' | 'intervalo' | 'videoUrls'>;
type NativeExercise = Record<string, unknown> & { nome?: string; exerciseId?: string };
const metric = (value: unknown) => (typeof value === 'string' || typeof value === 'number') ? String(value).trim() : '';
const exerciseKey = (value: unknown) => metric(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function findNativeExercise(value: unknown, name: string, index: number): NativeExercise | undefined {
  if (!Array.isArray(value)) return undefined;
  const key = exerciseKey(name);
  const indexed = value[index];
  if (indexed && typeof indexed === 'object' && exerciseKey(indexed.nome) === key) return indexed;
  const matches = value.filter((row) => row && typeof row === 'object' && exerciseKey(row.nome) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

export function readAssignedWorkoutSets(workout: CompatibilityFields, web: unknown, native: unknown): WorkoutSet[][] | undefined {
  const webSets = readWorkoutSets(web);
  if (!Array.isArray(native)) return webSets;
  return workout.treino.map((name, index) => {
    const saved = webSets?.[index] ?? [];
    const config = findNativeExercise(native, name, index);
    if (!config || !Array.isArray(config.seriesDetalhes) || !config.seriesDetalhes.length) return saved;

    // Older web builds kept the mobile configuration untouched during edits.
    const matchesSummary = [
      [workout.seriesRep?.[index], config.series],
      [workout.repeticoes?.[index], config.repeticoes],
      [workout.carga?.[index], config.carga],
      [workout.intervalo?.[index], config.intervalo],
    ].every(([value, nativeValue]) => value == null || nativeValue == null || metric(value) === metric(nativeValue));
    if (saved.length && !matchesSummary) return saved;

    return config.seriesDetalhes.map((entry) => ({
      reps: metric(entry?.repeticoes ?? config.repeticoes),
      load: metric(entry?.carga ?? config.carga),
      interval: metric(entry?.intervalo ?? config.intervalo),
    }));
  });
}

export function serializeNativeWorkoutExercises(
  workoutId: string,
  workout: CompatibilityFields,
  values: WorkoutSet[][],
  existing?: unknown,
) {
  return workout.treino.map((nome, index) => {
    const prior = findNativeExercise(existing, nome, index);
    const sets = values[index] ?? [];
    return {
      ...prior,
      exerciseId: prior?.exerciseId || `${workoutId}-${index}-${encodeURIComponent(exerciseKey(nome))}`,
      nome,
      series: workout.seriesRep?.[index] ?? sets.length,
      repeticoes: workout.repeticoes?.[index] ?? summarizeWorkoutSets(sets, 'reps'),
      carga: workout.carga?.[index] ?? summarizeWorkoutSets(sets, 'load'),
      intervalo: workout.intervalo?.[index] ?? summarizeWorkoutSets(sets, 'interval'),
      videoUrl: workout.videoUrls?.[index] || metric(prior?.videoUrl),
      seriesDetalhes: sets.map(({ reps, load, interval }) => ({
        repeticoes: reps,
        carga: load,
        intervalo: interval,
      })),
    };
  });
}
