const storageKey = 'mhpersonal:support-draft:v1';
const fields = ['queue', 'category', 'priority', 'title', 'description', 'impact', 'contextLink', 'preferredContact'] as const;
type SupportDraft = Record<(typeof fields)[number], string>;
type Entry = { key: string; draft: SupportDraft };

function entries(): Entry[] {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(stored) ? stored.filter((item) =>
      typeof item?.key === 'string' && fields.every((field) => typeof item.draft?.[field] === 'string')) : [];
  } catch {
    return [];
  }
}

function save(items: Entry[]) {
  try {
    if (items.length) window.sessionStorage.setItem(storageKey, JSON.stringify(items));
    else window.sessionStorage.removeItem(storageKey);
  } catch { /* Inputs remain usable when browser storage is unavailable. */ }
}

export const getSupportDraft = (key: string) => entries().find((entry) => entry.key === key)?.draft;

export function rememberSupportDraft(key: string, draft: SupportDraft) {
  const previous = entries().filter((entry) => entry.key !== key);
  save(draft.title || draft.description || draft.impact || draft.contextLink
    ? [...previous, { key, draft }].slice(-8)
    : previous);
}

export const clearSupportDrafts = () => save([]);
