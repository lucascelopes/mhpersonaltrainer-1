import type { AerobicWorkout, UserWorkout } from '@/lib/types/workout';

const STORAGE_KEY = 'mhpersonal:own-workouts:v1';
const STUDENT_STORAGE_KEY = 'mhpersonal:student-workouts:v1';
const AEROBIC_STORAGE_KEY = 'mhpersonal:own-aerobic-workouts:v1';
const STUDENT_AEROBIC_STORAGE_KEY = 'mhpersonal:student-aerobic-workouts:v1';
const OWN_WORKOUT_DETAIL_KEY = 'mhpersonal:own-workout-detail:v1';
const REFRESH_AFTER_MS = 15_000;
const MAX_ENTRIES = 30;

type Entry = { ownerUid: string; targetUid: string; archived: boolean; savedAt: number; items: UserWorkout[] };
type WorkoutListener<T> = (items: T[], accessDenied?: true) => void;
const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<WorkoutListener<UserWorkout>>>();
type AerobicEntry = { ownerUid: string; targetUid: string; savedAt: number; items: AerobicWorkout[] };
const aerobicEntries = new Map<string, AerobicEntry>();
const aerobicListeners = new Map<string, Set<WorkoutListener<AerobicWorkout>>>();

const keyFor = (ownerUid: string, targetUid: string, archived: boolean) => JSON.stringify([ownerUid, targetUid, archived]);
const dateOrUndefined = (value: unknown): Date | undefined => {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
};
const reviveItems = (items: UserWorkout[]) => items.map((item) => ({
  ...item,
  data: dateOrUndefined(item.data),
  lastCompletedAt: dateOrUndefined(item.lastCompletedAt),
  lastSessionAt: dateOrUndefined(item.lastSessionAt),
  createdAt: dateOrUndefined(item.createdAt),
  updatedAt: dateOrUndefined(item.updatedAt),
}));

export function getCachedUserWorkouts(ownerUid: string, targetUid: string, archived: boolean): Entry | null {
  if (!ownerUid || !targetUid) return null;
  const key = keyFor(ownerUid, targetUid, archived);
  const memory = entries.get(key);
  if (memory) return memory;
  if (typeof window === 'undefined') return null;
  try {
    if (ownerUid !== targetUid) {
      const raw = window.sessionStorage.getItem(STUDENT_STORAGE_KEY);
      if (!raw) return null;
      const stored: unknown = JSON.parse(raw);
      if (!stored || typeof stored !== 'object' || !('ownerUid' in stored) || stored.ownerUid !== ownerUid || !('lists' in stored) || !Array.isArray(stored.lists)) return null;
      const saved = (stored.lists as Entry[]).find((item) => item.targetUid === targetUid && item.archived === archived);
      if (!saved || typeof saved.savedAt !== 'number' || !Array.isArray(saved.items) || !saved.items.every((item) => item && typeof item.id === 'string' && Array.isArray(item.treino))) return null;
      const entry: Entry = { ownerUid, targetUid, archived, savedAt: saved.savedAt, items: reviveItems(saved.items) };
      entries.set(key, entry);
      return entry;
    }
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('ownerUid' in parsed) || parsed.ownerUid !== ownerUid || !('lists' in parsed) || !parsed.lists || typeof parsed.lists !== 'object') return null;
    const list = (parsed.lists as Record<string, unknown>)[archived ? 'archived' : 'active'];
    if (!list || typeof list !== 'object' || !('savedAt' in list) || typeof list.savedAt !== 'number' || !('items' in list) || !Array.isArray(list.items) || !list.items.every((item) => item && typeof item === 'object' && typeof item.id === 'string' && Array.isArray(item.treino))) return null;
    const entry: Entry = { ownerUid, targetUid, archived, savedAt: list.savedAt, items: reviveItems(list.items as UserWorkout[]) };
    entries.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function getCachedOwnWorkoutDetail(uid: string, workoutId: string): UserWorkout | null {
  if (!uid || !workoutId || typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(OWN_WORKOUT_DETAIL_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    if (stored?.uid !== uid || stored.workout?.id !== workoutId || !Array.isArray(stored.workout.treino)) return null;
    return reviveItems([stored.workout])[0];
  } catch {
    return null;
  }
}

export function rememberOwnWorkoutDetail(uid: string, workout: UserWorkout): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(OWN_WORKOUT_DETAIL_KEY, JSON.stringify({ uid, workout }));
  } catch { /* The active workout is still available in memory. */ }
}

