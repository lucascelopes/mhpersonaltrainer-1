const MAX_ENTRIES = 40;
const STORAGE_KEY = 'mhpersonal:scoped-lists:v1';
const PUBLIC_STORAGE_KEY = 'mhpersonal:public-lists:v1';
const MAX_STORED_ENTRIES = 20;
const MAX_STORED_CHARS = 750_000;
const MAX_AGE_MS = 30 * 60 * 1000;
const entries = new Map<string, unknown[]>();
type StoredEntry = { ownerUid: string; scope: string; savedAt: number; items: unknown[] };

const persistsInSession = (scope: string) =>
  scope === 'notifications' || scope.startsWith('feedback:') || scope.startsWith('evaluations:') ||
  scope === 'chat:personal-conversations' || scope === 'chat:student-conversations' ||
  scope.startsWith('chat:personal:') || scope === 'academy:plans' ||
  scope === 'academy:personal-directory' || scope.startsWith('academy:agenda:') ||
  /^academy:[^:]+:(roster|invoices)$/.test(scope) ||
  scope === 'agenda-fit:personals' || scope === 'agenda-fit:counts' || scope === 'agenda-fit:appointments';

const isStoredItem = (item: unknown, scope: string): boolean => {
  if (!item || typeof item !== 'object') return false;
  if (scope === 'agenda-fit:counts') {
    return Object.values(item).every((count) => typeof count === 'number' && Number.isFinite(count));
  }
  if (scope.endsWith(':roster')) {
    return 'personals' in item && Array.isArray(item.personals) &&
      'students' in item && Array.isArray(item.students) &&
      [...item.personals, ...item.students].every((person) =>
        person && typeof person === 'object' && 'id' in person && typeof person.id === 'string');
  }
  return 'id' in item && typeof item.id === 'string';
};

const dateFields = new Set([
  'date', 'createdAt', 'updatedAt', 'prazoResposta', 'respondidoEm',
  'confirmadoEm', 'horaDeTermino', 'data', 'securityResolvedAt',
  'lastMessageAt', 'lastActive', 'personalVinculadoEm',
]);

const reviveDates = (key: string, value: unknown) => {
  if (key === 'datas' && Array.isArray(value)) {
    return value.map((item) => {
      if (typeof item !== 'string') return item;
      const date = new Date(item);
      return Number.isNaN(date.getTime()) ? item : date;
    });
  }
  if (!dateFields.has(key) || typeof value !== 'string') return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date;
};

const storageKey = (ownerUid: string) => ownerUid === 'public' ? PUBLIC_STORAGE_KEY : STORAGE_KEY;

const readStoredEntries = (ownerUid: string): StoredEntry[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(storageKey(ownerUid));
    const parsed: unknown = raw ? JSON.parse(raw, reviveDates) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is StoredEntry =>
      Boolean(entry && typeof entry === 'object' &&
        typeof entry.ownerUid === 'string' && typeof entry.scope === 'string' &&
        typeof entry.savedAt === 'number' && Array.isArray(entry.items) &&
        persistsInSession(entry.scope) && entry.items.every((item: unknown) => isStoredItem(item, entry.scope)) &&
        entry.savedAt <= Date.now() && Date.now() - entry.savedAt < MAX_AGE_MS)
    );
  } catch {
    return [];
  }
};

const writeStoredEntries = (ownerUid: string, stored: StoredEntry[]) => {
  if (typeof window === 'undefined') return;
  try {
    const retained: StoredEntry[] = [];
    for (const entry of stored.slice(-MAX_STORED_ENTRIES).reverse()) {
      const candidate = [entry, ...retained];
      if (JSON.stringify(candidate).length <= MAX_STORED_CHARS) retained.unshift(entry);
    }
    window.sessionStorage.setItem(storageKey(ownerUid), JSON.stringify(retained));
  } catch {
    // The in-memory list remains available when browser storage is full.
  }
};

const cacheKey = (ownerUid: string, scope: string) => JSON.stringify([ownerUid, scope]);

export function getCachedMemoryList<T>(ownerUid: string, scope: string): T[] | null {
  if (!ownerUid || !scope) return null;
  const key = cacheKey(ownerUid, scope);
  const memory = entries.get(key);
  if (memory) return memory as T[];
  if (!persistsInSession(scope)) return null;
  const stored = readStoredEntries(ownerUid).find((entry) => entry.ownerUid === ownerUid && entry.scope === scope);
  if (!stored) return null;
  entries.set(key, stored.items);
  return stored.items as T[];
}

export function rememberMemoryList<T>(ownerUid: string, scope: string, items: T[]): void {
  if (!ownerUid || !scope) return;
  const key = cacheKey(ownerUid, scope);
  entries.delete(key);
  entries.set(key, items);
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
  if (persistsInSession(scope)) {
    const stored = readStoredEntries(ownerUid).filter((entry) => entry.ownerUid === ownerUid && entry.scope !== scope);
    writeStoredEntries(ownerUid, [...stored, { ownerUid, scope, savedAt: Date.now(), items }]);
  }
}

export function forgetMemoryList(ownerUid: string, scope: string): void {
  if (!ownerUid || !scope) return;
  entries.delete(cacheKey(ownerUid, scope));
  if (persistsInSession(scope)) {
    writeStoredEntries(ownerUid, readStoredEntries(ownerUid).filter((entry) => entry.ownerUid !== ownerUid || entry.scope !== scope));
  }
}

export function clearScopedMemoryListCache(): void {
  entries.clear();
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(PUBLIC_STORAGE_KEY);
  } catch { /* Storage may be unavailable. */ }
}
