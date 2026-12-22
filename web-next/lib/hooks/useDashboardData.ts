'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth';
import { firestoreService, mapEvaluationToAvaliacao, mapUserWorkoutToTreino, type Treino, type Aluno, type Avaliacao, type DashboardStats } from '@/lib/services/firestoreService';
import { listenToEvaluationHistory } from '@/lib/services/evaluations';
import { useAssignedWorkoutList } from '@/lib/hooks/useAssignedWorkoutList';
import { clearPersonalStudentsCache, getCachedPersonalStudents, mergeConfirmedRoster, rememberPersonalStudents } from '@/lib/personalStudentsCache';
import { clearDashboardCache, getCachedDashboard, rememberDashboard, type DashboardSnapshot } from '@/lib/dashboardCache';
import { getCachedUserWorkouts } from '@/lib/userWorkoutsCache';

const ROSTER_SYNC_TIMEOUT_MS = 8000;

const EMPTY_STATS: DashboardStats = {
  totalTreinos: 0,
  treinosConcluidos: 0,
  sequenciaAtual: 0,
  taxaConclusao: 0,
};

type SectionStatus = 'loading' | 'ready' | 'error';
type StudentSections = { workouts: SectionStatus; evaluations: SectionStatus };

function getStudentSections(snapshot: DashboardSnapshot | null, workouts: Treino[] | null = null): StudentSections {
  return {
    workouts: workouts ? 'ready' : 'loading',
    evaluations: snapshot?.studentSections?.evaluations || snapshot?.avaliacoes.length ? 'ready' : 'loading',
  };
}

function getStudentWorkouts(uid: string, snapshot: DashboardSnapshot | null): Treino[] | null {
  const cached = getCachedUserWorkouts(uid, uid, false);
  if (cached) return cached.items.map(mapUserWorkoutToTreino);
  return snapshot && (snapshot.studentSections?.workouts || snapshot.treinos.length) ? snapshot.treinos : null;
}

function updateStudentCache(
  uid: string,
  update: { treinos: Treino[]; stats: DashboardStats } | { avaliacoes: Avaliacao[] },
) {
  const previous = getCachedDashboard(uid, 'aluno');
  rememberDashboard(uid, 'aluno', {
    treinos: previous?.treinos || [],
    avaliacoes: previous?.avaliacoes || [],
    alunos: [],
    stats: previous?.stats || EMPTY_STATS,
    ...update,
    studentSections: {
      ...previous?.studentSections,
      ...('treinos' in update ? { workouts: true } : { evaluations: true }),
    },
  });
}

interface DashboardData {
  treinos: Treino[];
  alunos: Aluno[];
  avaliacoes: Avaliacao[];
  stats: DashboardStats;
  loading: boolean;
  hasLoadedOnce: boolean;
  error: string | null;
  studentSections: StudentSections;
  studentWorkoutsOffline: boolean;
  refresh: () => Promise<void>;
}

