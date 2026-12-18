const STORAGE_KEY = 'mhpersonal:agenda:v1';
type DatedItem = { data: Date; createdAt?: Date; updatedAt?: Date };
type Entry<T> = { uid: string; role: string; items: T[] };
let memory: Entry<any> | null = null;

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

export function clearAgendaCache(): void {
  memory = null;
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* Storage may be unavailable. */ }
}
