'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import { formatDate, useUserScope } from '@/lib/firestoreHooks';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { fetchEvaluations, getEvaluationStatusLabel, getEvaluationTypeLabel } from '@/lib/services/evaluations';
import { refreshUserWorkoutsNow } from '@/lib/services/workouts';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import { getCachedUserWorkouts, invalidateUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';
import type { PhysicalEvaluation, OnlineEvaluation, PhysicalTestEvaluation } from '@/lib/types/evaluation';
import type { UserWorkout } from '@/lib/types/workout';
import styles from './page.module.css';

const accessDenied = (message?: string | null) =>
  Boolean(message && /permission|permissão|insufficient|acesso negado/i.test(message));

function useRecords(ownerUid: string, targetUid: string, includeWorkouts: boolean) {
  const [loadedTarget, setLoadedTarget] = useState('');
  const [workouts, setWorkouts] = useState<UserWorkout[]>([]);
  const [evaluations, setEvaluations] = useState<PhysicalEvaluation[]>([]);
  const [workoutLoading, setWorkoutLoading] = useState(false);
  const [evaluationLoading, setEvaluationLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ownerUid || !targetUid) {
      setLoadedTarget('');
      setWorkouts([]);
      setEvaluations([]);
      setWorkoutLoading(false);
      setEvaluationLoading(false);
      setError('');
      return;
    }
    let active = true;
    const cachedWorkouts = includeWorkouts ? getCachedUserWorkouts(ownerUid, targetUid, false) : null;
    const cachedEvaluations = getCachedMemoryList<PhysicalEvaluation>(ownerUid, `evaluations:${targetUid}`);
    setLoadedTarget(targetUid);
    setWorkouts(cachedWorkouts?.items || []);
    setEvaluations(cachedEvaluations || []);
    setWorkoutLoading(includeWorkouts && !cachedWorkouts);
    setEvaluationLoading(!cachedEvaluations);
    setError('');
    const unsubscribe = includeWorkouts
      ? subscribeUserWorkouts(ownerUid, targetUid, false, (items) => { if (active) setWorkouts(items); })
      : () => {};
    const addError = (message: string) => setError((previous) => previous ? `${previous} ${message}` : message);
    if (includeWorkouts) {
      void refreshUserWorkoutsNow(targetUid, false).then((result) => {
        if (!active) return;
        if (result.data) setWorkouts(result.data);
        if (result.error) {
          if (accessDenied(result.error)) {
            invalidateUserWorkouts(ownerUid, targetUid);
            setWorkouts([]);
          }
          addError(result.error);
        }
      }).catch(() => {
        if (active) addError('Não foi possível atualizar os treinos.');
      }).finally(() => { if (active) setWorkoutLoading(false); });
    }
    void fetchEvaluations(targetUid).then((result) => {
      if (!active) return;
      if (result.data) {
        setEvaluations(result.data);
        rememberMemoryList(ownerUid, `evaluations:${targetUid}`, result.data);
      }
      if (result.error) {
        if (accessDenied(result.error)) {
          forgetMemoryList(ownerUid, `evaluations:${targetUid}`);
          setEvaluations([]);
        }
        addError(result.error);
      }
    }).catch(() => {
      if (active) addError('Não foi possível atualizar as avaliações.');
    }).finally(() => { if (active) setEvaluationLoading(false); });
    return () => { active = false; unsubscribe(); };
  }, [ownerUid, targetUid, includeWorkouts]);

  return loadedTarget === targetUid
    ? { workouts, evaluations, workoutLoading, evaluationLoading, error }
    : { workouts: [] as UserWorkout[], evaluations: [] as PhysicalEvaluation[], workoutLoading: Boolean(targetUid && includeWorkouts), evaluationLoading: Boolean(targetUid), error: '' };
}

function measurement(evaluation: PhysicalEvaluation): number | null {
  if (evaluation.status !== 'concluida') return null;
  const value = evaluation.type === 'online'
    ? (evaluation as OnlineEvaluation).peso
    : evaluation.type === 'fisica'
      ? (evaluation as PhysicalTestEvaluation).composicaoCorporal?.peso
      : undefined;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

const weightFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const weightChangeFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });

