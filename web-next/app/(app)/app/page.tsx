'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CaretRight } from '@phosphor-icons/react';
import PersonalHomeOverview from '@/components/personal/PersonalHomeOverview';
import DataTable from '@/components/data/DataTable';
import { useAuth } from '@/lib/auth';
import { formatDate, useBrowserConnection } from '@/lib/firestoreHooks';
import { workoutStatusOn } from '@/lib/workoutExecution';
import { useAdminDashboardData } from '@/lib/hooks/useAdminDashboardData';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { onFirestoreConnectionResume } from '@/lib/firestoreHooks';
import { WORKOUT_SYNC_TIMEOUT_MS } from '@/lib/hooks/useAssignedWorkoutList';
import { generateStudentEvolutionInsights, type StudentEvolutionInsights } from '@/lib/services/ai';
import { fetchEvaluationsForStudents, getEvaluationStatusLabel, getEvaluationTypeLabel } from '@/lib/services/evaluations';
import { formatStudentAccess } from '@/lib/studentActivity';
import { firestoreService, type Aluno, type PersonalAccount, type Treino } from '@/lib/services/firestoreService';
import { getPendingPersonalInviteHref } from '@/lib/services/personalInvite';
import { listenToUserWorkouts } from '@/lib/services/workouts';
import { getCachedUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';
import type { UserWorkout } from '@/lib/types/workout';
import type { EvaluationType, PhysicalEvaluation, PersonalizedEvaluation } from '@/lib/types/evaluation';
import { getCachedDashboard, rememberDashboard, type RecentWorkoutSummary, type UpcomingEvaluationSummary } from '@/lib/dashboardCache';

const normalizeWeekday = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

const getWeekdayKey = (date: Date) => {
  const day = date.getDay();
  const map = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
  return map[day] || '';
};

const toDate = (value?: any) => {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const isTreinoDoDia = (treino: Treino, todayKey: string) => {
  if (!treino?.diasDaSemana?.length) return false;
  return treino.diasDaSemana.some((value) => {
    const normalized = normalizeWeekday(value || '');
    if (!normalized) return false;
    if (normalized.includes(todayKey)) return true;
    if (todayKey === 'terca' && normalized.includes('ter')) return true;
    if (todayKey === 'quinta' && normalized.includes('qui')) return true;
    if (todayKey === 'sabado' && normalized.includes('sab')) return true;
    if (todayKey === 'domingo' && normalized.includes('dom')) return true;
    if (todayKey === 'segunda' && normalized.includes('seg')) return true;
    if (todayKey === 'quarta' && normalized.includes('qua')) return true;
    if (todayKey === 'sexta' && normalized.includes('sex')) return true;
    return false;
  });
};

const formatUpcomingDate = (date: Date) => {
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startTomorrow = new Date(startToday);
  startTomorrow.setDate(startTomorrow.getDate() + 1);
  const startAfterTomorrow = new Date(startTomorrow);
  startAfterTomorrow.setDate(startAfterTomorrow.getDate() + 1);

  if (date >= startToday && date < startTomorrow) {
    return `Hoje ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }
  if (date >= startTomorrow && date < startAfterTomorrow) {
    return `Amanha ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }
  return date.toLocaleDateString('pt-BR');
};

const restoredUpcoming = (items?: UpcomingEvaluationSummary[]) => {
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  return (items || []).flatMap((item) => {
    const date = toDate(item.scheduledAt);
    return date && date >= startToday ? [{ ...item, scheduledAt: date, horario: formatUpcomingDate(date) }] : [];
  });
};

const recentWorkoutStudentLimit = 4;
const byWorkoutDate = (a: RecentWorkoutSummary, b: RecentWorkoutSummary) =>
  (b.updatedAt?.getTime() || 0) - (a.updatedAt?.getTime() || 0);

const IconBell = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M18 8a6 6 0 10-12 0c0 7-3 7-3 7h18s-3 0-3-7" />
    <path d="M13.7 21a2 2 0 01-3.4 0" />
  </svg>
);

const IconClock = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 3" />
  </svg>
);

const IconCheck = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M5 12l4 4 10-10" />
  </svg>
);

const IconChat = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M21 15a4 4 0 01-4 4H8l-5 3V7a4 4 0 014-4h10a4 4 0 014 4z" />
  </svg>
);

const IconBarbell = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M3 10v4" />
    <path d="M7 6v12" />
    <path d="M17 6v12" />
    <path d="M21 10v4" />
    <path d="M7 12h10" />
  </svg>
);

const IconSpark = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M12 3l1.8 4.6L18 9.3l-4.2 1.7L12 16l-1.8-5-4.2-1.7 4.2-1.7L12 3z" />
    <path d="M5 17l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />
  </svg>
);

const IconChart = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M3 3v18h18" />
    <path d="M7 14l4-4 4 3 4-6" />
  </svg>
);

