'use client';

import { useCallback, useEffect, useState } from 'react';
import { clearPersonalStudentsCache, getCachedPersonalStudentOptions, getCachedPersonalStudents, mergeConfirmedRoster, rememberPersonalStudents, toPersonalStudentOptions, type PersonalStudentOption } from '@/lib/personalStudentsCache';
import { useBrowserConnection } from '@/lib/firestoreHooks';
import { firestoreService } from '@/lib/services/firestoreService';

const ROSTER_PENDING_MS = 8000;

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
  const [slowRequest, setSlowRequest] = useState<{ uid: string; attempt: number } | null>(null);
  const online = useBrowserConnection();

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const pending = window.setTimeout(() => {
      if (active) setSlowRequest({ uid, attempt });
    }, ROSTER_PENDING_MS);
    setResult((current) => current?.uid === uid
      ? { ...current, complete: current.complete && !current.error, error: '' }
      : null);

    const reportError = (error: unknown) => {
      if (!active) return;
      const code = (error as { code?: string })?.code;
      const denied = code === 'permission-denied' || code === 'unauthenticated';
      if (denied) clearPersonalStudentsCache();
      setResult((current) => ({
        uid,
        students: denied ? [] : current?.uid === uid ? current.students : getCachedPersonalStudentOptions(uid) ?? [],
        error: 'Não foi possível atualizar a lista de alunos.',
        complete: true,
      }));
    };

    void firestoreService.listenToAlunosDoPersonal(uid, (rows) => {
      if (!active) return;
      rememberPersonalStudents(uid, rows);
      setResult({ uid, students: toPersonalStudentOptions(rows), error: '', complete: true });
    }, reportError, (rows) => {
      if (!active) return;
      const incoming = toPersonalStudentOptions(rows);
      const cached = getCachedPersonalStudents(uid);
      if (cached || rows.length) rememberPersonalStudents(uid, mergeConfirmedRoster(cached ?? [], rows));
      setResult((current) => {
        const previous = current?.uid === uid ? current.students : getCachedPersonalStudentOptions(uid) ?? [];
        const students = mergeConfirmedRoster(previous, incoming);
        return {
          uid,
          students,
          error: current?.uid === uid ? current.error : '',
          complete: current?.uid === uid && current.complete,
        };
      });
    }).then((stop) => {
      if (active) unsubscribe = stop;
      else stop();
    }, reportError);

    window.addEventListener('online', retry);
    return () => {
      active = false;
      window.clearTimeout(pending);
      unsubscribe?.();
      window.removeEventListener('online', retry);
    };
  }, [uid, attempt, retry]);

  const current = result?.uid === uid ? result : null;
  const cached = !current && uid ? getCachedPersonalStudentOptions(uid) : null;
  const roster = current?.students ?? cached ?? [];
  const students = requireDirectLink ? roster.filter((student) => student.vinculoDireto === true) : roster;
  const waitingTooLong = slowRequest?.uid === uid && slowRequest.attempt === attempt;
  const error = current?.error || (!uid ? '' : !online
    ? 'Sem conexão. Reconecte-se para atualizar a lista de alunos.'
    : !current?.complete && waitingTooLong
      ? 'A lista de alunos está demorando para atualizar.'
      : '');
  return {
    students,
    hasUnconfirmedLinks: requireDirectLink && roster.some((student) => student.vinculoDireto === false),
    loading: Boolean(uid && !error && !(current ? current.complete : cached !== null)),
    error,
    retry,
  };
}
