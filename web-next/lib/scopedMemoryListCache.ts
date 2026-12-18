const MAX_ENTRIES = 40;
const entries = new Map<string, unknown[]>();

const cacheKey = (ownerUid: string, scope: string) => JSON.stringify([ownerUid, scope]);

export function getCachedMemoryList<T>(ownerUid: string, scope: string): T[] | null {
  if (!ownerUid || !scope) return null;
  return entries.get(cacheKey(ownerUid, scope)) as T[] | undefined || null;
}

export function rememberMemoryList<T>(ownerUid: string, scope: string, items: T[]): void {
  if (!ownerUid || !scope) return;
  const key = cacheKey(ownerUid, scope);
  entries.delete(key);
  entries.set(key, items);
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
}

export function forgetMemoryList(ownerUid: string, scope: string): void {
  if (!ownerUid || !scope) return;
  entries.delete(cacheKey(ownerUid, scope));
}

export function clearScopedMemoryListCache(): void {
  entries.clear();
}
