'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { firestoreService, mapEvaluationToAvaliacao, mapUserWorkoutToTreino, type Treino, type Aluno, type Avaliacao, type DashboardStats } from '@/lib/services/firestoreService';
import { listenToEvaluationHistory } from '@/lib/services/evaluations';
import { useAssignedWorkoutList } from '@/lib/hooks/useAssignedWorkoutList';
import { getCachedPersonalStudents, rememberPersonalStudents } from '@/lib/personalStudentsCache';
import { getCachedDashboard, rememberDashboard, type DashboardSnapshot } from '@/lib/dashboardCache';
import { getCachedUserWorkouts } from '@/lib/userWorkoutsCache';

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
  const realtimeRef = useRef(false);
  const requestIdRef = useRef(0);

  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const isAcademy = role === 'academy';

  useEffect(() => {
    requestIdRef.current += 1;
    return () => { requestIdRef.current += 1; };
  }, [user?.uid, role]);

  useEffect(() => {
    if (!user?.uid || !role) return;
    const cached = getCachedDashboard(user.uid, role);
    const cachedStudentWorkouts = role === 'aluno' ? getStudentWorkouts(user.uid, cached) : null;
    const cachedTreinos = role === 'aluno' ? cachedStudentWorkouts || [] : cached?.treinos || [];
    realtimeRef.current = false;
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

  const fetchData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const isCurrentRequest = () => requestId === requestIdRef.current;
    if (!user?.uid || !role || isAdmin || isAcademy) {
      setLoading(false);
      return;
    }

    try {
      setLoading(!getCachedDashboard(user.uid, role || '') && !(isPersonal && getCachedPersonalStudents(user.uid)));
      setError(null);

      if (isPersonal) {
        const fetchedAlunos = await firestoreService.getAlunosDoPersonal(user.uid, { throwOnError: true });
        if (!isCurrentRequest()) return;
        if (!realtimeRef.current) {
          rememberPersonalStudents(user.uid, fetchedAlunos);
          setAlunos(fetchedAlunos);
          const personalStats = await firestoreService.getDashboardStatsForPersonal(user.uid, fetchedAlunos);
          if (!isCurrentRequest()) return;
          setStats(personalStats);
          rememberDashboard(user.uid, role || '', { treinos: [], alunos: fetchedAlunos, avaliacoes: [], stats: personalStats });
        }
      }
    } catch (err) {
      if (!isCurrentRequest()) return;
      console.error('Error fetching dashboard data:', err);
      if ((err as { code?: string })?.code === 'permission-denied') {
        setAlunos([]);
        setTreinos([]);
        setAvaliacoes([]);
        setStats(EMPTY_STATS);
      }
      setError('Erro ao carregar dados. Tente novamente.');
    } finally {
      if (!isCurrentRequest()) return;
      setLoading(false);
      if (user?.uid) {
        setHasLoadedOnce(true);
      }
    }
  }, [user?.uid, role, isPersonal, isAdmin, isAcademy]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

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

  const refresh = useCallback(() => {
    if (studentUid) {
      studentList.retry();
      retryEvaluations();
    }
    return fetchData();
  }, [studentUid, studentList.retry, retryEvaluations, fetchData]);

  useEffect(() => {
    if (!user?.uid || isAdmin || isAcademy || !isPersonal) {
      realtimeRef.current = false;
      return;
    }

    let active = true;
    let unsubscribe: (() => void) | null = null;

    const startListener = async () => {
      try {
        const stop = await firestoreService.listenToAlunosDoPersonal(
          user.uid,
          async (items) => {
            if (!active) return;
            realtimeRef.current = true;
            setError('');
            rememberPersonalStudents(user.uid, items);
            setAlunos(items);
            const personalStats = await firestoreService.getDashboardStatsForPersonal(user.uid, items);
            if (!active) return;
            setStats(personalStats);
            rememberDashboard(user.uid, role || '', { treinos: [], alunos: items, avaliacoes: [], stats: personalStats });
            setHasLoadedOnce(true);
          },
          (err) => {
            console.warn('Aviso na atualização em tempo real de alunos:', err);
            if ((err as { code?: string })?.code === 'permission-denied') {
              setAlunos([]);
              setStats(EMPTY_STATS);
              setError('Sem permissão para carregar alunos.');
            }
            // Não poluir o painel com tarja vermelha se já temos dados na tela
          }
        );
        if (!active) {
          stop();
          return;
        }
        unsubscribe = stop;
      } catch (err) {
        console.warn('Aviso ao iniciar sincronização em tempo real:', err);
      }
    };

    startListener();

    return () => {
      active = false;
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [user?.uid, role, isAdmin, isAcademy, isPersonal]);

  const isCurrentUser = snapshotUid === user?.uid && snapshotRole === role;
  return {
    treinos: isCurrentUser ? treinos : [],
    alunos: isCurrentUser ? alunos : [],
    avaliacoes: isCurrentUser ? avaliacoes : [],
    stats: isCurrentUser ? stats : EMPTY_STATS,
    loading: !isCurrentUser || (role === 'aluno' ? studentSections.workouts === 'loading' : loading),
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