export function useDashboardData(enabled = true): DashboardData {
  const { user, role: accountRole } = useAuth();
  const role = enabled ? accountRole : null;
  const studentUid = role === 'aluno' ? user?.uid || '' : '';
  const studentList = useAssignedWorkoutList(studentUid, studentUid);
  const initialSnapshot = user?.uid && role ? getCachedDashboard(user.uid, role) : null;
  const initialPersonalRoster = user?.uid && (role === 'personal' || role === 'professor')
    ? getCachedPersonalStudents(user.uid)
    : null;
  const hasInitialData = Boolean(initialSnapshot || initialPersonalRoster);
  const [initialStudentWorkouts] = useState(() =>
    role === 'aluno' && user?.uid ? getStudentWorkouts(user.uid, initialSnapshot) : null
  );
  const [snapshotUid, setSnapshotUid] = useState(user?.uid || '');
  const [snapshotRole, setSnapshotRole] = useState(role || '');
  const [treinos, setTreinos] = useState<Treino[]>(() =>
    role === 'aluno' ? initialStudentWorkouts || [] : initialSnapshot?.treinos || []
  );
  const [alunos, setAlunos] = useState<Aluno[]>(() =>
    initialSnapshot?.alunos || initialPersonalRoster || []
  );
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>(() => initialSnapshot?.avaliacoes || []);
  const [stats, setStats] = useState<DashboardStats>(() => initialSnapshot?.stats || EMPTY_STATS);
  const [loading, setLoading] = useState(() => !hasInitialData);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => hasInitialData);
  const [error, setError] = useState<string | null>(null);
  const [studentSections, setStudentSections] = useState(() => getStudentSections(initialSnapshot, initialStudentWorkouts));
  const [evaluationAttempt, setEvaluationAttempt] = useState(0);
  const [rosterAttempt, setRosterAttempt] = useState(0);

  const isPersonal = role === 'personal' || role === 'professor';

  useEffect(() => {
    if (!user?.uid || !role) return;
    const cached = getCachedDashboard(user.uid, role);
    const cachedStudentWorkouts = role === 'aluno' ? getStudentWorkouts(user.uid, cached) : null;
    const cachedTreinos = role === 'aluno' ? cachedStudentWorkouts || [] : cached?.treinos || [];
    setSnapshotUid(user.uid);
    setSnapshotRole(role);
    setError(null);
    setStudentSections(getStudentSections(cached, cachedStudentWorkouts));
    if (!cached) {
      const cachedRoster = (role === 'personal' || role === 'professor')
        ? getCachedPersonalStudents(user.uid)
        : null;
      setTreinos(cachedTreinos);
      setAlunos(cachedRoster || []);
      setAvaliacoes([]);
      setStats(EMPTY_STATS);
      setHasLoadedOnce(Boolean(cachedRoster));
      setLoading(!cachedRoster);
      return;
    }
    setTreinos(cachedTreinos);
    setAlunos(cached.alunos);
    setAvaliacoes(cached.avaliacoes);
    setStats(cached.stats);
    setHasLoadedOnce(true);
    setLoading(false);
  }, [user?.uid, role]);

  const retryEvaluations = useCallback(() => setEvaluationAttempt((attempt) => attempt + 1), []);

  useEffect(() => {
    if (!studentUid) return;
    const unsubscribe = listenToEvaluationHistory(studentUid, (records) => {
      const items = records.slice(0, 5).map(mapEvaluationToAvaliacao);
      setAvaliacoes(items);
      updateStudentCache(studentUid, { avaliacoes: items });
      setStudentSections((current) => ({ ...current, evaluations: 'ready' }));
    }, (error) => {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied' || code === 'unauthenticated') {
        setAvaliacoes([]);
        updateStudentCache(studentUid, { avaliacoes: [] });
      }
      setStudentSections((current) => ({ ...current, evaluations: 'error' }));
    });
    window.addEventListener('online', retryEvaluations);
    return () => {
      unsubscribe();
      window.removeEventListener('online', retryEvaluations);
    };
  }, [studentUid, evaluationAttempt, retryEvaluations]);

  useEffect(() => {
    if (!studentUid || studentList.loading) return;
    let active = true;
    if (studentList.error) {
      if (studentList.error === 'access') {
        setTreinos([]);
        setStats(EMPTY_STATS);
        updateStudentCache(studentUid, { treinos: [], stats: EMPTY_STATS });
      }
      setStudentSections((current) => ({ ...current, workouts: 'error' }));
      return;
    }
    const updatedTreinos = studentList.workouts.map(mapUserWorkoutToTreino);
    void firestoreService.getDashboardStatsForAluno(studentUid, updatedTreinos).then((updatedStats) => {
      if (!active) return;
      setTreinos(updatedTreinos);
      setStats(updatedStats);
      updateStudentCache(studentUid, { treinos: updatedTreinos, stats: updatedStats });
      setStudentSections((current) => ({ ...current, workouts: 'ready' }));
    }).catch(() => {
      if (active) setStudentSections((current) => ({ ...current, workouts: 'error' }));
    });
    return () => { active = false; };
  }, [studentUid, studentList.loading, studentList.workouts, studentList.error]);

  const retryRoster = useCallback(() => setRosterAttempt((attempt) => attempt + 1), []);
  const refresh = useCallback(async () => {
    if (studentUid) {
      studentList.retry();
      retryEvaluations();
    }
    if (isPersonal) retryRoster();
  }, [studentUid, studentList.retry, retryEvaluations, isPersonal, retryRoster]);

  useEffect(() => {
    if (!user?.uid || !isPersonal) return;
    const uid = user.uid;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const cached = getCachedDashboard(uid, role);
    let roster = getCachedPersonalStudents(uid) ?? cached?.alunos ?? [];
    setLoading(!cached && !getCachedPersonalStudents(uid));
    setError(null);
    const timeout = window.setTimeout(() => {
      if (!active) return;
      setError('A lista de alunos está demorando para atualizar.');
      setLoading(false);
    }, ROSTER_SYNC_TIMEOUT_MS);

    const publish = (students: Aluno[]) => {
      roster = students;
      const summary = firestoreService.getDashboardStatsForPersonal(students);
      setAlunos(students);
      setStats(summary);
      setHasLoadedOnce(true);
      return summary;
    };
    const reportError = (failure: unknown) => {
      if (!active) return;
      window.clearTimeout(timeout);
      const code = (failure as { code?: string })?.code;
      if (code === 'permission-denied' || code === 'unauthenticated') {
        clearPersonalStudentsCache();
        clearDashboardCache();
        publish([]);
      }
      setError('Não foi possível atualizar a lista de alunos.');
      setLoading(false);
    };

    void firestoreService.listenToAlunosDoPersonal(uid, (students) => {
      if (!active) return;
      window.clearTimeout(timeout);
      const summary = publish(students);
      rememberPersonalStudents(uid, students);
      rememberDashboard(uid, role, {
        treinos: [], alunos: students, avaliacoes: [], stats: summary,
      });
      setError(null);
      setLoading(false);
    }, reportError, (linked) => {
      if (!active) return;
      const next = mergeConfirmedRoster(roster, linked);
      publish(next);
      if (next.length || getCachedPersonalStudents(uid)) rememberPersonalStudents(uid, next);
    }).then((stop) => {
      if (active) unsubscribe = stop;
      else stop();
    }, reportError);

    window.addEventListener('online', retryRoster);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribe?.();
      window.removeEventListener('online', retryRoster);
    };
  }, [user?.uid, role, isPersonal, rosterAttempt, retryRoster]);

  const isCurrentUser = snapshotUid === user?.uid && snapshotRole === role;
  return {
    treinos: isCurrentUser ? treinos : [],
    alunos: isCurrentUser ? alunos : [],
    avaliacoes: isCurrentUser ? avaliacoes : [],
    stats: isCurrentUser ? stats : EMPTY_STATS,
    loading: !isCurrentUser || (role === 'aluno' ? studentSections.workouts === 'loading' : isPersonal && loading),
    hasLoadedOnce: isCurrentUser && (role === 'aluno'
      ? studentSections.workouts === 'ready' || treinos.length > 0
      : hasLoadedOnce),
    error: isCurrentUser
      ? role === 'aluno' && studentSections.workouts === 'error' ? 'Não foi possível atualizar seus treinos.' : error
      : null,
    studentSections: isCurrentUser ? studentSections : getStudentSections(null),
    studentWorkoutsOffline: isCurrentUser && studentList.offline,
    refresh,
  };
}
