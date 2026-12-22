'use client';

import { useEffect, useMemo, useState } from 'react';
import PageShell from '@/components/PageShell';
import DataTable from '@/components/data/DataTable';
import UserScopePicker from '@/components/data/UserScopePicker';
import { firestoreHelpers, formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import Link from 'next/link';
import { workoutStatusOn } from '@/lib/workoutExecution';
import { useAuth } from '@/lib/auth';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { useAssignedWorkoutList } from '@/lib/hooks/useAssignedWorkoutList';
import { listenToAerobicWorkouts, listenToUserWorkouts } from '@/lib/services/workouts';
import { getCachedAerobicWorkouts, getCachedUserWorkouts, subscribeAerobicWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';
import type { AerobicWorkout, UserWorkout } from '@/lib/types/workout';
import { useRouter, useSearchParams } from 'next/navigation';
import { useStudentFeedback } from '@/lib/hooks/useStudentFeedback';
import PersonalWorkoutsDashboard from '@/components/personal/PersonalWorkoutsDashboard';
import { adminStudentBreadcrumb, readAdminStudentId } from '@/lib/adminStudentScope';

interface WorkoutRow {
  id: string;
  nomeDoTreino?: string;
  nome?: string;
  createdAt?: any;
  updatedAt?: any;
  uid?: string;
}

const IconBarbell = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M3 10v4" />
    <path d="M7 6v12" />
    <path d="M17 6v12" />
    <path d="M21 10v4" />
    <path d="M7 12h10" />
  </svg>
);

const IconBicycle = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <circle cx="6" cy="17" r="3" />
    <circle cx="18" cy="17" r="3" />
    <path d="M6 17l4-7h4l-3 5h4" />
    <path d="M10 10h4" />
  </svg>
);

const IconList = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <circle cx="4" cy="6" r="1" />
    <circle cx="4" cy="12" r="1" />
    <circle cx="4" cy="18" r="1" />
    <path d="M8 6h12" />
    <path d="M8 12h12" />
    <path d="M8 18h12" />
  </svg>
);

const IconTime = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 3" />
  </svg>
);

const IconFlame = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M12 3c3 3 4 5 4 7a4 4 0 1 1-8 0c0-2 1-4 4-7z" />
  </svg>
);

const IconCheck = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M5 12l4 4 10-10" />
  </svg>
);

export default function WorkoutsPage() {
  const session = useAuth();
  return <WorkoutsContent key={JSON.stringify([session.user?.uid, session.role])} />;
}

