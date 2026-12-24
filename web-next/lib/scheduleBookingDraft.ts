import type { AppointmentType } from './types/scheduling';

export const appointmentTypes: AppointmentType[] = ['treino', 'avaliacao', 'consulta', 'acompanhamento', 'online', 'presencial'];

export type ScheduleBookingDraft = {
  type: AppointmentType;
  date: string;
  start: string;
  end: string;
  notes: string;
  studentInput: string | null;
  personalInput: string;
  attempt?: { id: string; studentId: string; personalId: string; timeZone: string };
};

const storageKey = 'mhpersonal:schedule-booking-draft:v1';

export function readScheduleBookingDraft(scope: string): ScheduleBookingDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(storageKey) || 'null');
    const draft = stored?.draft;
    if (stored?.scope !== scope || !draft || !appointmentTypes.includes(draft.type) ||
        !['date', 'start', 'end', 'notes', 'personalInput'].every((key) => typeof draft[key] === 'string') ||
        (draft.studentInput !== null && typeof draft.studentInput !== 'string')) return null;
    const { attempt } = draft;
    if (attempt && !['id', 'studentId', 'personalId', 'timeZone'].every((key) => typeof attempt[key] === 'string')) {
      return { ...draft, attempt: undefined };
    }
    return draft;
  } catch {
    return null;
  }
}

export function rememberScheduleBookingDraft(scope: string, draft: ScheduleBookingDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({ scope, draft }));
  } catch { /* The form remains available in memory. */ }
}

export function clearScheduleBookingDraft(scope?: string, savedDraft?: ScheduleBookingDraft): void {
  if (typeof window === 'undefined') return;
  try {
    if (scope) {
      const current = readScheduleBookingDraft(scope);
      if (!current || (savedDraft && JSON.stringify(current) !== JSON.stringify(savedDraft))) return;
    }
    window.sessionStorage.removeItem(storageKey);
  } catch { /* The browser can disable storage. */ }
}
