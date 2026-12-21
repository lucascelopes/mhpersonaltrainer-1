'use client';

import { useEffect, useState } from 'react';
import { clearPersonalStudentsCache, getCachedPersonalStudentOptions, rememberPersonalStudents, type PersonalStudentOption } from '@/lib/personalStudentsCache';
import { firestoreService } from '@/lib/services/firestoreService';

export function usePersonalStudentOptions(uid: string, enabled: boolean): PersonalStudentOption[] {
  return usePersonalStudentRoster(enabled ? uid : '').students;
}

export function usePersonalStudentRoster(uid: string, requireDirectLink = false) {
  const [result, setResult] = useState<{
    uid: string;
    students: PersonalStudentOption[];
    error: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    firestoreService.getAlunosDoPersonal(uid, { throwOnError: true }).then((rows) => {
      if (!active) return;
      rememberPersonalStudents(uid, rows);
      setResult({ uid, students: rows.map(({ id, nome, email, vinculoDireto }) => ({ id, nome, email, vinculoDireto })), error: '' });
    }).catch((error) => {
      if (!active) return;
      if (error?.code === 'permission-denied') clearPersonalStudentsCache();
      setResult({
        uid,
        students: getCachedPersonalStudentOptions(uid) || [],
        error: 'Não foi possível atualizar a lista de alunos.',
      });
    });
    return () => { active = false; };
  }, [uid, attempt]);

  const current = result?.uid === uid ? result : null;
  const roster = current?.students ?? (uid ? getCachedPersonalStudentOptions(uid) ?? [] : []);
  const students = requireDirectLink ? roster.filter((student) => student.vinculoDireto === true) : roster;
  return {
    students,
    hasUnconfirmedLinks: requireDirectLink && roster.some((student) => student.vinculoDireto === false),
    loading: Boolean(uid && !current),
    error: current?.error ?? '',
    retry: () => {
      setResult(null);
      setAttempt((value) => value + 1);
    },
  };
}
