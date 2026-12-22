import type { Appointment } from './types/scheduling';

const STORAGE_KEY = 'mhpersonal:agenda:v1';
const PERSONAL_TODAY_KEY = 'mhpersonal:personal-today:v1';
type DatedItem = { data: Date; createdAt?: Date; updatedAt?: Date };
type Entry<T> = { uid: string; role: string; items: T[] };
let memory: Entry<any> | null = null;

export type PersonalTodayItem = { id: string; hour: string; title: string; detail: string };

export function getAgendaScope(role: string | null, userId: string) {
  return role === 'admin' ? (userId ? `admin:${userId}` : '') : role || '';
}

export function getCachedPersonalToday(uid: string, role: string, day: string): PersonalTodayItem[] | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.sessionStorage.getItem(PERSONAL_TODAY_KEY);
    if (!raw) return null;
    const snapshot = JSON.parse(raw);
    if (snapshot?.uid !== uid || snapshot.role !== role || snapshot.day !== day || !Array.isArray(snapshot.items)) return null;
    return snapshot.items.every((item: PersonalTodayItem) => item &&
      [item.id, item.hour, item.title, item.detail].every((value) => typeof value === 'string'))
      ? snapshot.items : null;
  } catch { return null; }
}

export function rememberPersonalToday(uid: string, role: string, day: string, items: PersonalTodayItem[]): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.sessionStorage.setItem(PERSONAL_TODAY_KEY, JSON.stringify({ uid, role, day, items }));
  } catch { /* The live snapshot remains available. */ }
}

export function getCachedAgenda<T extends DatedItem>(uid: string, role: string): T[] | null {
  if (!uid || !role) return null;
  if (memory?.uid === uid && memory.role === role) return memory.items as T[];
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('uid' in parsed) || parsed.uid !== uid || !('role' in parsed) || parsed.role !== role || !('items' in parsed) || !Array.isArray(parsed.items)) return null;
    const items = parsed.items.filter((item): item is T => item && typeof item === 'object' && typeof item.id === 'string' && Boolean(item.data))
      .map((item) => ({ ...item, data: new Date(item.data), createdAt: item.createdAt ? new Date(item.createdAt) : undefined, updatedAt: item.updatedAt ? new Date(item.updatedAt) : undefined }));
    if (items.some((item) => Number.isNaN(item.data.getTime()))) return null;
    memory = { uid, role, items };
    return items;
  } catch { return null; }
}

export function rememberAgenda<T extends DatedItem>(uid: string, role: string, items: T[]): void {
  if (!uid || !role) return;
  memory = { uid, role, items };
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory)); } catch { /* Memory remains available. */ }
}

export function reconcileCachedAppointment(uid: string, scope: string, appointmentId: string, updated: Appointment | null) {
  const items = getCachedAgenda<Appointment & { source?: string; route?: string }>(uid, scope);
  if (!items?.some((item) => item.source === 'appointment' && item.id === appointmentId)) return;
  rememberAgenda(uid, scope, items.flatMap((item) =>
    item.source !== 'appointment' || item.id !== appointmentId ? [item]
      : updated ? [{ ...item, ...updated }] : []
  ));
}

export function clearAgendaCache(): void {
  memory = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(PERSONAL_TODAY_KEY);
  } catch { /* Storage may be unavailable. */ }
}