export function forgetOwnWorkoutDetail(uid: string, workoutId: string): void {
  if (!getCachedOwnWorkoutDetail(uid, workoutId)) return;
  try {
    window.sessionStorage.removeItem(OWN_WORKOUT_DETAIL_KEY);
  } catch { /* Storage may be unavailable. */ }
}

export function shouldRefreshUserWorkouts(entry: { savedAt: number }): boolean {
  return Date.now() - entry.savedAt > REFRESH_AFTER_MS;
}

export function rememberUserWorkouts(ownerUid: string, targetUid: string, archived: boolean, items: UserWorkout[]): void {
  if (!ownerUid || !targetUid) return;
  const key = keyFor(ownerUid, targetUid, archived);
  const entry: Entry = { ownerUid, targetUid, archived, savedAt: Date.now(), items };
  entries.delete(key);
  entries.set(key, entry);
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
  listeners.get(key)?.forEach((listener) => listener(items));
  if (typeof window === 'undefined') return;
  try {
    if (ownerUid !== targetUid) {
      const raw = window.sessionStorage.getItem(STUDENT_STORAGE_KEY);
      const stored = raw ? JSON.parse(raw) as { ownerUid?: string; lists?: Entry[] } : null;
      const previous = stored?.ownerUid === ownerUid && Array.isArray(stored.lists) ? stored.lists : [];
      const lists = [...previous.filter((item) => item.targetUid !== targetUid || item.archived !== archived), entry].slice(-MAX_ENTRIES);
      window.sessionStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify({ ownerUid, lists }));
      return;
    }
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) as { ownerUid?: string; lists?: Record<string, unknown> } : null;
    const lists = stored?.ownerUid === ownerUid && stored.lists ? stored.lists : {};
    lists[archived ? 'archived' : 'active'] = { savedAt: entry.savedAt, items };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ownerUid, lists }));
  } catch {
    // Memory cache remains available when session storage is full.
  }
}

export function subscribeUserWorkouts(ownerUid: string, targetUid: string, archived: boolean, listener: WorkoutListener<UserWorkout>): () => void {
  const key = keyFor(ownerUid, targetUid, archived);
  const group = listeners.get(key) || new Set<WorkoutListener<UserWorkout>>();
  group.add(listener);
  listeners.set(key, group);
  return () => {
    group.delete(listener);
    if (!group.size) listeners.delete(key);
  };
}

export function invalidateUserWorkouts(ownerUid: string, targetUid: string): void {
  entries.delete(keyFor(ownerUid, targetUid, false));
  entries.delete(keyFor(ownerUid, targetUid, true));
  if (typeof window === 'undefined') return;
  try {
    if (ownerUid !== targetUid) {
      const raw = window.sessionStorage.getItem(STUDENT_STORAGE_KEY);
      if (!raw) return;
      const stored = JSON.parse(raw) as { ownerUid?: string; lists?: Entry[] };
      if (stored.ownerUid !== ownerUid || !Array.isArray(stored.lists)) return;
      const lists = stored.lists.filter((item) => item.targetUid !== targetUid);
      window.sessionStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify({ ownerUid, lists }));
      return;
    }
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* Storage may be unavailable. */ }
}

