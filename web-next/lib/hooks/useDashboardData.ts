'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { firestoreService, type Treino, type Aluno, type Avaliacao, type DashboardStats } from '@/lib/services/firestoreService';
import { refreshUserWorkoutsNow } from '@/lib/services/workouts';
import type { UserWorkout } from '@/lib/types/workout';
import { getCachedPersonalStudents, rememberPersonalStudents } from '@/lib/personalStudentsCache';
import { getCachedDashboard, rememberDashboard, type DashboardSnapshot } from '@/lib/dashboardCache';
import { getCachedUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';

const EMPTY_STATS: DashboardStats = {
  totalTreinos: 0,
  treinosConcluidos: 0,
  sequenciaAtual: 0,
  taxaConclusao: 0,
};

type SectionStatus = 'loading' | 'ready' | 'error';
type StudentSections = { workouts: SectionStatus; evaluations: SectionStatus };

function getStudentSections(snapshot: DashboardSnapshot | null, treinos = snapshot?.treinos): StudentSections {
  return {
    workouts: snapshot?.studentSections?.workouts || treinos?.length ? 'ready' : 'loading',
    evaluations: snapshot?.studentSections?.evaluations || snapshot?.avaliacoes.length ? 'ready' : 'loading',
  };
}

function mapUserWorkoutToTreino(workout: UserWorkout): Treino {
  return {
    id: workout.id,
    nome: workout.nomeDoTreino || 'Treino',
    tipo: 'Treino',
    duracao: workout.duracao?.trim() || undefined,
    exercicios: Array.isArray(workout.treino) ? workout.treino.length : 0,
    concluido: Boolean(workout.lastCompletedAt),
    dataCriacao: workout.createdAt,
    diasDaSemana: workout.diasDaSemana || [],
    lastCompletedAt: workout.lastCompletedAt,
  };
}

function getStudentWorkouts(uid: string, snapshot: DashboardSnapshot | null): Treino[] {
  const cached = getCachedUserWorkouts(uid, uid, false);
  return cached?.items.length ? cached.items.map(mapUserWorkoutToTreino) : snapshot?.treinos || [];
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
  refresh: () => Promise<void>;
}

export function useDashboardData(): DashboardData {
  const { user, role } = useAuth();
  const initialSnapshot = user?.uid && role ? getCachedDashboard(user.uid, role) : null;
  const initialPersonalRoster = user?.uid && (role === 'personal' || role === 'professor')
    ? getCachedPersonalStudents(user.uid)
    : null;
  const hasInitialData = Boolean(initialSnapshot || initialPersonalRoster);
  const [snapshotUid, setSnapshotUid] = useState(user?.uid || '');
  const [snapshotRole, setSnapshotRole] = useState(role || '');
  const [treinos, setTreinos] = useState<Treino[]>(() =>
    role === 'aluno' && user?.uid ? getStudentWorkouts(user.uid, initialSnapshot) : initialSnapshot?.treinos || []
  );
  const [alunos, setAlunos] = useState<Aluno[]>(() =>
    initialSnapshot?.alunos || initialPersonalRoster || []
  );
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>(() => initialSnapshot?.avaliacoes || []);
  const [stats, setStats] = useState<DashboardStats>(() => initialSnapshot?.stats || EMPTY_STATS);
  const [loading, setLoading] = useState(() => !hasInitialData);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => hasInitialData);
  const [error, setError] = useState<string | null>(null);
  const [studentSections, setStudentSections] = useState(() => getStudentSections(initialSnapshot, treinos));
  const realtimeRef = useRef(false);
  const requestIdRef = useRef(0);
  const workoutRequestRef = useRef<number | null>(null);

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
    const cachedTreinos = role === 'aluno' ? getStudentWorkouts(user.uid, cached) : cached?.treinos || [];
    realtimeRef.current = false;
    setSnapshotUid(user.uid);
    setSnapshotRole(role);
    setError(null);
    setStudentSections(getStudentSections(cached, cachedTreinos));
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
    if (!user?.uid || isAdmin || isAcademy) {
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
      } else if (role === 'aluno') {
        const uid = user.uid;
        const cached = getCachedDashboard(uid, role);
        setStudentSections(getStudentSections(cached, getStudentWorkouts(uid, cached)));
        workoutRequestRef.current = requestId;

        const loadWorkouts = async () => {
          try {
            const result = await refreshUserWorkoutsNow(uid);
            if (result.error || !result.data) throw new Error(result.error || 'Treinos indisponíveis.');
            const items = result.data.length ? result.data.map(mapUserWorkoutToTreino) : await firestoreService.getTreinosDoAluno(uid);
            const nextStats = await firestoreService.getDashboardStatsForAluno(uid, items);
            if (!isCurrentRequest()) return;
            setTreinos(items);
            setStats(nextStats);
            updateStudentCache(uid, { treinos: items, stats: nextStats });
            setStudentSections((current) => ({ ...current, workouts: 'ready' }));
          } catch {
            if (isCurrentRequest()) setStudentSections((current) => ({ ...current, workouts: 'error' }));
          } finally {
            if (workoutRequestRef.current === requestId) workoutRequestRef.current = null;
          }
        };
        const loadEvaluations = async () => {
          try {
            const items = await firestoreService.getAvaliacoesDoAluno(uid);
            if (!isCurrentRequest()) return;
            setAvaliacoes(items);
            updateStudentCache(uid, { avaliacoes: items });
            setStudentSections((current) => ({ ...current, evaluations: 'ready' }));
          } catch {
            if (isCurrentRequest()) setStudentSections((current) => ({ ...current, evaluations: 'error' }));
          }
        };
        await Promise.all([loadWorkouts(), loadEvaluations()]);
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
    if (role !== 'aluno') return;
    const onReconnect = () => { void fetchData(); };
    window.addEventListener('online', onReconnect);
    return () => window.removeEventListener('online', onReconnect);
  }, [fetchData, role]);

  useEffect(() => {
    if (!user?.uid || role !== 'aluno') return;
    let active = true;
    let latestUpdate = 0;
    const uid = user.uid;
    const unsubscribe = subscribeUserWorkouts(uid, uid, false, async (items, accessDenied) => {
      const update = ++latestUpdate;
      if (!active) return;
      if (accessDenied) {
        setTreinos([]);
        setStats(EMPTY_STATS);
        updateStudentCache(uid, { treinos: [], stats: EMPTY_STATS });
        setStudentSections((current) => ({ ...current, workouts: 'error' }));
        return;
      }
      if (workoutRequestRef.current !== null) return;
      const generation = requestIdRef.current;
      const isCurrent = () => active && generation === requestIdRef.current && update === latestUpdate;
      try {
        const updatedTreinos = items.length ? items.map(mapUserWorkoutToTreino) : await firestoreService.getTreinosDoAluno(uid);
        const updatedStats = await firestoreService.getDashboardStatsForAluno(uid, updatedTreinos);
        if (!isCurrent()) return;
        setTreinos(updatedTreinos);
        setStats(updatedStats);
        updateStudentCache(uid, { treinos: updatedTreinos, stats: updatedStats });
        setStudentSections((current) => ({ ...current, workouts: 'ready' }));
      } catch {
        if (isCurrent()) setStudentSections((current) => ({ ...current, workouts: 'error' }));
      }
    });
    return () => { active = false; unsubscribe(); };
  }, [user?.uid, role]);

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
    refresh: fetchData,
  };
}
