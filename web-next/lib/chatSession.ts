const storageKey = 'mhpersonal:chat-inputs:v1';
type Entry = { key: string; value: string };

function entries(): Entry[] {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(stored) ? stored.filter((entry) => typeof entry?.key === 'string' && typeof entry.value === 'string') : [];
  } catch {
    return [];
  }
}

export const readChatInput = (key: string) => entries().find((entry) => entry.key === key)?.value || '';

export function rememberChatInput(key: string, value: string) {
  if (!key) return;
  try {
    const previous = entries().filter((entry) => entry.key !== key);
    const updated = value.trim() ? [...previous, { key, value }].slice(-12) : previous;
    if (updated.length) window.sessionStorage.setItem(storageKey, JSON.stringify(updated));
    else window.sessionStorage.removeItem(storageKey);
  } catch { /* The input remains usable when browser storage is unavailable. */ }
}

export function clearChatInputs() {
  try { window.sessionStorage.removeItem(storageKey); } catch { /* Browser storage can be unavailable. */ }
}
