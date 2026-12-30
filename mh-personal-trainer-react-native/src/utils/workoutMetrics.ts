import type { WorkoutExercise } from '../types/workout';

export type MetricValue = number | string | null | undefined;

const numericTextPattern = /^\d+(?:[.,]\d+)?$/;

const normalizeNumericText = (value: string) => value.replace(',', '.');

export const parseMetricInput = (
  value: string,
  fallback: number | string
): number | string => {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  const normalized = normalizeNumericText(trimmed);
  if (numericTextPattern.test(normalized)) {
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return trimmed;
};

export const coerceMetricValue = (
  value: unknown,
  fallback: number | string
): number | string => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string') {
    return parseMetricInput(value, fallback);
  }
  return fallback;
};

export const formatMetricText = (value: MetricValue): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  return value.trim();
};

export const formatMetricWithSuffix = (value: MetricValue, suffix: string): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (value <= 0) return '';
    return `${value}${suffix}`;
  }
  return value.trim();
};

export const toNumericMetric = (value: MetricValue, fallback: number): number => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    const normalized = normalizeNumericText(trimmed);
    if (numericTextPattern.test(normalized)) {
      const parsed = Number(normalized);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
    const match = normalized.match(/[\d.]+/);
    if (match) {
      const parsed = Number(match[0]);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
  }
  return fallback;
};

export const normalizeWeight = (value: number): number =>
  Math.round(Math.max(0, Number.isFinite(value) ? value : 0) * 10) / 10;

export function workoutLoadOverrideKey(exercise: WorkoutExercise, setIndex: number): string {
  return JSON.stringify([exercise.exerciseId, exercise.seriesDetalhes?.length ? setIndex : null]);
}

export function resolveWorkoutSetLoad(
  exercise: WorkoutExercise | undefined,
  setIndex: number,
  overrides: Record<string, number>,
): number {
  if (!exercise) return 0;
  const override = overrides[workoutLoadOverrideKey(exercise, setIndex)];
  const prescribed = exercise.seriesDetalhes?.[setIndex]?.carga ?? exercise.carga;
  return normalizeWeight(override ?? toNumericMetric(prescribed, 0));
}

export function changePrescribedWorkoutLoad(
  exercise: WorkoutExercise,
  setIndex: number,
  weight: number,
): WorkoutExercise | undefined {
  const carga = normalizeWeight(weight);
  if (!exercise.seriesDetalhes?.length) return { ...exercise, carga };
  if (!exercise.seriesDetalhes[setIndex]) return undefined;

  const seriesDetalhes = exercise.seriesDetalhes.map((set, index) =>
    index === setIndex ? { ...set, carga } : set
  );
  const loads = seriesDetalhes.map((set) => formatMetricText(set.carga ?? exercise.carga));
  const summary = loads.every((load) => load === loads[0])
    ? loads[0]
    : loads.map((load) => load || '-').join(' / ');
  return { ...exercise, carga: summary, seriesDetalhes };
}
