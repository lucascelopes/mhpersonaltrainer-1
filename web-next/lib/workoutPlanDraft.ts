import type { WorkoutExerciseDraft } from './workoutTemplates';

const storageKey = 'mhpersonal:workout-plan-drafts:v1';
const textFields = ['nome', 'objetivo', 'duracao', 'targetUserId', 'templateId'] as const;
const exerciseFields = ['id', 'name', 'category', 'photoUrl', 'sets', 'reps', 'load', 'interval', 'videoUrl'] as const;

export type WorkoutPlanDraft = Record<(typeof textFields)[number], string> & {
  dias: string[];
  selectedExercises: WorkoutExerciseDraft[];
  scope: 'user' | 'public';
  pickedStudentId: string | null;
  saveAttempts?: { targetId: string; workoutId: string; scope?: 'user' | 'public' }[];
};

type Entry = { key: string; draft: WorkoutPlanDraft };

const isDraft = (draft: WorkoutPlanDraft | undefined): draft is WorkoutPlanDraft =>
  Boolean(draft && textFields.every((field) => typeof draft[field] === 'string') &&
    (draft.scope === 'user' || draft.scope === 'public') &&
    (draft.pickedStudentId === null || typeof draft.pickedStudentId === 'string') &&
    (draft.saveAttempts === undefined || (
      Array.isArray(draft.saveAttempts) && draft.saveAttempts.every((attempt) =>
        attempt && typeof attempt.targetId === 'string' &&
        (attempt.scope === undefined || attempt.scope === 'user' || attempt.scope === 'public') &&
        typeof attempt.workoutId === 'string' && /^[0-9a-f-]{36}$/.test(attempt.workoutId)
      )
    )) &&
    Array.isArray(draft.dias) && draft.dias.every((day) => typeof day === 'string') &&
    Array.isArray(draft.selectedExercises) && draft.selectedExercises.every((exercise) =>
      exercise && exerciseFields.every((field) => typeof exercise[field] === 'string') &&
      (exercise.seriesValues === undefined || (
        Array.isArray(exercise.seriesValues) && exercise.seriesValues.every((series) =>
          series && [series.reps, series.load, series.interval].every((field) => typeof field === 'string')
        )
      ))
    )
  );

function entries(): Entry[] {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter((entry) => typeof entry?.key === 'string' && isDraft(entry.draft)) : [];
  } catch {
    return [];
  }
}

function save(items: Entry[]) {
  try {
    if (items.length) window.sessionStorage.setItem(storageKey, JSON.stringify(items));
    else window.sessionStorage.removeItem(storageKey);
  } catch { /* The form remains usable when browser storage is unavailable. */ }
}

export const readWorkoutPlanDraft = (key: string) => entries().find((entry) => entry.key === key)?.draft;

export function writeWorkoutPlanDraft(key: string, draft: WorkoutPlanDraft) {
  save([...entries().filter((entry) => entry.key !== key), { key, draft }].slice(-8));
}

export const removeWorkoutPlanDraft = (key: string) => save(entries().filter((entry) => entry.key !== key));

export const clearWorkoutPlanDrafts = () => save([]);