export function getCachedAerobicWorkouts(ownerUid: string, targetUid: string): AerobicEntry | null {
  if (!ownerUid || !targetUid) return null;
  const key = keyFor(ownerUid, targetUid, false);
  const memory = aerobicEntries.get(key);
  if (memory) return memory;
  if (typeof window === 'undefined') return null;
  try {
    const saved: unknown = ownerUid === targetUid
      ? JSON.parse(window.sessionStorage.getItem(AEROBIC_STORAGE_KEY) || 'null')
      : readStudentAerobicLists(ownerUid)?.find((item) => item?.targetUid === targetUid);
    if (!saved || typeof saved !== 'object' || !('ownerUid' in saved) || saved.ownerUid !== ownerUid ||
        !('savedAt' in saved) || typeof saved.savedAt !== 'number' || !('items' in saved) || !Array.isArray(saved.items) ||
        !saved.items.every((item) => item && typeof item.id === 'string' && Array.isArray(item.items))) return null;
    const entry: AerobicEntry = {
      ownerUid,
      targetUid,
      savedAt: saved.savedAt,
      items: (saved.items as AerobicWorkout[]).map((item) => ({ ...item, createdAt: dateOrUndefined(item.createdAt), updatedAt: dateOrUndefined(item.updatedAt) })),
    };
    aerobicEntries.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

function readStudentAerobicLists(ownerUid: string): AerobicEntry[] | null {
  const stored = JSON.parse(window.sessionStorage.getItem(STUDENT_AEROBIC_STORAGE_KEY) || 'null');
  return stored?.ownerUid === ownerUid && Array.isArray(stored.lists) ? stored.lists : null;
}

export function rememberAerobicWorkouts(ownerUid: string, targetUid: string, items: AerobicWorkout[]): void {
  if (!ownerUid || !targetUid) return;
  const key = keyFor(ownerUid, targetUid, false);
  const entry: AerobicEntry = { ownerUid, targetUid, savedAt: Date.now(), items };
  aerobicEntries.delete(key);
  aerobicEntries.set(key, entry);
  if (aerobicEntries.size > MAX_ENTRIES) aerobicEntries.delete(aerobicEntries.keys().next().value as string);
  aerobicListeners.get(key)?.forEach((listener) => listener(items));
  if (typeof window === 'undefined') return;
  try {
    if (ownerUid === targetUid) {
      window.sessionStorage.setItem(AEROBIC_STORAGE_KEY, JSON.stringify(entry));
    } else {
      const lists = readStudentAerobicLists(ownerUid)?.filter((item) => item?.targetUid !== targetUid) || [];
      window.sessionStorage.setItem(STUDENT_AEROBIC_STORAGE_KEY, JSON.stringify({ ownerUid, lists: [...lists, entry].slice(-MAX_ENTRIES) }));
    }
  } catch { /* Memory cache remains available. */ }
}

export function subscribeAerobicWorkouts(ownerUid: string, targetUid: string, listener: WorkoutListener<AerobicWorkout>): () => void {
  const key = keyFor(ownerUid, targetUid, false);
  const group = aerobicListeners.get(key) || new Set<WorkoutListener<AerobicWorkout>>();
  group.add(listener);
  aerobicListeners.set(key, group);
  return () => {
    group.delete(listener);
    if (!group.size) aerobicListeners.delete(key);
  };
}

export function invalidateAerobicWorkouts(ownerUid: string, targetUid: string): void {
  aerobicEntries.delete(keyFor(ownerUid, targetUid, false));
  if (typeof window === 'undefined') return;
  try {
    if (ownerUid === targetUid) {
      window.sessionStorage.removeItem(AEROBIC_STORAGE_KEY);
    } else {
      const stored = readStudentAerobicLists(ownerUid);
      if (!stored) return;
      const lists = stored.filter((item) => item?.targetUid !== targetUid);
      if (lists.length) window.sessionStorage.setItem(STUDENT_AEROBIC_STORAGE_KEY, JSON.stringify({ ownerUid, lists }));
      else window.sessionStorage.removeItem(STUDENT_AEROBIC_STORAGE_KEY);
    }
  } catch { /* Storage may be unavailable. */ }
}

export function rejectUserWorkoutAccess(ownerUid: string, targetUid: string): void {
  invalidateUserWorkouts(ownerUid, targetUid);
  for (const archived of [false, true]) {
    listeners.get(keyFor(ownerUid, targetUid, archived))?.forEach((listener) => listener([], true));
  }
}

export function rejectAerobicWorkoutAccess(ownerUid: string, targetUid: string): void {
  invalidateAerobicWorkouts(ownerUid, targetUid);
  aerobicListeners.get(keyFor(ownerUid, targetUid, false))?.forEach((listener) => listener([], true));
}

export function clearUserWorkoutsCache(): void {
  entries.clear();
  listeners.clear();
  aerobicEntries.clear();
  aerobicListeners.clear();
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STUDENT_STORAGE_KEY);
    window.sessionStorage.removeItem(AEROBIC_STORAGE_KEY);
    window.sessionStorage.removeItem(STUDENT_AEROBIC_STORAGE_KEY);
    window.sessionStorage.removeItem(OWN_WORKOUT_DETAIL_KEY);
  } catch { /* Storage may be unavailable. */ }
}