export default function DashboardPage() {
  const { user, role } = useAuth();
  const initialPersonalDashboard = user?.uid && (role === 'personal' || role === 'professor')
    ? getCachedDashboard(user.uid, role) : null;
  const dashboard = useDashboardData();
  const workoutStudents = useMemo(() => dashboard.alunos.filter((aluno) => aluno.vinculoDireto !== false),
    [dashboard.alunos]);
  const recentWorkoutStudents = useMemo(() => workoutStudents.slice(0, recentWorkoutStudentLimit), [workoutStudents]);
  const adminDashboard = useAdminDashboardData(role === 'admin');
  const [personalAccount, setPersonalAccount] = useState<PersonalAccount | null>(null);
  const [copyMessage, setCopyMessage] = useState('');
  const [upcomingEvaluations, setUpcomingEvaluations] = useState<UpcomingEvaluationSummary[]>(() => restoredUpcoming(initialPersonalDashboard?.upcomingEvaluations));
  const [recentWorkouts, setRecentWorkouts] = useState<RecentWorkoutSummary[]>(() => initialPersonalDashboard?.recentWorkouts || []);
  const [recentWorkoutsStatus, setRecentWorkoutsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [recentWorkoutsAttempt, setRecentWorkoutsAttempt] = useState(0);
  const online = useBrowserConnection();
  const [workoutAccessIssue, setWorkoutAccessIssue] = useState(false);
  const [evolutionInsights, setEvolutionInsights] = useState<StudentEvolutionInsights | null>(null);
  const [evolutionLoading, setEvolutionLoading] = useState(false);
  const [evolutionError, setEvolutionError] = useState('');
  const [evolutionUpdatedAt, setEvolutionUpdatedAt] = useState<Date | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const generatingEvolution = useRef(false);

  useEffect(() => {
    setWorkoutAccessIssue(false);
    setRecentWorkoutsStatus('loading');
    if (!user?.uid || (role !== 'personal' && role !== 'professor')) {
      setUpcomingEvaluations([]);
      setRecentWorkouts([]);
      return;
    }
    const cached = getCachedDashboard(user.uid, role);
    setUpcomingEvaluations(restoredUpcoming(cached?.upcomingEvaluations));
    setRecentWorkouts(cached?.recentWorkouts || []);
  }, [user?.uid, role]);

  useEffect(() => {
    if (role !== 'personal' && role !== 'professor') {
      setPersonalAccount(null);
      return;
    }
    if (!user?.uid) return;

    let active = true;
    firestoreService.getPersonalAccount(user.uid).then((account) => {
      if (active) {
        setPersonalAccount(account);
      }
    });

    return () => {
      active = false;
    };
  }, [role, user?.uid]);

  useEffect(() => {
    if (role !== 'personal' && role !== 'professor') {
      return;
    }
    if (!user?.uid || !dashboard.hasLoadedOnce) return;
    let active = true;
    const loadUpcoming = async () => {
      if (!dashboard.alunos.length) {
        if (active) {
          setUpcomingEvaluations([]);
          const current = getCachedDashboard(user.uid, role);
          if (current) rememberDashboard(user.uid, role, { ...current, upcomingEvaluations: [] });
        }
        return;
      }
      const result = await fetchEvaluationsForStudents(dashboard.alunos.map((aluno) => aluno.id));
      if (!active) return;
      if (result.error || !result.data) {
        return;
      }

      const startToday = new Date();
      startToday.setHours(0, 0, 0, 0);
      const studentMap = new Map(dashboard.alunos.map((aluno) => [aluno.id, aluno]));

      const items = (result.data as PhysicalEvaluation[])
        .filter((evaluation) => ['pendente', 'agendada', 'em_andamento'].includes(evaluation.status))
        .map((evaluation) => {
          const student = studentMap.get(evaluation.userId);
          const date =
            evaluation.type === 'personalizada'
              ? (evaluation as PersonalizedEvaluation).prazoResposta || evaluation.date
              : evaluation.date;
          if (!date) return null;
          return {
            id: `${evaluation.type}-${evaluation.id}`,
            nome: student?.nome || 'Aluno',
            tipo: getEvaluationTypeLabel(evaluation.type),
            horario: formatUpcomingDate(date),
            photoUrl: student?.photoUrl,
            date,
          };
        })
        .filter(
          (item): item is {
            id: string;
            nome: string;
            tipo: string;
            horario: string;
            photoUrl: string | undefined;
            date: Date;
          } => !!item
        )
        .sort((a, b) => a.date.getTime() - b.date.getTime());

      const upcoming = items.filter((item) => item.date >= startToday).slice(0, 4);
      const finalItems = upcoming.map(({ date, ...rest }) => ({ ...rest, scheduledAt: date }));
      setUpcomingEvaluations(finalItems);
      const current = getCachedDashboard(user.uid, role);
      if (current) rememberDashboard(user.uid, role, { ...current, upcomingEvaluations: finalItems });
    };

    loadUpcoming();

    return () => {
      active = false;
    };
  }, [role, user?.uid, dashboard.alunos, dashboard.hasLoadedOnce]);

  useEffect(() => {
    if (role !== 'personal' && role !== 'professor') {
      return;
    }
    if (!user?.uid || !dashboard.hasLoadedOnce) return;

    const uid = user.uid;
    const cached = getCachedDashboard(uid, role)?.recentWorkouts || [];
    const summarize = (student: Aluno, items: UserWorkout[]): RecentWorkoutSummary[] => items.map((workout) => ({
      id: JSON.stringify([student.id, workout.id]),
      workoutId: workout.id,
      alunoId: student.id,
      alunoNome: student.nome,
      treino: workout.nomeDoTreino || 'Treino',
      updatedAt: workout.updatedAt || workout.createdAt || workout.data,
    }));
    const itemsByStudent = new Map(recentWorkoutStudents.map((student) => {
      const saved = getCachedUserWorkouts(uid, student.id, false);
      return [student.id, saved ? summarize(student, saved.items) : cached.filter((workout) => workout.alunoId === student.id)];
    }));
    const pending = new Set(itemsByStudent.keys());
    const unavailable = new Set<string>();
    const denied = new Set<string>();
    const publish = () => {
      const recent = [...itemsByStudent.values()].flat().sort(byWorkoutDate).slice(0, 6);
      setRecentWorkouts(recent);
      setWorkoutAccessIssue(denied.size > 0);
      setRecentWorkoutsStatus(pending.size ? 'loading' : unavailable.size ? 'error' : 'ready');
      const current = getCachedDashboard(uid, role);
      if (current) rememberDashboard(uid, role, { ...current, recentWorkouts: recent });
    };
    publish();

    const cleanups = recentWorkoutStudents.map((aluno) => {
      const onFailure = (accessDenied: boolean) => {
        pending.delete(aluno.id);
        if (accessDenied) {
          itemsByStudent.delete(aluno.id);
          unavailable.delete(aluno.id);
          denied.add(aluno.id);
        } else {
          unavailable.add(aluno.id);
        }
        publish();
      };
      const unsubscribe = subscribeUserWorkouts(uid, aluno.id, false, (items, accessDenied) => {
        if (accessDenied) {
          onFailure(true);
          return;
        }
        pending.delete(aluno.id);
        unavailable.delete(aluno.id);
        denied.delete(aluno.id);
        itemsByStudent.set(aluno.id, summarize(aluno, items));
        publish();
      });
      const stop = listenToUserWorkouts(uid, aluno.id, false, onFailure);
      return () => {
        stop();
        unsubscribe();
      };
    });

    const timeout = window.setTimeout(() => {
      if (!pending.size) return;
      for (const id of pending) unavailable.add(id);
      pending.clear();
      publish();
    }, WORKOUT_SYNC_TIMEOUT_MS);
    const reconnect = () => {
      if (unavailable.size) setRecentWorkoutsAttempt((attempt) => attempt + 1);
    };
    const stopReconnect = onFirestoreConnectionResume(reconnect);
    return () => {
      window.clearTimeout(timeout);
      stopReconnect();
      cleanups.forEach((stop) => stop());
    };
  }, [role, user?.uid, recentWorkoutStudents, dashboard.hasLoadedOnce, recentWorkoutsAttempt]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const showCopyMessage = (message: string) => {
    setCopyMessage(message);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyMessage('');
    }, 2000);
  };

  const handleCopy = async (text: string) => {
    if (!text) return;
    if (!navigator?.clipboard?.writeText) {
      showCopyMessage('Nao foi possivel copiar');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showCopyMessage('Copiado');
    } catch (error) {
      showCopyMessage('Nao foi possivel copiar');
    }
  };

  const recentAccesses = useMemo(() => {
    return [...dashboard.alunos]
      .filter((aluno) => aluno.ultimoAcesso)
      .sort((a, b) => {
        const timeA = a.ultimoAcesso?.getTime() || 0;
        const timeB = b.ultimoAcesso?.getTime() || 0;
        return timeB - timeA;
      })
      .slice(0, 4);
  }, [dashboard.alunos]);

  const handleGenerateEvolution = async () => {
    if (generatingEvolution.current) return;
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const totalAlunos = dashboard.stats.totalAlunos ?? dashboard.alunos.length;
    const alunosAtivos =
      dashboard.stats.alunosAtivos ??
      dashboard.alunos.filter((aluno) => aluno.status === 'ativo').length;
    const novosEsteMes = dashboard.alunos.filter((aluno) => {
      const since = aluno.personalVinculadoEm || aluno.alunoDesde;
      return since && since >= startOfMonth && since <= now;
    }).length;

    const workoutLines = recentWorkouts.map(
      (item) => item.treino
    );
    const accessLines = recentAccesses.map((item) => formatStudentAccess(item.ultimoAcesso, now));
    const evaluationLines = upcomingEvaluations.map(
      (item) => `${item.tipo} - ${item.horario}`
    );

    const context = [
      `Total de alunos: ${totalAlunos}.`,
      `Alunos ativos: ${alunosAtivos}.`,
      `Novos no mes: ${novosEsteMes}.`,
      workoutLines.length ? `Treinos atualizados: ${workoutLines.join(' | ')}.` : '',
      accessLines.length
        ? `Últimos acessos ao portal ou aplicativo: ${accessLines.join(' | ')}.`
        : '',
      evaluationLines.length
        ? `Avaliacoes proximas: ${evaluationLines.join(' | ')}.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    generatingEvolution.current = true;
    setEvolutionLoading(true);
    setEvolutionError('');
    try {
      const result = await generateStudentEvolutionInsights({ context });
      setEvolutionInsights(result);
      setEvolutionUpdatedAt(new Date());
    } catch (err: any) {
      setEvolutionError(err.message || 'Erro ao gerar resumo.');
    } finally {
      generatingEvolution.current = false;
      setEvolutionLoading(false);
    }
  };

  if (role === 'admin') {
    const overview = adminDashboard.overview;
    return (
      <section className="portal">
        <header className="portal-hero portal-hero--admin fade-in">
          <div>
            <p className="portal-eyebrow">Painel admin</p>
            <h1>Visao geral do sistema</h1>
            <p className="portal-lead">Indicadores de usuarios, perfis e cadastros recentes.</p>
          </div>
          <div className="portal-hero-card">
            <div className="portal-hero-stat">
              <span>Total de usuarios</span>
              <strong>{overview?.totalUsers ?? 0}</strong>
            </div>
            <div className="portal-hero-stat">
              <span>Personals ativos</span>
              <strong>{overview?.totalPersonals ?? 0}</strong>
            </div>
            <div className="portal-hero-stat">
              <span>Admins</span>
              <strong>{overview?.totalAdmins ?? 0}</strong>
            </div>
            <div className="portal-hero-stat">
              <span>Alunos</span>
              <strong>{overview?.totalAlunos ?? 0}</strong>
            </div>
          </div>
        </header>

        {adminDashboard.error && (
          <div className="portal-banner">
            <p>{adminDashboard.error}</p>
          </div>
        )}

        <div className="portal-section fade-in" style={{ animationDelay: '0.08s' }}>
          <div className="portal-card portal-card--table">
            <div className="portal-section-header">
              <h2>Usuarios recentes</h2>
              <p className="subtle">Ultimos cadastros no painel.</p>
            </div>
            <DataTable
              rows={overview?.recentUsers || []}
              columns={[
                { key: 'name', label: 'Nome' },
                { key: 'email', label: 'Email' },
                { key: 'role', label: 'Perfil' },
                { key: 'createdAt', label: 'Criado em', render: (row) => formatDate(row.createdAt) },
              ]}
              emptyMessage="Nenhum usuario recente."
            />
          </div>
        </div>
      </section>
    );
  }

  if (role === 'academy') {
    return (
      <section className="portal">
        <div className="portal-banner">
          <p>Este painel e exclusivo da academia.</p>
          <Link href="/academy" className="portal-link" style={{ marginTop: 8, display: 'inline-block' }}>
            Ir para o painel da academia
          </Link>
        </div>
      </section>
    );
  }

  if (dashboard.loading && !dashboard.hasLoadedOnce && role !== 'personal' && role !== 'professor' && role !== 'aluno') {
    return (
      <div className="portal-loading">
        <div>
          <p className="portal-eyebrow">Carregando painel</p>
          <h2>Buscando seus dados...</h2>
        </div>
      </div>
    );
  }

  if (role === 'professor' || role === 'personal') {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const totalAlunos = dashboard.stats.totalAlunos ?? dashboard.alunos.length;
    const alunosAtivos =
      dashboard.stats.alunosAtivos ??
      dashboard.alunos.filter((aluno) => aluno.status === 'ativo').length;
    const novosEsteMes = dashboard.alunos.filter((aluno) => {
      const since = aluno.personalVinculadoEm || aluno.alunoDesde;
      return since && since >= startOfMonth && since <= now;
    }).length;
    const personalCode = String(personalAccount?.codigoPersonal || user?.codigoPersonal || '--');
    const stripeActive = !!user?.stripeAtivo;
    const hasSubscription = !!user?.assinatura;
    const firstName = user?.displayName?.trim().split(/\s+/)[0] || 'Personal';
    const previewStudentIds = new Set(recentWorkoutStudents.map((aluno) => aluno.id));
    const visibleRecentWorkouts = recentWorkouts.filter((workout) => previewStudentIds.has(workout.alunoId));
    const recentWorkoutsUnavailable = !online || recentWorkoutsStatus === 'error';
    const rosterUnavailable = Boolean(dashboard.error) && !workoutStudents.length;
    const hasMoreStudents = workoutStudents.length > recentWorkoutStudentLimit;
    const hasPendingStudentLinks = workoutStudents.length < dashboard.alunos.length;
    const inviteMessage = `E ai, tudo certo? Quero te convidar a usar o MH Personal Trainer para treinar comigo. Use meu codigo ${personalCode} ao criar sua conta.`;

    return (
      <section className="personal-panel">
        <PersonalHomeOverview
          uid={user?.uid || ''}
          role={role}
          firstName={firstName}
          stats={dashboard.hasLoadedOnce && !(dashboard.error && dashboard.alunos.length === 0)
            ? { total: totalAlunos, active: alunosAtivos, newThisMonth: novosEsteMes } : null}
          loadingStudents={dashboard.loading}
          studentsError={Boolean(dashboard.error)}
        />

        <div className="personal-section fade-in">
          <div className="personal-section-header">
            <div>
              <h2>Treinos dos alunos</h2>
              <p className="subtle">
                {hasMoreStudents
                  ? 'Prévia de quatro alunos vinculados. Veja os demais em Treinos.'
                  : 'Treinos criados ou atualizados recentemente.'}
              </p>
            </div>
            <div className="personal-section-actions">
              <Link href="/workouts" className="personal-link">
                Ver treinos
              </Link>
            </div>
          </div>
          {(hasPendingStudentLinks || workoutAccessIssue) && (
            <p className="subtle">
              {hasPendingStudentLinks ? 'Há alunos com vínculo a confirmar.' : 'O acesso aos treinos de um aluno precisa ser verificado.'}{' '}
              <Link href="/students" className="personal-link">Ver vínculos em Alunos</Link>
            </p>
          )}
          {visibleRecentWorkouts.length ? (
            <div className="personal-workout-grid">
              {visibleRecentWorkouts.map((workout) => (
                <Link
                  key={workout.id}
                  href={`/workout/${encodeURIComponent(workout.workoutId)}?studentId=${encodeURIComponent(workout.alunoId)}`}
                  className="personal-workout-card"
                >
                  <div className="personal-workout-details">
                    <strong>{workout.treino}</strong>
                    <div className="personal-workout-meta">
                      <span>{workout.alunoNome}</span>
                      {workout.updatedAt && <time dateTime={workout.updatedAt instanceof Date ? workout.updatedAt.toISOString() : undefined}>{formatDate(workout.updatedAt)}</time>}
                    </div>
                  </div>
                  <CaretRight size={18} className="personal-workout-arrow" aria-hidden="true" />
                </Link>
              ))}
            </div>
          ) : !recentWorkoutsUnavailable && !rosterUnavailable && !dashboard.loading && recentWorkoutsStatus === 'ready' ? (
            <div className="personal-empty">
              <p>{!workoutStudents.length && hasPendingStudentLinks
                ? 'Os treinos aparecem depois que o aluno confirma o vínculo.'
                : hasMoreStudents ? 'Nenhum treino na prévia.' : 'Nenhum treino recente encontrado.'}</p>
              <Link href="/workout/create" className="personal-link">
                Criar treino
              </Link>
            </div>
          ) : !recentWorkoutsUnavailable && !rosterUnavailable && <p className="subtle" role="status">Buscando treinos recentes…</p>}
          {(recentWorkoutsUnavailable || rosterUnavailable) && (
            <div className="personal-workout-sync">
              <p role="status">
                {!online
                  ? visibleRecentWorkouts.length
                    ? 'Sem conexão. Exibindo os últimos treinos disponíveis.'
                    : 'Reconecte-se para consultar os treinos recentes.'
                  : rosterUnavailable
                    ? 'Não foi possível atualizar a lista de alunos para consultar os treinos.'
                  : visibleRecentWorkouts.length
                    ? 'Não foi possível atualizar todos os treinos.'
                    : 'Não foi possível consultar os treinos recentes.'}
              </p>
              {online && (
                <button type="button" className="button secondary sm" onClick={() => {
                  if (rosterUnavailable) void dashboard.refresh();
                  else setRecentWorkoutsAttempt((attempt) => attempt + 1);
                }}>Atualizar treinos</button>
              )}
            </div>
          )}
        </div>

        <div className="personal-section fade-in">
          <div className="personal-section-header">
            <div>
              <h2>Atividade dos alunos</h2>
              <p className="subtle">Acessos recentes, evolução e avaliações.</p>
            </div>
            <Link href="/evaluations" className="personal-link">
              Ver avaliacoes
            </Link>
          </div>
          <div className="personal-activity-grid">
            <div className="card personal-activity-card">
              <div className="personal-card-header">
                <div>
                  <h3>Acessos recentes</h3>
                </div>
                <Link href="/students" className="personal-link">
                  Ver alunos
                </Link>
              </div>
              {recentAccesses.length ? (
                <ul className="personal-activity-list">
                  {recentAccesses.map((aluno) => (
                    <li key={aluno.id} className="personal-activity-item">
                      <div className="personal-activity-avatar-stack">
                        <div className="personal-activity-avatar is-personal">
                          {aluno.personalPhotoUrl ? (
                            <img src={aluno.personalPhotoUrl} alt={`${aluno.nome} personalizado`} />
                          ) : (
                            <span>{aluno.nome.charAt(0).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="personal-activity-avatar is-student">
                          {aluno.photoUrl ? (
                            <img src={aluno.photoUrl} alt={aluno.nome} />
                          ) : (
                            <span>{aluno.nome.charAt(0).toUpperCase()}</span>
                          )}
                        </div>
                      </div>
                      <div className="personal-activity-info">
                        <strong>{aluno.nome}</strong>
                      </div>
                      <span className="personal-activity-pill">
                        {formatStudentAccess(aluno.ultimoAcesso, now)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="subtle">Nenhum acesso registrado.</p>
              )}
            </div>

            <div className="card personal-activity-card personal-ai-card">
              <div className="personal-card-header">
                <div>
                  <h3>Evolucao dos alunos (IA)</h3>
                  <p className="subtle">Resumo inteligente com base nos dados.</p>
                </div>
                <button
                  type="button"
                  className="button secondary sm"
                  onClick={handleGenerateEvolution}
                  disabled={evolutionLoading || dashboard.loading}
                >
                  {evolutionLoading ? 'Gerando...' : 'Gerar resumo'}
                </button>
              </div>
              {evolutionError && <p className="personal-ai-error" role="alert">{evolutionError}</p>}
              {evolutionInsights ? (
                <div className="personal-ai-content">
                  <p className="personal-ai-summary">{evolutionInsights.resumo}</p>
                  {evolutionInsights.destaques?.length ? (
                    <div className="personal-ai-tags">
                      {evolutionInsights.destaques.map((item) => (
                        <span key={item} className="personal-ai-tag">
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {evolutionInsights.alertas?.length ? (
                    <div className="personal-ai-tags">
                      {evolutionInsights.alertas.map((item) => (
                        <span key={item} className="personal-ai-tag is-alert">
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {evolutionInsights.proximosPassos?.length ? (
                    <ul className="personal-ai-list">
                      {evolutionInsights.proximosPassos.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  {evolutionUpdatedAt && (
                    <span className="personal-ai-timestamp">
                      Atualizado {formatDate(evolutionUpdatedAt)}{' '}
                      {evolutionUpdatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
              ) : (
                <p className="subtle">Clique em gerar para receber um resumo do progresso geral.</p>
              )}
            </div>

            <div className="card personal-activity-card">
              <div className="personal-card-header">
                <div>
                  <h3>Avaliações a acompanhar</h3>
                  <p className="subtle">Avaliações e prazos a partir de hoje.</p>
                </div>
                <Link href="/evaluations" className="personal-link">
                  Ver todas
                </Link>
              </div>
              {upcomingEvaluations.length ? (
                <ul className="personal-activity-list">
                  {upcomingEvaluations.map((avaliacao) => (
                    <li key={avaliacao.id} className="personal-activity-item personal-activity-item--compact">
                      <div className="personal-activity-info">
                        <strong>{avaliacao.nome}</strong>
                        <span>{avaliacao.tipo}</span>
                      </div>
                      <span className="personal-activity-pill">{avaliacao.horario}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="personal-empty">
                  <p>Nenhuma avaliação futura na lista.</p>
                  <Link href="/evaluations/create" className="personal-link">
                    Criar avaliacao
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
        {stripeActive && (
          <Link href="/mh-agenda-fit" className="personal-stripe-card fade-in">
            <div>
              <h3>Saldo no MH Agenda Fit</h3>
              <p className="subtle">Conectado ao Stripe</p>
            </div>
            <strong>Ver detalhes</strong>
          </Link>
        )}

        <div className="personal-code-card fade-in">
          <div>
            <h3>Código de afiliação</h3>
            <p className="subtle">Compartilhe com seus alunos.</p>
          </div>
          <div className="personal-code-value">{personalCode}</div>
          <div className="personal-code-actions">
            <button className="button" type="button" onClick={() => handleCopy(personalCode)}>
              Copiar código
            </button>
            <button className="button secondary" type="button" onClick={() => handleCopy(inviteMessage)}>
              Copiar convite
            </button>
            {copyMessage && <span className="personal-code-feedback">{copyMessage}</span>}
          </div>
          <div className="personal-code-promo">
            <span className="personal-code-promo-title">Criar card/post com seu código</span>
            <div className="personal-code-promo-actions">
              <Link href="/students?promoEditor=1&promoFormat=feed" className="button secondary sm">
                Post feed
              </Link>
              <Link href="/students?promoEditor=1&promoFormat=story" className="button secondary sm">
                Post story
              </Link>
              <Link href="/students?promoEditor=1&promoFormat=square" className="button secondary sm">
                Post quadrado
              </Link>
            </div>
          </div>
        </div>

        {!hasSubscription && (
          <Link href="/profile/subscription" className="personal-premium-card fade-in">
            <div>
              <p className="personal-premium-tag">Premium</p>
              <h2>Faça upgrade e entregue mais resultados</h2>
              <p>Ferramentas completas para personal: mais alunos, mais engajamento.</p>
              <span className="personal-premium-cta">Ver planos</span>
            </div>
            <div className="personal-premium-icon">*</div>
          </Link>
        )}
      </section>
    );
  }

  if (role === 'aluno') {
    const { workouts, evaluations } = dashboard.studentSections;
    const workoutsOffline = dashboard.studentWorkoutsOffline;
    const today = new Date();
    const todayKey = getWeekdayKey(today);
    const treinosDoDia = dashboard.treinos.filter((treino) => isTreinoDoDia(treino, todayKey));
    const treinoPrincipal = treinosDoDia.find((treino) => workoutStatusOn(treino, today) !== 'completed')
      || treinosDoDia[0] || dashboard.treinos[0] || null;
    const statusTreinoPrincipal = treinoPrincipal ? workoutStatusOn(treinoPrincipal, today) : null;
    const treinoConcluidoHoje = statusTreinoPrincipal === 'completed';
    const outrosTreinos = dashboard.treinos.filter((treino) => treino.id !== treinoPrincipal?.id).slice(0, 3);
    const functionTiles = [
      {
        id: 'avaliacoes',
        label: 'Avaliações',
        href: '/evaluations',
        badge: dashboard.avaliacoes.length,
        abbr: 'AV',
      },
      { id: 'progresso', label: 'Meu progresso', href: '/progress', abbr: 'PR' },
      {
        id: 'treinos',
        label: 'Meus treinos',
        href: '/workouts',
        badge: dashboard.treinos.length,
        abbr: 'TR',
      },
      { id: 'agenda', label: 'Agenda', href: '/schedule', abbr: 'AG' },
      { id: 'feedbacks', label: 'Meus feedbacks', href: '/feedbacks', abbr: 'FB' },
      { id: 'financeiro', label: 'Financeiro', href: '/financeiro/aluno', abbr: 'FI' },
      { id: 'arquivos', label: 'Arquivos', href: '/documents/aluno', abbr: 'AR' },
    ];
    const firstName = user?.displayName?.split(' ')[0] || 'Aluno';
    const displayName = user?.displayName || user?.email || 'Aluno';
    const initial = displayName.trim().charAt(0).toUpperCase() || 'A';
    const personalName = user?.nameDoSeuPersonal || 'Seu personal';
    const personalCode = String(user?.codigoPersonal ?? '').trim();
    const personalCodeLabel = personalCode && personalCode !== '0' ? personalCode : '';
    const pendingInviteHref = getPendingPersonalInviteHref(user);
    const hasPersonal = Boolean(user?.personalAccountId || pendingInviteHref);
    const inviteInWorkoutCard = Boolean(pendingInviteHref && !treinoPrincipal && workouts === 'ready');
    const personalInitial = personalName.trim().charAt(0).toUpperCase() || 'P';
    const sortedEvaluations = [...dashboard.avaliacoes].sort(
      (a, b) => (toDate(b.data)?.getTime() || 0) - (toDate(a.data)?.getTime() || 0)
    );
    const ultimaAvaliacao = sortedEvaluations[0] || null;
    const ultimaAvaliacaoData = ultimaAvaliacao ? toDate(ultimaAvaliacao.data) : null;
    const ultimaAvaliacaoLabel = ultimaAvaliacao
      ? getEvaluationTypeLabel(ultimaAvaliacao.tipo as EvaluationType)
      : '';
    const consultasComCache = [
      !workoutsOffline && workouts === 'error' && treinoPrincipal ? 'treinos' : '',
      evaluations === 'error' && ultimaAvaliacao ? 'avaliações' : '',
    ].filter(Boolean);

    return (
      <section className="student-home student-home--rn">
        <div className="student-home-hero">
          <header className="student-home-header">
            <div className="student-home-title">
              <p className="student-home-kicker">Bem-vindo de volta,</p>
              <h1>{firstName}</h1>
            </div>
            <div className="student-home-actions">
              <Link className="student-home-action" href="/notifications" aria-label="Notificações">
                <IconBell />
              </Link>
              <Link className="student-home-avatar" href="/profile/edit" aria-label="Editar perfil">
                {user?.photoUrl ? (
                  <img src={user.photoUrl} alt={displayName} />
                ) : (
                  <span>{initial}</span>
                )}
              </Link>
            </div>
          </header>

          <div className="student-hero-card">
            {treinoPrincipal ? (
              <Link
                href={treinoConcluidoHoje
                  ? '/workout/' + encodeURIComponent(treinoPrincipal.id)
                  : '/start-workout?workoutId=' + encodeURIComponent(treinoPrincipal.id)}
                className="student-hero-card-link"
              >
                <div className="student-hero-content">
                  <span className="student-hero-kicker">
                    {treinosDoDia.length ? 'Treino de hoje' : 'Seu treino'}
                  </span>
                  <strong>{treinoPrincipal.nome}</strong>
                  <div className="student-hero-meta">
                    <span className="student-hero-pill">{treinoPrincipal.tipo}</span>
                    {treinoConcluidoHoje && (
                      <span className="student-hero-pill is-success">Concluído hoje</span>
                    )}
                    {statusTreinoPrincipal === 'partial' && (
                      <span className="student-hero-pill is-partial">Execução parcial hoje</span>
                    )}
                    {treinoPrincipal.exercicios !== undefined && (
                      <span className="student-hero-meta-text">
                        {treinoPrincipal.exercicios} exercícios
                      </span>
                    )}
                    {treinoPrincipal.duracao && (
                      <span className="student-hero-meta-text">{treinoPrincipal.duracao}</span>
                    )}
                  </div>
                  <span className="student-hero-action">
                    {treinoConcluidoHoje ? 'Ver treino' : 'Iniciar treino'} <span aria-hidden="true">→</span>
                  </span>
                </div>
                <div className={`student-hero-icon${treinoConcluidoHoje ? ' is-success' : ''}`}>
                  {treinoConcluidoHoje ? <IconCheck /> : <IconClock />}
                </div>
              </Link>
            ) : workouts === 'ready' ? (
              <Link href={pendingInviteHref ?? (hasPersonal ? '/chat' : '/personal/change-code')} className="student-hero-card-link is-empty">
                <div className="student-hero-content">
                  <span className="student-hero-kicker">Nenhum treino disponível</span>
                  <strong>{pendingInviteHref ? 'Confirmar vínculo com personal'
                    : hasPersonal ? 'Converse com seu personal' : 'Vincule seu personal'}</strong>
                  <span className="student-hero-sub">{pendingInviteHref ? 'Conferir personal pelo código salvo'
                    : hasPersonal ? 'Abrir conversa' : 'Adicionar código'}</span>
                </div>
                <div className="student-hero-icon">
                  <IconChat />
                </div>
              </Link>
            ) : (
              <div className="student-hero-card-link student-dashboard-status">
                <div className="student-hero-content">
                  <span className="student-hero-kicker">Seus treinos</span>
                  <strong role={workouts === 'error' && !workoutsOffline ? 'alert' : 'status'}>
                    {workoutsOffline ? 'Conecte-se para consultar seus treinos.'
                      : workouts === 'error' ? 'Não foi possível consultar seus treinos.' : 'Buscando seus treinos…'}
                  </strong>
                  {workouts === 'error' && !workoutsOffline && (
                    <button type="button" className="button secondary" onClick={() => void dashboard.refresh()}>
                      Tentar novamente
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {workoutsOffline && (treinoPrincipal || workouts === 'ready') && (
          <div className="student-banner" role="status">
            <p>Sem conexão. Mostrando os últimos dados de treino disponíveis.</p>
          </div>
        )}

        {consultasComCache.length > 0 && (
          <div className="student-banner" role="status">
            <p>Mostrando os dados já disponíveis. Não foi possível atualizar {consultasComCache.join(' e ')}.</p>
            <button type="button" className="button secondary" onClick={() => void dashboard.refresh()}>
              Atualizar dados
            </button>
          </div>
        )}

        <section className="student-section student-home-coach">
          <div className="student-section-header">
            <h2>Seu personal</h2>
            <div className="student-section-actions">
              {hasPersonal ? (
                <>
                  <Link href="/personal/change-code" className="student-link">
                    {pendingInviteHref ? 'Usar outro código' : 'Alterar vínculo'}
                  </Link>
                  {!pendingInviteHref && (
                    <Link href="/personal/profile" className="student-link">
                      Ver perfil
                    </Link>
                  )}
                </>
              ) : (
                <Link href="/personal/change-code" className="student-link">
                  Adicionar código
                </Link>
              )}
            </div>
          </div>
          <div className="student-section-card">
            {hasPersonal ? (
              <div className="student-personal-row">
                <div className="student-personal-avatar">{personalInitial}</div>
                <div className="student-personal-info">
                  <strong>{personalName}</strong>
                  {personalCodeLabel && <span>Código {personalCodeLabel}</span>}
                  {pendingInviteHref && <span>Vínculo a confirmar</span>}
                </div>
                {pendingInviteHref ? !inviteInWorkoutCard && (
                  <Link href={pendingInviteHref} className="student-inline-button">Confirmar vínculo</Link>
                ) : <Link href="/chat" className="student-inline-button">Abrir chat</Link>}
              </div>
            ) : (
              <div className="student-empty-state">
                <p>Você ainda não adicionou nenhum personal.</p>
                <Link href="/personal/change-code" className="student-inline-button">
                  Adicionar código
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="student-section">
          <div className="student-section-header">
            <h2>Atalhos</h2>
          </div>
          <div className="student-function-row">
            {functionTiles.map((tile) => (
              <Link key={tile.id} href={tile.href} className="student-function-tile">
                <span className={`student-function-icon is-${tile.id}`}>{tile.abbr}</span>
                <strong>{tile.label}</strong>
                {tile.badge !== undefined && tile.badge > 0 && (
                  <span className="student-function-badge">{tile.badge}</span>
                )}
              </Link>
            ))}
          </div>
        </section>

        {outrosTreinos.length > 0 && <section className="student-section">
          <div className="student-section-header">
            <h2>Outros treinos</h2>
            <Link href="/workouts" className="student-link">
              Ver todos
            </Link>
          </div>
          <div className="student-treino-list">
            {outrosTreinos.map((treino) => {
              const status = workoutStatusOn(treino, today);
              const concluidoHoje = status === 'completed';
              return (
                <div key={treino.id} className="student-treino-card">
                  <div className="student-treino-icon">
                    <IconBarbell />
                  </div>
                  <div className="student-treino-info">
                    <strong>{treino.nome}</strong>
                    <div className="student-treino-meta">
                      <span className="student-hero-pill">{treino.tipo}</span>
                      {concluidoHoje && (
                        <span className="student-hero-pill is-success">Concluído hoje</span>
                      )}
                      {status === 'partial' && (
                        <span className="student-hero-pill is-partial">Execução parcial hoje</span>
                      )}
                      {treino.exercicios !== undefined && (
                        <span className="student-hero-meta-text">
                          {treino.exercicios} exercícios
                        </span>
                      )}
                      {treino.duracao && (
                        <span className="student-hero-meta-text">{treino.duracao}</span>
                      )}
                    </div>
                  </div>
                  <div className="student-treino-action">
                    {concluidoHoje ? (
                      <span className="student-treino-complete">
                        <IconCheck />
                      </span>
                    ) : (
                      <Link
                        href={`/start-workout?workoutId=${treino.id}`}
                        className="student-inline-button"
                      >
                        Iniciar
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>}

        <section className="student-section student-home-feature">
          <div className="student-section-card student-feature-card">
            <div className="student-feature-header">
              <div>
                <strong>MH Agenda Fit</strong>
                <span>Encontre personais e marque treinos.</span>
              </div>
              <span className="student-feature-badge">Novo</span>
            </div>
            <Link href="/mh-agenda-fit" className="student-inline-button">
              Conhecer
            </Link>
          </div>
        </section>

        <section className="student-section student-home-feature">
          <div className="student-section-card student-feature-card is-assistant">
            <div className="student-feature-header">
              <div>
                <strong>Seu assistente de treinos</strong>
                <span>Tire dúvidas, crie rotinas e ajuste treinos.</span>
              </div>
              <IconSpark />
            </div>
            <Link href="/ai/assistant" className="student-inline-button is-accent">
              Falar com IA
            </Link>
          </div>
        </section>

        <section className="student-section">
          <div className="student-section-header">
            <h2>Última avaliação</h2>
            <Link href="/evaluations" className="student-link">
              Ver todas
            </Link>
          </div>
          {ultimaAvaliacao ? (
            <Link href="/evaluations" className="student-eval-card">
              <div className="student-eval-header">
                <div className="student-eval-icon">
                  <IconChart />
                </div>
                <div className="student-eval-info">
                  <strong>{ultimaAvaliacaoLabel}</strong>
                  <span>
                    {ultimaAvaliacao.status ? getEvaluationStatusLabel(ultimaAvaliacao.status) : 'Registrada'}
                    {ultimaAvaliacaoData ? ` · ${formatDate(ultimaAvaliacaoData)}` : ''}
                  </span>
                </div>
              </div>
              <div className="student-eval-stats">
                {ultimaAvaliacao.peso && (
                  <div className="student-eval-stat">
                    <strong>{ultimaAvaliacao.peso}</strong>
                    <span>Peso (kg)</span>
                  </div>
                )}
                {ultimaAvaliacao.gorduraCorporal && (
                  <div className="student-eval-stat">
                    <strong>{ultimaAvaliacao.gorduraCorporal}%</strong>
                    <span>% Gordura</span>
                  </div>
                )}
                {ultimaAvaliacao.imc && (
                  <div className="student-eval-stat">
                    <strong>{ultimaAvaliacao.imc}</strong>
                    <span>IMC</span>
                  </div>
                )}
              </div>
            </Link>
          ) : evaluations === 'ready' ? (
            <div className="student-empty-state">
              <p>Nenhuma avaliação disponível ainda.</p>
              {hasPersonal && <Link href="/chat" className="student-inline-button">Falar com personal</Link>}
            </div>
          ) : (
            <div className="student-empty-state">
              <p role={evaluations === 'error' ? 'alert' : 'status'}>
                {evaluations === 'error' ? 'Não foi possível consultar suas avaliações.' : 'Buscando suas avaliações…'}
              </p>
              {evaluations === 'error' && (
                <button type="button" className="button secondary" onClick={() => void dashboard.refresh()}>
                  Tentar novamente
                </button>
              )}
            </div>
          )}
        </section>
      </section>
    );
  }

  return (
    <section className="portal">
      <div className="portal-banner">
        <p>Perfil nao encontrado.</p>
      </div>
    </section>
  );
}
