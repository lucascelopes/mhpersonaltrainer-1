import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuthStore } from '../store/authStore';
import { firestoreService, Treino, Aluno, Avaliacao, DashboardStats } from '../services/firestoreService';
import { fetchUserWorkouts, listenToActiveUserWorkouts } from '../services/workouts';
import { UserWorkout } from '../types/workout';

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

function mapUserWorkoutToTreino(workout: UserWorkout): Treino {
  const intervalos = workout.intervalo || [];
  const duration = typeof workout.duracao === 'string' ? workout.duracao.trim() : '';
  return {
    id: workout.id,
    nome: workout.nomeDoTreino || 'Treino',
    tipo: 'Musculacao',
    duracao: duration || (intervalos.length ? `${intervalos.length * 2} min` : undefined),
    exercicios: Array.isArray(workout.treino) ? workout.treino.length : 0,
    concluido: Boolean(workout.lastCompletedAt),
    dataCriacao: workout.createdAt,
    diasDaSemana: workout.diasDaSemana || [],
    lastCompletedAt: workout.lastCompletedAt,
    lastSessionAt: workout.lastSessionAt,
    lastSessionStatus: workout.lastSessionStatus,
    lastSessionRemainingExercises: workout.lastSessionRemainingExercises,
  };
}

export function useDashboardData(): DashboardData {
  const { user, role } = useAuthStore();
  const [studentWorkouts, setStudentWorkouts] = useState<{ uid: string; items: Treino[] } | null>(null);
  const treinos = studentWorkouts && studentWorkouts.uid === user?.uid ? studentWorkouts.items : [];
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    totalTreinos: 0,
    treinosConcluidos: 0,
    sequenciaAtual: 0,
    taxaConclusao: 0,
  });
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const realtimeRef = useRef(false);
  const workoutRevision = useRef(0);

  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';

  const studentUid = !isPersonal && !isAdmin ? user?.uid : undefined;

  const publishStudentWorkouts = useCallback((uid: string, workouts: UserWorkout[]) => {
    if (useAuthStore.getState().user?.uid !== uid) return;
    const items = workouts.map(mapUserWorkoutToTreino);
    const revision = ++workoutRevision.current;
    setStudentWorkouts({ uid, items });
    void firestoreService.getDashboardStatsForAluno(uid, items).then((result) => {
      if (workoutRevision.current === revision && useAuthStore.getState().user?.uid === uid) setStats(result);
    });
  }, []);

  const fetchData = useCallback(async () => {
    if (!user?.uid || isAdmin) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      if (isPersonal) {
        const fetchedAlunos = await firestoreService.getAlunosDoPersonal(user.uid);
        if (!realtimeRef.current) {
          setAlunos(fetchedAlunos);

          const personalStats = await firestoreService.getDashboardStatsForPersonal(user.uid, fetchedAlunos);
          setStats(personalStats);
        }
      } else {
        const uid = user.uid;
        const revision = workoutRevision.current;
        const [workoutsResult, fetchedAvaliacoes] = await Promise.all([
          fetchUserWorkouts(uid, false),
          firestoreService.getAvaliacoesDoAluno(uid),
        ]);
        if (useAuthStore.getState().user?.uid !== uid) return;
        setAvaliacoes(fetchedAvaliacoes);
        if (workoutRevision.current === revision) {
          if (workoutsResult.data) publishStudentWorkouts(uid, workoutsResult.data);
          else setError('Não foi possível atualizar os treinos.');
        }
      }

    } catch (err) {
      console.error('Error fetching dashboard data:', err);
      setError('Erro ao carregar dados. Tente novamente.');
    } finally {
      setLoading(false);
      if (user?.uid) {
        setHasLoadedOnce(true);
      }
    }
  }, [user?.uid, isPersonal, isAdmin, publishStudentWorkouts]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!studentUid) return;
    return listenToActiveUserWorkouts(
      studentUid,
      (workouts) => {
        setError(null);
        publishStudentWorkouts(studentUid, workouts);
      },
      (failure) => {
        if (useAuthStore.getState().user?.uid !== studentUid) return;
        if ('code' in failure && (failure.code === 'permission-denied' || failure.code === 'unauthenticated')) {
          workoutRevision.current += 1;
          setStudentWorkouts(null);
        }
        setError('Não foi possível atualizar os treinos.');
      },
    );
  }, [studentUid, publishStudentWorkouts]);

  useEffect(() => {
    if (!user?.uid || isAdmin || !isPersonal) {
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
            setAlunos(items);
            const personalStats = await firestoreService.getDashboardStatsForPersonal(user.uid, items);
            if (!active) return;
            setStats(personalStats);
          },
          () => {
            if (active) {
              setError('Erro ao atualizar alunos em tempo real.');
            }
          }
        );
        if (!active) {
          stop();
          return;
        }
        unsubscribe = stop;
      } catch (err) {
        if (active) {
          setError('Erro ao iniciar atualizacao em tempo real.');
        }
      }
    };

    startListener();

    return () => {
      active = false;
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [user?.uid, isAdmin, isPersonal]);

  return {
    treinos,
    alunos,
    avaliacoes,
    stats,
    loading,
    hasLoadedOnce,
    error,
    refresh: fetchData,
  };
}
