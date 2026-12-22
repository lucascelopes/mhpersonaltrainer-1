'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { firestoreService, type Treino, type Aluno, type Avaliacao, type DashboardStats } from '@/lib/services/firestoreService';
import { fetchUserWorkouts } from '@/lib/services/workouts';
import type { UserWorkout } from '@/lib/types/workout';
import { getCachedPersonalStudents, rememberPersonalStudents } from '@/lib/personalStudentsCache';
import { getCachedDashboard, rememberDashboard } from '@/lib/dashboardCache';
import { subscribeUserWorkouts } from '@/lib/userWorkoutsCache';

const EMPTY_STATS: DashboardStats = {
  totalTreinos: 0,
  treinosConcluidos: 0,
  sequenciaAtual: 0,
  taxaConclusao: 0,
};

interface DashboardData {
  treinos: Treino[];
  alunos: Aluno[];
  avaliacoes: Avaliacao[];
  stats: DashboardStats;
  loading: boolean;
  hasLoadedOnce: boolean;
  error: string | null;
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
  const [treinos, setTreinos] = useState<Treino[]>(() => initialSnapshot?.treinos || []);
  const [alunos, setAlunos] = useState<Aluno[]>(() =>
    initialSnapshot?.alunos || initialPersonalRoster || []
  );
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>(() => initialSnapshot?.avaliacoes || []);
  const [stats, setStats] = useState<DashboardStats>(() => initialSnapshot?.stats || EMPTY_STATS);
  const [loading, setLoading] = useState(() => !hasInitialData);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => hasInitialData);
  const [error, setError] = useState<string | null>(null);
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
    realtimeRef.current = false;
    setSnapshotUid(user.uid);
    setSnapshotRole(role);
    if (!cached) {
      const cachedRoster = (role === 'personal' || role === 'professor')
        ? getCachedPersonalStudents(user.uid)
        : null;
      setTreinos([]);
      setAlunos(cachedRoster || []);
      setAvaliacoes([]);
      setStats(EMPTY_STATS);
      setHasLoadedOnce(Boolean(cachedRoster));
      setLoading(!cachedRoster);
      return;
    }
    setTreinos(cached.treinos);
    setAlunos(cached.alunos);
    setAvaliacoes(cached.avaliacoes);
    setStats(cached.stats);
    setHasLoadedOnce(true);
    setLoading(false);
  }, [user?.uid, role]);

  const mapUserWorkoutToTreino = (workout: UserWorkout): Treino => {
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
  };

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
      } else {
        const previous = getCachedDashboard(user.uid, role || '');
        const [workoutsResult, fetchedAvaliacoes] = await Promise.all([
          fetchUserWorkouts(user.uid, false),
          firestoreService.getAvaliacoesDoAluno(user.uid, previous?.avaliacoes),
        ]);
        if (!isCurrentRequest()) return;

        let fetchedTreinos = workoutsResult.data?.map(mapUserWorkoutToTreino) || [];
        if (!fetchedTreinos.length) {
          fetchedTreinos = await firestoreService.getTreinosDoAluno(user.uid, previous?.treinos);
        }
        if (!isCurrentRequest()) return;

        setTreinos(fetchedTreinos);
        setAvaliacoes(fetchedAvaliacoes);

        const alunoStats = await firestoreService.getDashboardStatsForAluno(user.uid, fetchedTreinos);
        if (!isCurrentRequest()) return;
        setStats(alunoStats);
        rememberDashboard(user.uid, role || '', { treinos: fetchedTreinos, alunos: [], avaliacoes: fetchedAvaliacoes, stats: alunoStats });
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
  }, [user?.uid, role, isPersonal, isAdmin]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!user?.uid || role !== 'aluno') return;
    let active = true;
    const uid = user.uid;
    const unsubscribe = subscribeUserWorkouts(uid, uid, false, async (items) => {
      const updatedTreinos = items.map(mapUserWorkoutToTreino);
      const updatedStats = await firestoreService.getDashboardStatsForAluno(uid, updatedTreinos);
      if (!active) return;
      setTreinos(updatedTreinos);
      setStats(updatedStats);
      const previous = getCachedDashboard(uid, role);
      rememberDashboard(uid, role, {
        treinos: updatedTreinos,
        alunos: [],
        avaliacoes: previous?.avaliacoes || [],
        stats: updatedStats,
      });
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
    loading: isCurrentUser ? loading : true,
    hasLoadedOnce: isCurrentUser && hasLoadedOnce,
    error,
    refresh: fetchData,
  };
}
