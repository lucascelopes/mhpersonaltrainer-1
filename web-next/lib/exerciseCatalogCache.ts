import type { Exercise } from '@/lib/types/workout';

const STORAGE_KEY = 'mhpersonal:exercise-catalog:v1';
const FILTER_KEY = 'mhpersonal:exercise-library-filters:v1';
const REFRESH_AFTER_MS = 5 * 60 * 1000;

type CatalogSnapshot = { savedAt: number; items: Exercise[] };
export type ExerciseLibraryFilters = { search: string; category: string; visible: number };

let memory: CatalogSnapshot | null = null;
const listeners = new Set<(items: Exercise[]) => void>();

export function subscribeExerciseCatalog(listener: (items: Exercise[]) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getCachedExerciseCatalog(): CatalogSnapshot | null {
  if (memory) return memory;
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || !('savedAt' in parsed) || typeof parsed.savedAt !== 'number' || !('items' in parsed) || !Array.isArray(parsed.items)) return null;
    const items = parsed.items.filter((item: unknown): item is Exercise =>
      Boolean(item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && 'nomeDoTreino' in item && typeof item.nomeDoTreino === 'string')
    );
    memory = { savedAt: parsed.savedAt, items };
    return memory;
  } catch {
    return null;
  }
}

export function shouldRefreshExerciseCatalog(snapshot: CatalogSnapshot): boolean {
  return Date.now() - snapshot.savedAt > REFRESH_AFTER_MS;
}

export function rememberExerciseCatalog(items: Exercise[]): void {
  saveCatalog({ savedAt: Date.now(), items });
}

function saveCatalog(catalog: CatalogSnapshot) {
  memory = catalog;
  listeners.forEach((listener) => listener(catalog.items));
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // The in-memory catalog remains available if browser storage is full.
  }
}

export function reconcileCatalogExercise(id: string, exercise: Exercise | null) {
  const snapshot = getCachedExerciseCatalog();
  if (!snapshot?.items.some((item) => item.id === id)) return;
  const items = snapshot.items.flatMap((item) => item.id !== id ? [item] : exercise ? [exercise] : []);
  saveCatalog({ ...snapshot, items });
}

export function getExerciseLibraryFilters(uid: string): ExerciseLibraryFilters | null {
  try {
    const filters = JSON.parse(window.sessionStorage.getItem(FILTER_KEY) || 'null');
    return filters?.uid === uid && typeof filters.search === 'string' && typeof filters.category === 'string' &&
      Number.isSafeInteger(filters.visible) && filters.visible > 0
      ? { search: filters.search, category: filters.category, visible: filters.visible } : null;
  } catch {
    return null;
  }
}

export function rememberExerciseLibraryFilters(uid: string, filters: ExerciseLibraryFilters) {
  if (!uid) return;
  try {
    window.sessionStorage.setItem(FILTER_KEY, JSON.stringify({ uid, ...filters }));
  } catch { /* The filters remain available on this screen. */ }
}

export function clearExerciseLibraryFilters() {
  try { window.sessionStorage.removeItem(FILTER_KEY); } catch { /* Browser storage can be unavailable. */ }
}

export function clearExerciseCatalog(): void {
  memory = null;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private browsing.
  }
}