function WeightHistory({
  evaluations,
  targetUid,
  student = false,
}: {
  evaluations: PhysicalEvaluation[];
  targetUid: string;
  student?: boolean;
}) {
  const points = evaluations
    .map((item) => ({ item, value: measurement(item) }))
    .filter((point): point is { item: PhysicalEvaluation; value: number } =>
      point.value !== null && Number.isFinite(point.item.date.getTime()))
    .sort((a, b) => a.item.date.getTime() - b.item.date.getTime());
  if (!points.length) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const lowest = points.reduce((a, b) => a.value <= b.value ? a : b);
  const highest = points.reduce((a, b) => a.value >= b.value ? a : b);
  // A twofold discrepancy is a data-quality warning. Keep both original measurements available.
  const needsReview = highest.value / lowest.value >= 2;
  const firstDate = formatDate(first.item.date);
  const lastDate = formatDate(last.item.date);
  return (
    <section className={styles.card} aria-labelledby="weight-title">
      <div className={styles.sectionHeading}>
        <div><h2 id="weight-title">Peso nas avaliações</h2><p>Registros de avaliações concluídas</p></div>
      </div>
      {needsReview ? (
        <>
          <p className={styles.weightNotice}>
            <strong>Medidas para conferir</strong>
            A diferença entre estes registros impede o cálculo da variação.
          </p>
          <div className={styles.list}>
            {[lowest, highest].map(({ item, value }) => (
              <Link
                className={styles.listItem}
                key={`${item.type}-${item.id}`}
                href={`/evaluations/${encodeURIComponent(item.id)}?type=${item.type}${student ? '' : `&studentId=${encodeURIComponent(targetUid)}`}`}
              >
                <span><strong>{weightFormat.format(value)} kg</strong><small>{formatDate(item.date)}</small></span>
                <span className={styles.listMeta}>Ver avaliação</span>
              </Link>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className={styles.weightValue}>{weightFormat.format(last.value)} kg</div>
          <p className={styles.detail}>Último registro em {lastDate}</p>
          {firstDate !== lastDate ? (
            <dl className={styles.weightComparison}>
              <div><dt>Primeiro registro</dt><dd>{weightFormat.format(first.value)} kg</dd><small>{firstDate}</small></div>
              <div><dt>Variação no período</dt><dd>{weightChangeFormat.format(last.value - first.value)} kg</dd></div>
            </dl>
          ) : <p className={styles.detail}>A variação aparece quando houver medidas em datas diferentes.</p>}
        </>
      )}
    </section>
  );
}

function EvaluationList({ evaluations, targetUid, student, loading }: { evaluations: PhysicalEvaluation[]; targetUid: string; student: boolean; loading: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const sorted = [...evaluations].sort((a, b) => b.date.getTime() - a.date.getTime());
  const visible = showAll ? sorted : sorted.slice(0, 4);
  return (
    <section className={styles.card} aria-labelledby="evaluations-title">
      <div className={styles.sectionHeading}>
        <div><h2 id="evaluations-title">Avaliações</h2><p>Datas e situação de cada avaliação</p></div>
        {sorted.length > 4 && <button type="button" className={styles.textButton} onClick={() => setShowAll(!showAll)}>{showAll ? 'Ver menos' : `Ver todas (${sorted.length})`}</button>}
      </div>
      {visible.length ? <div className={styles.list}>{visible.map((item) => (
        <Link key={`${item.type}-${item.id}`} className={styles.listItem} href={`/evaluations/${item.id}?type=${item.type}${student ? '' : `&studentId=${encodeURIComponent(targetUid)}`}`}>
          <span><strong>{getEvaluationTypeLabel(item.type)}</strong><small>{formatDate(item.date)}</small></span>
          <span className={styles.status}>{getEvaluationStatusLabel(item.status)}</span>
        </Link>
      ))}</div> : <div className={styles.empty}>
        <p>{loading ? 'Buscando avaliações…' : 'Ainda não há avaliações registradas.'}</p>
        {!loading && (student
          ? <Link href="/chat" className={styles.textButton}>Conversar com personal</Link>
          : <Link href={`/students/${encodeURIComponent(targetUid)}`} className={styles.textButton}>Abrir ficha do aluno</Link>)}
      </div>}
    </section>
  );
}

function StudentProgress() {
  const router = useRouter();
  const { user } = useAuth();
  const { treinos, loading: dashboardLoading, hasLoadedOnce, error: dashboardError, refresh } = useDashboardData();
  const waitingForDashboard = dashboardLoading && !hasLoadedOnce;
  const workoutsUnavailable = !hasLoadedOnce && Boolean(dashboardError);
  const { evaluations, evaluationLoading, error } = useRecords(user?.uid || '', user?.uid || '', false);
  const practiced = treinos.filter((item) => item.lastCompletedAt);
  const lastSession = practiced.reduce<Date | null>((latest, item) => {
    const date = item.lastCompletedAt;
    return date && (!latest || date > latest) ? date : latest;
  }, null);
  const sorted = [...treinos].sort((a, b) => {
    const aDate = a.lastCompletedAt || a.dataCriacao;
    const bDate = b.lastCompletedAt || b.dataCriacao;
    return (bDate?.getTime() || 0) - (aDate?.getTime() || 0);
  });
  return <section className={`${styles.progress} student-progress`}>
    <header className={styles.studentHeader}>
      <button type="button" className={styles.back} onClick={() => router.back()} aria-label="Voltar">‹</button>
      <div><h1>Meu progresso</h1><p>Treinos praticados e avaliações</p></div>
    </header>
    {(error || dashboardError) && <p role="alert" className={styles.error}>{error || dashboardError}</p>}
    <div className={styles.summary}>
      <div><strong>{waitingForDashboard || workoutsUnavailable ? '—' : treinos.length}</strong><span>rotinas disponíveis</span></div>
      <div><strong>{waitingForDashboard || workoutsUnavailable ? '—' : practiced.length}</strong><span>rotinas já praticadas</span></div>
      <div><strong>{lastSession ? formatDate(lastSession) : '—'}</strong><span>última execução registrada</span></div>
    </div>
    <div className={styles.grid}>
      <section className={styles.card} aria-labelledby="workouts-title">
        <div className={styles.sectionHeading}><div><h2 id="workouts-title">Meus treinos</h2><p>Abra uma rotina para ver os exercícios</p></div><Link className={styles.textButton} href="/workouts">Ver todos</Link></div>
        {sorted.length ? <div className={styles.list}>{sorted.slice(0, 5).map((item) => <Link className={styles.listItem} key={item.id} href={`/workout/${item.id}`}>
          <span><strong>{item.nome || 'Treino'}</strong><small>{item.exercicios || 0} exercícios</small></span>
          <span className={styles.listMeta}>{item.lastCompletedAt ? <>Praticado<small>{formatDate(item.lastCompletedAt)}</small></> : 'Sem execução registrada'}</span>
        </Link>)}</div> : (
          <div className={styles.empty}>
            {workoutsUnavailable ? (
              <button type="button" className={styles.textButton} onClick={() => void refresh()}>Tentar atualizar treinos</button>
            ) : (
              <>
                <p>{waitingForDashboard ? 'Buscando treinos…' : 'Ainda não há treinos disponíveis.'}</p>
                {!waitingForDashboard && <Link href="/chat" className={styles.textButton}>Falar com personal</Link>}
              </>
            )}
          </div>
        )}
      </section>
      <EvaluationList evaluations={evaluations} targetUid={user?.uid || ''} student loading={evaluationLoading} />
      <WeightHistory evaluations={evaluations} targetUid={user?.uid || ''} student />
    </div>
  </section>;
}

function PersonalProgress() {
  const { user, role } = useAuth();
  const { userId: adminUserId } = useUserScope();
  const { alunos, loading: rosterLoading, hasLoadedOnce, error: rosterError } = useDashboardData();
  const [requestedId, setRequestedId] = useState('');
  const [urlReady, setUrlReady] = useState(false);
  useEffect(() => {
    setRequestedId(new URLSearchParams(window.location.search).get('studentId') || '');
    setUrlReady(true);
  }, []);
  const selected = role === 'admin' || !urlReady ? null : alunos.find((item) => item.uid === requestedId || item.id === requestedId) || alunos[0];
  const targetUid = role === 'admin' ? adminUserId : selected?.uid || '';
  const { workouts, evaluations, workoutLoading, evaluationLoading, error } = useRecords(user?.uid || '', targetUid, true);
  const waitingForRecords = workoutLoading && !workouts.length;
  const practiced = workouts.filter((item) => item.lastCompletedAt);
  const lastSession = practiced.reduce<Date | null>((latest, item) => {
    const date = item.lastCompletedAt;
    return date && (!latest || date > latest) ? date : latest;
  }, null);
  const sorted = [...workouts].sort((a, b) => {
    const aDate = a.lastCompletedAt || a.updatedAt || a.createdAt;
    const bDate = b.lastCompletedAt || b.updatedAt || b.createdAt;
    return (bDate?.getTime() || 0) - (aDate?.getTime() || 0);
  });
  const [showAll, setShowAll] = useState(false);
  return <PageShell title="Progresso" description="Treinos praticados, avaliações e medidas do aluno.">
    <div className={styles.progress}>
      <section className={styles.selectorCard}>
        <div><h2>Aluno acompanhado</h2><p>Escolha um aluno para ver os dados dele.</p></div>
        {role === 'admin' ? <UserScopePicker /> : <label className={styles.selectLabel}>Aluno
          <select value={selected?.uid || ''} onChange={(event) => {
            setRequestedId(event.target.value);
            window.history.replaceState(null, '', `/progress?studentId=${encodeURIComponent(event.target.value)}`);
          }} disabled={!alunos.length}>
            {!alunos.length && <option value="">{rosterLoading && !hasLoadedOnce ? 'Buscando alunos…' : 'Nenhum aluno vinculado'}</option>}
            {alunos.map((item) => <option key={item.uid} value={item.uid}>{item.nome || item.email || 'Aluno'}</option>)}
          </select>
        </label>}
      </section>
      {rosterError && <p role="alert" className={styles.error}>{rosterError}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {!targetUid ? <div className={styles.emptyCard}>{!urlReady || (rosterLoading && !hasLoadedOnce) ? 'Buscando alunos vinculados…' : 'Nenhum aluno selecionado. Vincule ou selecione um aluno para acompanhar o progresso.'}</div> : <>
        <div className={styles.summary}>
          <div><strong>{waitingForRecords ? '—' : workouts.length}</strong><span>rotinas ativas</span></div>
          <div><strong>{waitingForRecords ? '—' : practiced.length}</strong><span>rotinas com execução registrada</span></div>
          <div><strong>{lastSession ? formatDate(lastSession) : '—'}</strong><span>última execução registrada</span></div>
        </div>
        <div className={styles.grid}>
          <section className={styles.card} aria-labelledby="workouts-title">
            <div className={styles.sectionHeading}><div><h2 id="workouts-title">Treinos de {selected?.nome || 'aluno'}</h2><p>Rotinas ativas e último uso registrado</p></div><div className={styles.actions}><Link href={`/workouts?studentId=${encodeURIComponent(targetUid)}`} className={styles.textButton}>Gerenciar</Link>{sorted.length > 4 && <button type="button" className={styles.textButton} onClick={() => setShowAll(!showAll)}>{showAll ? 'Ver menos' : 'Ver todos'}</button>}</div></div>
            {sorted.length ? <div className={styles.list}>{(showAll ? sorted : sorted.slice(0, 4)).map((item) => <Link className={styles.listItem} key={item.id} href={`/workout/${item.id}?studentId=${encodeURIComponent(targetUid)}`}><span><strong>{item.nomeDoTreino || 'Treino'}</strong><small>{item.treino?.length || 0} exercícios</small></span><span className={styles.listMeta}>{item.lastCompletedAt ? <>Praticado<small>{formatDate(item.lastCompletedAt)}</small></> : 'Sem execução registrada'}</span></Link>)}</div> : <div className={styles.empty}><p>{workoutLoading ? 'Buscando treinos…' : 'Nenhum treino ativo para este aluno.'}</p>{!workoutLoading && <Link href={`/workout/create?studentId=${encodeURIComponent(targetUid)}`} className={styles.textButton}>Criar treino</Link>}</div>}
          </section>
          <EvaluationList evaluations={evaluations} targetUid={targetUid} student={false} loading={evaluationLoading} />
          <WeightHistory evaluations={evaluations} targetUid={targetUid} />
        </div>
      </>}
    </div>
  </PageShell>;
}

export default function ProgressPage() {
  const { role } = useAuth();
  return role === 'aluno' ? <StudentProgress /> : <PersonalProgress />;
}
