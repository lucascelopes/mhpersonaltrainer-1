const storageKey = 'mhpersonal:student-list-filters:v1';
const statuses = ['todos', 'ativos', 'atencao', 'novos'] as const;

export type StudentListStatus = (typeof statuses)[number];
type Filters = { query: string; status: StudentListStatus };

export function readStudentListFilters(uid: string): Filters {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(storageKey) || 'null');
    if (stored?.uid === uid && typeof stored.query === 'string' && statuses.includes(stored.status)) {
      return { query: stored.query, status: stored.status };
    }
  } catch { /* Filters can still be changed when session storage is unavailable. */ }
  return { query: '', status: 'todos' };
}

export function rememberStudentListFilters(uid: string, filters: Filters) {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({ uid, ...filters }));
  } catch { /* Filters remain available on this screen. */ }
}

export function clearStudentListFilters() {
  try { window.sessionStorage.removeItem(storageKey); } catch { /* Browser storage can be unavailable. */ }
}
