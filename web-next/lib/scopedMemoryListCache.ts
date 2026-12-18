const MAX_ENTRIES = 40;
const STORAGE_KEY = 'mhpersonal:scoped-lists:v1';
const MAX_STORED_ENTRIES = 20;
const MAX_STORED_CHARS = 750_000;
const MAX_AGE_MS = 30 * 60 * 1000;
const entries = new Map<string, unknown[]>();
type StoredEntry = { ownerUid: string; scope: string; savedAt: number; items: unknown[] };

const persistsInSession = (scope: string) =>
  scope === 'notifications' || scope.startsWith('feedback:') || scope.startsWith('evaluations:');

const dateFields = new Set([
  'date', 'createdAt', 'updatedAt', 'prazoResposta', 'respondidoEm',
  'confirmadoEm', 'horaDeTermino', 'data', 'securityResolvedAt',
]);

const reviveDates = (key: string, value: unknown) => {
  if (!dateFields.has(key) || typeof value !== 'string') return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date;
};

const readStoredEntries = (): StoredEntry[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw, reviveDates) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is StoredEntry =>
      Boolean(entry && typeof entry === 'object' &&
        typeof entry.ownerUid === 'string' && typeof entry.scope === 'string' &&
        typeof entry.savedAt === 'number' && Array.isArray(entry.items) &&
        entry.items.every((item: unknown) => item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') &&
        entry.savedAt <= Date.now() && Date.now() - entry.savedAt < MAX_AGE_MS)
    );
  } catch {
    return [];
  }
};

const writeStoredEntries = (stored: StoredEntry[]) => {
  if (typeof window === 'undefined') return;
  try {
    const retained = stored.slice(-MAX_STORED_ENTRIES);
    let serialized = JSON.stringify(retained);
    while (serialized.length > MAX_STORED_CHARS && retained.length) {
      retained.shift();
      serialized = JSON.stringify(retained);
    }
    window.sessionStorage.setItem(STORAGE_KEY, serialized);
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
  const stored = readStoredEntries().find((entry) => entry.ownerUid === ownerUid && entry.scope === scope);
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
    const stored = readStoredEntries().filter((entry) => entry.ownerUid === ownerUid && entry.scope !== scope);
    writeStoredEntries([...stored, { ownerUid, scope, savedAt: Date.now(), items }]);
  }
}

export function forgetMemoryList(ownerUid: string, scope: string): void {
  if (!ownerUid || !scope) return;
  entries.delete(cacheKey(ownerUid, scope));
  if (persistsInSession(scope)) {
    writeStoredEntries(readStoredEntries().filter((entry) => entry.ownerUid !== ownerUid || entry.scope !== scope));
  }
}

export function clearScopedMemoryListCache(): void {
  entries.clear();
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* Storage may be unavailable. */ }
}
