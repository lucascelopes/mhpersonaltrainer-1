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

function splitWorkoutSetMetric(value: string, count: number): string[] | undefined {
  if (count <= 1) return undefined;
  const entries = value.split(/\s+\/\s+/);
  if (entries.length !== count) return undefined;
  return entries.map((entry) => entry.trim() === '-' ? '' : entry.trim());
}

export function workoutSetMetric(value: number | string | undefined, count: number, index: number): string {
  const text = String(value ?? '').trim();
  return splitWorkoutSetMetric(text, count)?.[index] ?? text;
}

export function formatWorkoutMetric(value: number | string | undefined, unit: 'kg' | 's'): string {
  const text = String(value ?? '').trim();
  return /^\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?$/.test(text) ? `${text} ${unit}` : text;
}

export function getEditableWorkoutSets(
  saved: WorkoutSet[] | undefined,
  count: string,
  defaults: WorkoutSet,
): WorkoutSet[] {
  if (saved?.length) return saved;
  const size = Math.min(30, Math.max(1, Number.parseInt(count, 10) || 1));
  const expand = (value: string) => splitWorkoutSetMetric(value, size) ?? Array<string>(size).fill(value);
  const reps = expand(defaults.reps);
  const loads = expand(defaults.load);
  const intervals = expand(defaults.interval);
  return reps.map((value, index) => ({ reps: value, load: loads[index], interval: intervals[index] }));
}

export function getDisplayWorkoutSets(
  saved: WorkoutSet[] | undefined,
  count: number | string | undefined,
  metrics: Partial<Record<keyof WorkoutSet, number | string>>,
): WorkoutSet[] {
  if (saved?.length) return saved;

  const text = String(count ?? '').trim();
  const size = Number(text);
  if (!/^[1-9]\d*$/.test(text) || size > 30) return [];

  const metricText = (value: number | string | undefined) => String(value ?? '').trim().replace(/^[-—]$/, '');
  const defaults = {
    reps: metricText(metrics.reps),
    load: metricText(metrics.load),
    interval: metricText(metrics.interval),
  };
  const fields = Object.values(defaults);
  if (!fields.some(Boolean) || fields.some((value) => value.includes('/') && !splitWorkoutSetMetric(value, size))) {
    return [];
  }

  return getEditableWorkoutSets(undefined, text, defaults);
}

type CompatibilityFields = Pick<UserWorkout, 'treino' | 'seriesRep' | 'repeticoes' | 'carga' | 'intervalo' | 'videoUrls'>;
type NativeExercise = Record<string, unknown> & { nome?: string; exerciseId?: string };
export type WorkoutExerciseOrder = {
  originalNames: string[];
  originalIndexes: Array<number | null>;
  originalLayout: string;
};
const metric = (value: unknown) => (typeof value === 'string' || typeof value === 'number') ? String(value).trim() : '';
const exerciseKey = (value: unknown) => metric(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function workoutExerciseLayout(workout: Partial<Pick<UserWorkout,
  'treino' | 'seriesValues' | 'seriesRep' | 'repeticoes' | 'carga' | 'intervalo' | 'videoUrls' | 'fotoUrls'>>) {
  return JSON.stringify((workout.treino || []).map((name, index) => [
    name,
    metric(workout.seriesRep?.[index]),
    metric(workout.repeticoes?.[index]),
    metric(workout.carga?.[index]),
    metric(workout.intervalo?.[index]),
    metric(workout.videoUrls?.[index]),
    metric(workout.fotoUrls?.[index]),
    (workout.seriesValues?.[index] || []).map((set) => [metric(set.reps), metric(set.load), metric(set.interval)]),
  ]));
}

function findNativeExercise(value: unknown, name: string, index: number): NativeExercise | undefined {
  if (!Array.isArray(value)) return undefined;
  const key = exerciseKey(name);
  const indexed = value[index];
  if (indexed && typeof indexed === 'object' && exerciseKey(indexed.nome) === key) return indexed;
  const matches = value.filter((row) => row && typeof row === 'object' && exerciseKey(row.nome) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

export function readAssignedWorkoutExerciseIds(workout: Pick<UserWorkout, 'id' | 'treino'>, native: unknown) {
  return workout.treino.map((name, index) =>
    findNativeExercise(native, name, index)?.exerciseId || `${workout.id}-${index}`);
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

export function readAssignedWorkoutMedia(workout: Pick<UserWorkout, 'treino' | 'videoUrls' | 'fotoUrls'>, native: unknown) {
  if (!Array.isArray(native)) return { videoUrls: workout.videoUrls || [], fotoUrls: workout.fotoUrls || [] };
  const videos: string[] = [];
  const photos: string[] = [];
  workout.treino.forEach((name, index) => {
    const config = findNativeExercise(native, name, index);
    videos.push(metric(workout.videoUrls?.[index]) || metric(config?.videoUrl));
    photos.push(metric(workout.fotoUrls?.[index]) || metric(config?.fotoDoTreino));
  });
  return { videoUrls: videos, fotoUrls: photos };
}

export function serializeNativeWorkoutExercises(
  workoutId: string,
  workout: CompatibilityFields,
  values: WorkoutSet[][],
  existing?: unknown,
  order?: WorkoutExerciseOrder,
) {
  const previous = workout.treino.map((name, index) => {
    if (!order) return findNativeExercise(existing, name, index);
    const originalIndex = order.originalIndexes[index];
    return originalIndex == null ? undefined : findNativeExercise(existing, order.originalNames[originalIndex], originalIndex);
  });
  const ids = new Set(previous.map((item) => item?.exerciseId).filter(Boolean));
  return workout.treino.map((nome, index) => {
    const prior = previous[index];
    let exerciseId = prior?.exerciseId;
    if (!exerciseId) {
      exerciseId = `${workoutId}-${index}-${encodeURIComponent(exerciseKey(nome))}`;
      while (ids.has(exerciseId)) exerciseId += '-new';
      ids.add(exerciseId);
    }
    const sets = values[index] ?? [];
    return {
      ...prior,
      exerciseId,
      nome,
      series: workout.seriesRep?.[index] ?? sets.length,
      repeticoes: workout.repeticoes?.[index] ?? summarizeWorkoutSets(sets, 'reps'),
      carga: workout.carga?.[index] ?? summarizeWorkoutSets(sets, 'load'),
      intervalo: workout.intervalo?.[index] ?? summarizeWorkoutSets(sets, 'interval'),
      videoUrl: workout.videoUrls?.[index] || metric(prior?.videoUrl),
      seriesDetalhes: sets.map(({ reps, load, interval }, setIndex) => ({
        ...(Array.isArray(prior?.seriesDetalhes) ? prior.seriesDetalhes[setIndex] : undefined),
        repeticoes: reps,
        carga: load,
        intervalo: interval,
      })),
    };
  });
}
