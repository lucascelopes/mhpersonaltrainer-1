import type { Aluno } from '@/lib/services/firestoreService';

export type PersonalStudentOption = Pick<Aluno, 'id' | 'nome'> & Partial<Pick<Aluno, 'uid' | 'email' | 'vinculoDireto' | 'vinculoPorId' | 'photoUrl'>>;

export const toPersonalStudentOptions = (students: Aluno[]): PersonalStudentOption[] =>
  students.map(({ id, uid, nome, email, vinculoDireto, vinculoPorId, photoUrl }) => ({ id, uid, nome, email, vinculoDireto, vinculoPorId, photoUrl }));

export function mergeConfirmedRoster<T extends { id: string; vinculoPorId?: boolean }>(
  previous: readonly T[],
  linked: readonly T[],
): T[] {
  const confirmedIds = new Set(linked.map((student) => student.id));
  const merged = new Map(previous
    .filter((student) => !student.vinculoPorId || confirmedIds.has(student.id))
    .map((student) => [student.id, student]));
  for (const student of linked) merged.set(student.id, student);
  return Array.from(merged.values());
}

const STORAGE_KEY = 'mhpersonal:student-options';
let cachedRoster: { uid: string; students: Aluno[] } | null = null;

const reviveDate = (value: unknown): Date | undefined => {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
};

export function getCachedPersonalStudents(uid: string): Aluno[] | null {
  if (cachedRoster?.uid === uid) return cachedRoster.students;
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || !('uid' in saved) || saved.uid !== uid || !('roster' in saved) || !Array.isArray(saved.roster)) return null;
    if (!saved.roster.every((item: unknown) => item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && 'nome' in item && typeof item.nome === 'string')) return null;
    const students = (saved.roster as Array<Aluno & { ultimoTreino?: unknown }>).map(({ ultimoTreino, ...student }) => ({
      ...student,
      ultimoAcesso: reviveDate(student.ultimoAcesso ?? ultimoTreino),
      alunoDesde: reviveDate(student.alunoDesde),
      personalVinculadoEm: reviveDate(student.personalVinculadoEm),
    }));
    cachedRoster = { uid, students };
    return students;
  } catch {
    return null;
  }
}

export function getCachedPersonalStudentOptions(uid: string): PersonalStudentOption[] | null {
  const current = getCachedPersonalStudents(uid);
  if (current) return toPersonalStudentOptions(current);
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.sessionStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || !('uid' in parsed) || parsed.uid !== uid || !('students' in parsed) || !Array.isArray(parsed.students)) return null;
    return parsed.students.filter((item: unknown): item is PersonalStudentOption =>
      Boolean(item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && 'nome' in item && typeof item.nome === 'string')
    );
  } catch {
    return null;
  }
}

export function rememberPersonalStudents(uid: string, students: Aluno[]): void {
  cachedRoster = { uid, students };
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
      uid,
      roster: students,
      students: toPersonalStudentOptions(students),
    }));
  } catch {
    // The in-memory list remains available when browser storage is disabled.
  }
}

export function clearPersonalStudentsCache(): void {
  cachedRoster = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Browser storage may be unavailable in private sessions.
  }
}
