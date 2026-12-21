'use client';

import { useEffect, useState } from 'react';
import { clearPersonalStudentsCache, getCachedPersonalStudentOptions, rememberPersonalStudents, type PersonalStudentOption } from '@/lib/personalStudentsCache';
import type { Aluno } from '@/lib/services/firestoreService';
import { firestoreService } from '@/lib/services/firestoreService';

const toOptions = (rows: Aluno[]): PersonalStudentOption[] =>
  rows.map(({ id, uid, nome, email, vinculoDireto }) => ({ id, uid, nome, email, vinculoDireto }));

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
    let active = true;
    firestoreService.getAlunosDoPersonal(uid, {
      throwOnError: true,
      onLinkedStudents: (rows) => {
        if (!active) return;
        const merged = new Map((getCachedPersonalStudentOptions(uid) ?? []).map((student) => [student.id, student]));
        for (const student of toOptions(rows)) merged.set(student.id, student);
        setResult({ uid, students: [...merged.values()], error: '', complete: false });
      },
    }).then((rows) => {
      if (!active) return;
      rememberPersonalStudents(uid, rows);
      setResult({ uid, students: toOptions(rows), error: '', complete: true });
    }).catch((error) => {
      if (!active) return;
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
    retry: () => {
      setResult(null);
      setAttempt((value) => value + 1);
    },
  };
}
