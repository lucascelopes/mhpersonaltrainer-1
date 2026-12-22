const storageKey = 'mhpersonal:workout-execution:v1';
const maxDrafts = 8;

export type WorkoutExecution = {
  exercise: number;
  set: number;
  completed: number[];
  performedSets: number;
  elapsed: number;
  paused: boolean;
  ready: boolean;
};

type StoredDraft = { key: string; execution: WorkoutExecution };

export const newWorkoutExecution = (): WorkoutExecution => ({
  exercise: 0,
  set: 0,
  completed: [],
  performedSets: 0,
  elapsed: 0,
  paused: false,
  ready: false,
});

function drafts(): StoredDraft[] {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter((entry) => typeof entry?.key === 'string') : [];
  } catch {
    return [];
  }
}

const nonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function readWorkoutExecution(key: string, setCounts: number[]): WorkoutExecution {
  const entry = drafts().find((draft) => draft.key === key)?.execution;
  if (!entry || !nonNegativeInt(entry.exercise) || entry.exercise >= setCounts.length ||
    !nonNegativeInt(entry.set) || entry.set >= setCounts[entry.exercise] ||
    !nonNegativeInt(entry.performedSets) || !nonNegativeInt(entry.elapsed) ||
    typeof entry.paused !== 'boolean' || typeof entry.ready !== 'boolean' ||
    !Array.isArray(entry.completed) ||
    !entry.completed.every((index) => nonNegativeInt(index) && index <= entry.exercise)) {
    return newWorkoutExecution();
  }
  return entry;
}

function writeDrafts(items: StoredDraft[]) {
  try {
    if (items.length) window.sessionStorage.setItem(storageKey, JSON.stringify(items));
    else window.sessionStorage.removeItem(storageKey);
  } catch { /* The workout can continue with its current in-memory state. */ }
}

export function rememberWorkoutExecution(key: string, execution: WorkoutExecution) {
  writeDrafts([...drafts().filter((draft) => draft.key !== key), { key, execution }].slice(-maxDrafts));
}

export const forgetWorkoutExecution = (key: string) =>
  writeDrafts(drafts().filter((draft) => draft.key !== key));

export const clearWorkoutExecutions = () => writeDrafts([]);
