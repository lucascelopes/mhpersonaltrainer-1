'use client';

import { useEffect, useState } from 'react';
import { clearPersonalStudentsCache, getCachedPersonalStudentOptions, rememberPersonalStudents, toPersonalStudentOptions, type PersonalStudentOption } from '@/lib/personalStudentsCache';
import { firestoreService } from '@/lib/services/firestoreService';

export function usePersonalStudentOptions(uid: string, enabled: boolean): PersonalStudentOption[] {
  return usePersonalStudentRoster(enabled ? uid : '').students;
}

export function usePersonalStudentRoster(uid: string, requireDirectLink = false) {
  const [result, setResult] = useState<{
    uid: string;
    students: PersonalStudentOption[];
    error: string;
    complete: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!uid) return;
    const refresh = () => setAttempt((value) => value + 1);
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    setResult((current) => current?.uid === uid ? { ...current, error: '', complete: false } : null);
    firestoreService.getAlunosDoPersonal(uid, {
      throwOnError: true,
      onLinkedStudents: (rows) => {
        if (!active) return;
        const incoming = toPersonalStudentOptions(rows);
        setResult((current) => {
          const previous = current?.uid === uid ? current.students : getCachedPersonalStudentOptions(uid) ?? [];
          const merged = new Map(previous.map((student) => [student.id, student]));
          for (const student of incoming) merged.set(student.id, student);
          return { uid, students: [...merged.values()], error: '', complete: false };
        });
      },
    }).then((rows) => {
      if (!active) return;
      active = false;
      rememberPersonalStudents(uid, rows);
      setResult({ uid, students: toPersonalStudentOptions(rows), error: '', complete: true });
    }).catch((error) => {
      if (!active) return;
      active = false;
      const denied = error?.code === 'permission-denied';
      if (denied) clearPersonalStudentsCache();
      setResult((current) => ({
        uid,
        students: denied ? [] : current?.uid === uid ? current.students : getCachedPersonalStudentOptions(uid) || [],
        error: 'Não foi possível atualizar a lista de alunos.',
        complete: true,
      }));
    });
    return () => { active = false; };
  }, [uid, attempt]);

  const current = result?.uid === uid ? result : null;
  const roster = current?.students ?? (uid ? getCachedPersonalStudentOptions(uid) ?? [] : []);
  const students = requireDirectLink ? roster.filter((student) => student.vinculoDireto === true) : roster;
  return {
    students,
    hasUnconfirmedLinks: requireDirectLink && roster.some((student) => student.vinculoDireto === false),
    loading: Boolean(uid && !current?.complete),
    error: current?.error ?? '',
    retry: () => setAttempt((value) => value + 1),
  };
}