function WorkoutsContent() {
  const { role, user } = useAuth();
  const { userId: globalUserId, setUserId } = useUserScope();
  const searchParams = useSearchParams();
  const router = useRouter();
  const isPersonal = role === 'personal' || role === 'professor';
  const isStudent = role === 'aluno';
  const requestedStudentId = searchParams.get('studentId');
  const hasAdminScope = role === 'admin' && requestedStudentId !== null;
  const userId = hasAdminScope ? readAdminStudentId(requestedStudentId) : globalUserId;
  const adminQuery = hasAdminScope && userId ? `?studentId=${encodeURIComponent(userId)}` : '';
  const publicWorkoutsPath = useMemo(() => (isPersonal || isStudent ? [] : ['treinos']), [isPersonal, isStudent]);
  const publicWorkoutsConstraints = useMemo(() => (isPersonal ? [] : [firestoreHelpers.limit(20)]), [isPersonal]);
  const userWorkoutsPath = useMemo(
    () => (isPersonal || isStudent || !userId ? [] : ['users', userId, 'createTreinos']),
    [isPersonal, isStudent, userId]
  );
  const userWorkoutsConstraints = useMemo(() => (isPersonal ? [] : [firestoreHelpers.limit(20)]), [isPersonal]);
  const { data: publicWorkouts, loading: loadingPublicWorkouts, error: publicWorkoutsError } = useCollectionData<WorkoutRow>(publicWorkoutsPath, publicWorkoutsConstraints);
  const { data: userWorkouts, loading: loadingUserWorkouts, error: userWorkoutsError } = useCollectionData<WorkoutRow>(userWorkoutsPath, userWorkoutsConstraints);
  const dashboard = useDashboardData(isPersonal);
  const [studentWorkouts, setStudentWorkouts] = useState<UserWorkout[]>(() => user?.uid && role === 'aluno' ? getCachedUserWorkouts(user.uid, user.uid, false)?.items || [] : []);
  const [studentAerobicWorkouts, setStudentAerobicWorkouts] = useState<AerobicWorkout[]>(() => user?.uid && role === 'aluno' ? getCachedAerobicWorkouts(user.uid, user.uid)?.items || [] : []);
  const [studentLoading, setStudentLoading] = useState(() => !(user?.uid && role === 'aluno' && getCachedUserWorkouts(user.uid, user.uid, false) && getCachedAerobicWorkouts(user.uid, user.uid)));
  const [studentOffline, setStudentOffline] = useState(false);
  const [studentWorkoutErrors, setStudentWorkoutErrors] = useState<string[]>([]);
  const [workoutsAttempt, setWorkoutsAttempt] = useState(0);
  const paramStudentId = requestedStudentId || '';
  const activeStudents = useMemo(
    () => dashboard.alunos.filter((aluno) => aluno.status === 'ativo'),
    [dashboard.alunos]
  );
  const selectedStudent = paramStudentId
    ? dashboard.alunos.find((student) => student.id === paramStudentId) || null
    : activeStudents.find((student) => student.vinculoDireto !== false) || activeStudents[0] || null;
  const effectiveStudentId = selectedStudent?.id || '';
  const pendingStudentLink = selectedStudent?.vinculoDireto === false;
  const personalList = useAssignedWorkoutList(isPersonal ? user?.uid || '' : '', pendingStudentLink ? '' : effectiveStudentId);
  const visibleStudents = selectedStudent?.status === 'inativo' ? [selectedStudent, ...activeStudents] : activeStudents;
  const loadingStudents = !selectedStudent && !dashboard.error && (dashboard.loading || !dashboard.hasLoadedOnce);
  const unavailableSelection = Boolean(paramStudentId && !selectedStudent && !loadingStudents && !dashboard.error);

  useEffect(() => {
    if (!isStudent) return;
    const updateConnection = () => setStudentOffline(!navigator.onLine);
    updateConnection();
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    return () => {
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, [isStudent]);

  useEffect(() => {
    if (!isStudent) return;
    if (!user?.uid) {
      setStudentWorkouts([]);
      setStudentAerobicWorkouts([]);
      setStudentLoading(false);
      return;
    }
    let active = true;
    const cached = getCachedUserWorkouts(user.uid, user.uid, false);
    const cachedAerobic = getCachedAerobicWorkouts(user.uid, user.uid);
    if (cached) setStudentWorkouts(cached.items);
    if (cachedAerobic) setStudentAerobicWorkouts(cachedAerobic.items);
    const pending = new Set<string>();
    if (!cached) pending.add('musculação');
    if (!cachedAerobic) pending.add('cárdio');
    setStudentLoading(pending.size > 0);
    setStudentWorkoutErrors([]);
    const settle = (section: string, failed = false) => {
      if (!active) return;
      pending.delete(section);
      setStudentLoading(pending.size > 0);
      setStudentWorkoutErrors((previous) => {
        const otherSections = previous.filter((item) => item !== section);
        return failed ? [...otherSections, section] : otherSections;
      });
    };
    const unsubscribe = subscribeUserWorkouts(user.uid, user.uid, false, (items, denied) => {
      if (!active) return;
      setStudentWorkouts(items);
      settle('musculação', denied);
    });
    const unsubscribeAerobic = subscribeAerobicWorkouts(user.uid, user.uid, (items, denied) => {
      if (!active) return;
      setStudentAerobicWorkouts(items);
      settle('cárdio', denied);
    });
    const uid = user.uid;
    const stopStrength = listenToUserWorkouts(uid, uid, false, () => settle('musculação', true));
    const stopAerobic = listenToAerobicWorkouts(uid, uid, () => settle('cárdio', true));
    return () => {
      active = false;
      stopStrength();
      stopAerobic();
      unsubscribe();
      unsubscribeAerobic();
    };
  }, [isStudent, user?.uid, workoutsAttempt]);

  const { feedbacks, loading: feedbacksPending, error: feedbacksError } = useStudentFeedback(
    isPersonal && !pendingStudentLink ? selectedStudent?.uid : undefined
  );
  const recentFeedbacks = feedbacks.slice(0, 3);

  const handleAssistantPrompt = (prompt: string) => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('mh-assistant-prompt', prompt);
    }
    router.push('/ai/assistant');
  };

  type StudentListItem =
    | { kind: 'strength'; data: UserWorkout }
    | { kind: 'aerobic'; data: AerobicWorkout };

  const studentItems = useMemo<StudentListItem[]>(() => {
    if (!isStudent) return [];
    const items: StudentListItem[] = [
      ...studentWorkouts.map((item) => ({ kind: 'strength' as const, data: item })),
      ...studentAerobicWorkouts.map((item) => ({ kind: 'aerobic' as const, data: item })),
    ];
    const getName = (item: StudentListItem) => {
      if (item.kind === 'strength') {
        return item.data.nomeDoTreino || 'Treino';
      }
      const treinos = item.data.treinos?.length
        ? item.data.treinos
        : item.data.treino
        ? [item.data.treino]
        : [];
      return treinos[0] || 'Cárdio';
    };
    return items.sort((a, b) => getName(a).localeCompare(getName(b), 'pt-BR'));
  }, [isStudent, studentAerobicWorkouts, studentWorkouts]);

  if (isStudent) {
    return (
      <section className="student-workouts">
        <header className="student-workouts-header">
          <div>
            <p className="student-home-kicker">Treinos</p>
            <h1>Meus treinos</h1>
            <p className="student-home-sub">Acompanhe suas rotinas liberadas.</p>
            <div className="student-workouts-links">
              <Link href="/workout/categories" className="student-link">Biblioteca de exercícios</Link>
              <Link href="/workout/archived" className="student-link">Treinos arquivados</Link>
            </div>
          </div>
        </header>

        <div className="student-workouts-list">
          {studentOffline && (
            <p className="student-workouts-empty" role="status">
              {studentItems.length ? 'Sem conexão. Mostrando os treinos disponíveis nesta aba.' : 'Conecte-se para atualizar seus treinos.'}
            </p>
          )}
          {studentWorkoutErrors.length > 0 && (
            <div className="student-workouts-empty">
              <p role="status">Não foi possível atualizar os treinos de {studentWorkoutErrors.join(' e ')}.</p>
              <button type="button" className="button secondary" onClick={() => setWorkoutsAttempt((attempt) => attempt + 1)}>Tentar novamente</button>
            </div>
          )}
          {studentItems.length ? (
            studentItems.map((item) => {
              if (item.kind === 'strength') {
                const workout = item.data;
                const status = workoutStatusOn(workout, new Date());
                const duration = String(workout.duracao || '').trim();
                const exerciseCount = Array.isArray(workout.treino) ? workout.treino.length : 0;
                return (
                  <Link key={`strength:${workout.id}`} href={`/workout/${encodeURIComponent(workout.id)}`} className="student-workout-card">
                    <div className="student-workout-header">
                      <div className="student-workout-badge">
                        <IconBarbell />
                      </div>
                      {status && (
                        <span className={`student-workout-status${status === 'partial' ? ' is-partial' : ''}`}>
                          {status === 'completed' && <IconCheck />}
                          {status === 'completed' ? 'Concluído hoje' : 'Execução parcial hoje'}
                        </span>
                      )}
                    </div>
                    <div>
                      <strong className="student-workout-title">
                        {workout.nomeDoTreino || 'Treino'}
                      </strong>
                      <p className="student-workout-desc">
                        {workout.obsInstrucao || 'Treino personalizado'}
                      </p>
                    </div>
                    <div className="student-workout-meta">
                      <div className="student-meta-item">
                        <IconList />
                        <span>{exerciseCount} exercícios</span>
                      </div>
                      <div className="student-meta-item">
                        <IconTime />
                        <span>{/^\d+$/.test(duration) ? `${duration} min` : duration || 'Sem duração prevista'}</span>
                      </div>
                    </div>
                  </Link>
                );
              }
              const workout = item.data;
              const treinos = workout.treinos?.length
                ? workout.treinos
                : workout.treino
                ? [workout.treino]
                : [];
              return (
                <Link key={`aerobic:${workout.id}`} href={`/workout/aerobico?rotina=${encodeURIComponent(workout.id)}`} className="student-workout-card">
                  <div className="student-workout-header">
                    <div className="student-workout-badge is-aerobic">
                      <IconBicycle />
                    </div>
                  </div>
                  <div>
                    <strong className="student-workout-title">{treinos[0] || 'Cárdio'}</strong>
                    <p className="student-workout-desc">
                      {workout.observacoes || workout.aquecimento || 'Cárdio'}
                    </p>
                  </div>
                  <div className="student-workout-meta">
                    <div className="student-meta-item">
                      <IconList />
                      <span>{treinos.length} {treinos.length === 1 ? 'atividade' : 'atividades'}</span>
                    </div>
                    {workout.aquecimento ? (
                      <div className="student-meta-item">
                        <IconFlame />
                        <span>Aquecimento</span>
                      </div>
                    ) : (
                      <div className="student-meta-item">
                        <IconFlame />
                        <span>Sem aquecimento</span>
                      </div>
                    )}
                  </div>
                </Link>
              );
            })
          ) : studentOffline ? null : studentLoading ? (
            <p className="student-workouts-empty" role="status">Buscando suas rotinas…</p>
          ) : studentWorkoutErrors.length ? null : (
            <div className="student-workouts-empty">
              <p>Nenhum treino encontrado.</p>
              <Link href="/chat" className="student-link">
                Falar com personal
              </Link>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (isPersonal) {
    const archivedStudentId = effectiveStudentId || paramStudentId;
    return (
      <PersonalWorkoutsDashboard
        students={visibleStudents}
        selectedStudent={selectedStudent}
        selectedStudentId={effectiveStudentId}
        archivedHref={archivedStudentId ? `/workout/archived?studentId=${encodeURIComponent(archivedStudentId)}` : '/workout/archived'}
        onSelectStudent={(id) => router.replace(`/workouts?studentId=${encodeURIComponent(id)}`, { scroll: false })}
        unavailableSelection={unavailableSelection}
        workouts={personalList.workouts}
        loadingStudents={loadingStudents}
        studentsError={dashboard.error}
        onRetryStudents={() => void dashboard.refresh()}
        loadingWorkouts={personalList.loading}
        workoutsOffline={personalList.offline}
        workoutsError={personalList.error === 'access' ? 'Seu acesso aos treinos deste aluno foi alterado.'
          : personalList.error === 'unavailable' ? 'Não foi possível atualizar os treinos deste aluno.' : ''}
        onRetryWorkouts={personalList.retry}
        feedbacks={recentFeedbacks}
        loadingFeedbacks={feedbacksPending}
        feedbacksError={Boolean(feedbacksError)}
        onAssistant={handleAssistantPrompt}
      />
    );
  }

  return (
    <PageShell
      title="Treinos"
      description="Organize treinos por aluno, objetivo e periodo."
      breadcrumbs={adminQuery ? [adminStudentBreadcrumb(userId)] : undefined}
      actions={[{ label: 'Criar treino', href: '/workout/create' + adminQuery }]}
    >
      {hasAdminScope ? (
        <Link href="/workouts" className="button secondary" onClick={() => setUserId('')}>Trocar aluno</Link>
      ) : <UserScopePicker />}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <Link href="/workout/categories" className="card">
          <h3>Biblioteca de exercícios</h3>
          <p className="subtle">Busque exercícios e consulte vídeos de demonstração.</p>
        </Link>
        {role === 'admin' && (
          <Link href="/workout/templates" className="card">
            <h3>Modelos de treino</h3>
            <p className="subtle">Escolha uma base editável para criar um treino.</p>
          </Link>
        )}
        <Link href={'/workout/archived' + adminQuery} className="card">
          <h3>Treinos arquivados</h3>
          <p className="subtle" style={{ marginTop: 8 }}>Historico completo de ciclos.</p>
        </Link>
        <Link href={'/workout/aerobico' + adminQuery} className="card">
          <h3>Aerobico</h3>
          <p className="subtle" style={{ marginTop: 8 }}>Planos cardio e resistencia.</p>
        </Link>
        <Link href={'/start-workout' + adminQuery} className="card">
          <h3>Iniciar treino</h3>
          <p className="subtle" style={{ marginTop: 8 }}>Checklist e timer do treino atual.</p>
        </Link>
      </div>

      <div className="card" style={{ marginTop: 24 }}>
        <h3>Treinos gerais</h3>
        <DataTable
          rows={publicWorkouts}
          emptyMessage={loadingPublicWorkouts ? 'Buscando treinos gerais…' : publicWorkoutsError ? 'Treinos gerais indisponíveis.' : 'Nenhum treino geral encontrado.'}
          columns={[
            {
              key: 'nomeDoTreino',
              label: 'Treino',
              render: (row) => (
                <Link href={`/workout/${encodeURIComponent(row.id)}`}>{row.nomeDoTreino ?? row.nome ?? '-'}</Link>
              ),
            },
            { key: 'uid', label: 'Criador' },
            { key: 'createdAt', label: 'Criado em', render: (row) => formatDate(row.createdAt) },
          ]}
        />
      </div>

      <div className="card" style={{ marginTop: 24 }}>
        <h3>Treinos do usuário</h3>
        {userId ? (
          <DataTable
            rows={userWorkouts}
            columns={[
              {
                key: 'nomeDoTreino',
                label: 'Treino',
                render: (row) => (
                  <Link href={`/workout/${encodeURIComponent(row.id)}?studentId=${encodeURIComponent(userId)}`}>{row.nomeDoTreino ?? row.nome ?? '-'}</Link>
                ),
              },
              { key: 'updatedAt', label: 'Atualizado', render: (row) => formatDate(row.updatedAt) },
            ]}
            emptyMessage={loadingUserWorkouts ? 'Buscando treinos do usuário…' : userWorkoutsError ? 'Não foi possível consultar os treinos deste usuário.' : 'Nenhum treino encontrado para este usuário.'}
          />
        ) : (
          <p className="subtle">Informe um UID para ver os treinos do usuário.</p>
        )}
      </div>
    </PageShell>
  );
}
