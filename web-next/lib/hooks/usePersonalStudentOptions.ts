'use client';

import { useEffect, useState } from 'react';
import { firestoreService } from '@/lib/services/firestoreService';
import { getCachedPersonalStudentOptions, rememberPersonalStudents, type PersonalStudentOption } from '@/lib/personalStudentsCache';

const EMPTY_STUDENTS: PersonalStudentOption[] = [];

export function usePersonalStudentOptions(uid: string, enabled: boolean): PersonalStudentOption[] {
  const [state, setState] = useState<{ uid: string; students: PersonalStudentOption[] }>(() => ({
    uid,
    students: enabled && uid ? getCachedPersonalStudentOptions(uid) || [] : [],
  }));

  useEffect(() => {
    if (!enabled || !uid) {
      setState({ uid, students: [] });
      return;
    }

    let active = true;
    setState({ uid, students: getCachedPersonalStudentOptions(uid) || [] });
    void firestoreService.getAlunosDoPersonal(uid).then((rows) => {
      if (!active) return;
      rememberPersonalStudents(uid, rows);
      setState({ uid, students: rows });
    }).catch(() => {
      // Keep the last known options while the connection is unavailable.
    });
    return () => { active = false; };
  }, [uid, enabled]);

  return enabled && state.uid === uid ? state.students : EMPTY_STUDENTS;
}
