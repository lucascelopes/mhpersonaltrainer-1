const storageKey = 'mhpersonal:notification-drafts:v1';

type Attempt = { signature: string; id: string };
export type NotificationDraft = {
  titulo: string;
  descricao: string;
  para: string;
  paraTodos: boolean;
  tipo: string;
  attempts: Attempt[];
};

type Entry = { key: string; draft: NotificationDraft };
const textFields = ['titulo', 'descricao', 'para', 'tipo'] as const;

function entries(): Entry[] {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter((entry) =>
      typeof entry?.key === 'string' && textFields.every((field) => typeof entry.draft?.[field] === 'string') &&
      typeof entry.draft.paraTodos === 'boolean' && Array.isArray(entry.draft.attempts) &&
      entry.draft.attempts.every((attempt: Attempt) =>
        typeof attempt?.signature === 'string' && typeof attempt.id === 'string' && /^[0-9a-f-]{36}$/.test(attempt.id)
      )) : [];
  } catch {
    return [];
  }
}

function save(items: Entry[]) {
  try {
    if (items.length) window.sessionStorage.setItem(storageKey, JSON.stringify(items));
    else window.sessionStorage.removeItem(storageKey);
  } catch { /* A blocked browser store does not prevent editing the form. */ }
}

export const readNotificationDraft = (key: string) => entries().find((entry) => entry.key === key)?.draft;

export function rememberNotificationDraft(key: string, draft: NotificationDraft) {
  save([...entries().filter((entry) => entry.key !== key), { key, draft }].slice(-8));
}

export const clearNotificationDraft = (key: string) => save(entries().filter((entry) => entry.key !== key));
export const clearNotificationDrafts = () => save([]);
