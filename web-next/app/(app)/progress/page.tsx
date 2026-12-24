'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import { formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { getEvaluationStatusLabel, getEvaluationTypeLabel, listenToEvaluationHistory } from '@/lib/services/evaluations';
import { mapAssignedWorkout } from '@/lib/services/workouts';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import { getCachedUserWorkouts, invalidateUserWorkouts } from '@/lib/userWorkoutsCache';
import type { PhysicalEvaluation, OnlineEvaluation, PhysicalTestEvaluation } from '@/lib/types/evaluation';
import type { UserWorkout } from '@/lib/types/workout';
import styles from './page.module.css';
import { latestWorkoutExecution } from '@/lib/workoutExecution';
import { adminStudentBreadcrumb, readAdminStudentId } from '@/lib/adminStudentScope';

const activityTime = (item: UserWorkout) =>
  Math.max(item.lastSessionAt?.getTime() || 0, (item.lastCompletedAt || item.updatedAt || item.createdAt || item.data)?.getTime() || 0);

function useProgressWorkouts(ownerUid: string, targetUid: string) {
  const snapshot = useCollectionData(['users', targetUid, 'createTreinos']);
  const denied = Boolean(snapshot.error && 'code' in snapshot.error &&
    ['permission-denied', 'unauthenticated'].includes(String(snapshot.error.code)));
  const active = !snapshot.hasSnapshot && !denied ? getCachedUserWorkouts(ownerUid, targetUid, false) : null;
  const archived = !snapshot.hasSnapshot && !denied ? getCachedUserWorkouts(ownerUid, targetUid, true) : null;
  const workouts = useMemo(() => snapshot.hasSnapshot
    ? snapshot.data.map((item) => mapAssignedWorkout(item.id, item))
    : [...new Map([...(archived?.items || []), ...(active?.items || [])].map((item) => [item.id, item])).values()],
  [snapshot.hasSnapshot, snapshot.data, active, archived]);

  useEffect(() => {
    if (denied) invalidateUserWorkouts(ownerUid, targetUid);
  }, [denied, ownerUid, targetUid]);

  return {
    workouts,
    activeKnown: snapshot.hasSnapshot || Boolean(active),
    historyKnown: snapshot.hasSnapshot || Boolean(active && archived),
    loading: snapshot.loading,
    error: Boolean(snapshot.error),
    refresh: snapshot.refresh,
  };
}

type EvaluationState = { scope: string; rows: PhysicalEvaluation[] | null; failed: boolean };

function useProgressEvaluations(ownerUid: string, targetUid: string) {
  const scope = `evaluations:${targetUid}`;
  const key = JSON.stringify([ownerUid, targetUid]);
  const [result, setResult] = useState<EvaluationState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setAttempt((value) => value + 1);
  const current = result?.scope === key ? result : null;
  const rows = current ? current.rows : getCachedMemoryList<PhysicalEvaluation>(ownerUid, scope);

  useEffect(() => {
    if (!ownerUid || !targetUid) return;
    let previous = getCachedMemoryList<PhysicalEvaluation>(ownerUid, scope);
    setResult({ scope: key, rows: previous, failed: false });
    const unsubscribe = listenToEvaluationHistory(targetUid, (next) => {
      previous = next;
      rememberMemoryList(ownerUid, scope, next);
      setResult({ scope: key, rows: next, failed: false });
    }, (error) => {
      const code = (error as { code?: string })?.code;
      const denied = code === 'permission-denied' || code === 'unauthenticated';
      if (denied) forgetMemoryList(ownerUid, scope);
      setResult({ scope: key, rows: denied ? null : previous, failed: true });
    });
    const reconnect = () => setAttempt((value) => value + 1);
    window.addEventListener('online', reconnect);
    return () => {
      unsubscribe();
      window.removeEventListener('online', reconnect);
    };
  }, [ownerUid, targetUid, key, scope, attempt]);

  return { rows: rows || [], loading: rows === null && !current?.failed, error: Boolean(current?.failed), refresh };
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

function progressDetailHref(path: string, id: string, studentId: string, type?: PhysicalEvaluation['type']) {
  const query = new URLSearchParams({ origem: 'progresso' });
  if (studentId) query.set('studentId', studentId);
  if (type) query.set('type', type);
  return `${path}/${encodeURIComponent(id)}?${query}`;
}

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
                href={progressDetailHref('/evaluations', item.id, student ? '' : targetUid, item.type)}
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

function ProgressError({ children, retry }: { children: React.ReactNode; retry: () => void }) {
  return (
    <div className={styles.error} role="status">
      <p>{children}</p>
      <button type="button" className={styles.textButton} onClick={retry}>Tentar novamente</button>
    </div>
  );
}

function EvaluationList({
  records, targetUid, student, admin,
}: {
  records: ReturnType<typeof useProgressEvaluations>;
  targetUid: string;
  student: boolean;
  admin: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const sorted = [...records.rows].sort((a, b) => b.date.getTime() - a.date.getTime());
  const visible = showAll ? sorted : sorted.slice(0, 4);
  const profileHref = `${admin ? '/admin/student/' : '/students/'}${encodeURIComponent(targetUid)}`;
  return (
    <section className={styles.card} aria-labelledby="evaluations-title">
      <div className={styles.sectionHeading}>
        <h2 id="evaluations-title">Avaliações</h2>
        {sorted.length > 4 && (
          <button type="button" className={styles.textButton} onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Ver menos' : `Ver todas (${sorted.length})`}
          </button>
        )}
      </div>
      {records.error && <ProgressError retry={records.refresh}>Não foi possível atualizar as avaliações.</ProgressError>}
      {visible.length > 0 ? (
        <div className={styles.list}>
          {visible.map((item) => (
            <Link key={`${item.type}-${item.id}`} className={styles.listItem} href={progressDetailHref('/evaluations', item.id, student ? '' : targetUid, item.type)}>
              <span><strong>{getEvaluationTypeLabel(item.type)}</strong><small>{formatDate(item.date)}</small></span>
              <span className={styles.status}>{getEvaluationStatusLabel(item.status)}</span>
            </Link>
          ))}
        </div>
      ) : !records.error && (
        <div className={styles.empty}>
          {records.loading ? <p role="status">Buscando avaliações…</p> : (
            <>
              <p>Ainda não há avaliações registradas.</p>
              <Link href={student ? '/chat' : profileHref} className={styles.textButton}>
                {student ? 'Conversar com personal' : 'Abrir ficha do aluno'}
              </Link>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function WorkoutRows({
  items, targetUid, student,
}: {
  items: UserWorkout[];
  targetUid: string;
  student: boolean;
}) {
  return (
    <div className={styles.list}>
      {items.map((item) => (
        <Link className={styles.listItem} key={item.id} href={progressDetailHref('/workout', item.id, student ? '' : targetUid)}>
          <span>
            <strong>{item.nomeDoTreino}</strong>
            <small>{item.treino.length} exercícios</small>
          </span>
        </Link>
      ))}
    </div>
  );
}

function ProgressDetails({ ownerUid, targetUid, student = false, admin = false }: {
  ownerUid: string;
  targetUid: string;
  student?: boolean;
  admin?: boolean;
}) {
  const records = useProgressWorkouts(ownerUid, targetUid);
  const evaluations = useProgressEvaluations(ownerUid, targetUid);
  const [showHistory, setShowHistory] = useState(false);
  const workoutQuery = student ? '' : `?studentId=${encodeURIComponent(targetUid)}`;
  const active = records.workouts.filter((item) => !item.arquivos).sort((a, b) => activityTime(b) - activityTime(a));
  const practiced = records.workouts.flatMap((workout) => {
    const execution = latestWorkoutExecution(workout);
    return execution ? [{ workout, ...execution }] : [];
  }).sort((a, b) => b.date.getTime() - a.date.getTime());
  const lastSession = practiced[0]?.date;

  return (
    <>
      {records.error && <ProgressError retry={records.refresh}>Não foi possível atualizar os treinos.</ProgressError>}
      <div className={styles.summary}>
        <div><strong>{records.activeKnown ? active.length : '—'}</strong><span>rotinas ativas</span></div>
        <div><strong>{records.historyKnown ? practiced.length : '—'}</strong><span>rotinas já praticadas</span></div>
        <div><strong>{lastSession ? formatDate(lastSession) : '—'}</strong><span>última execução registrada</span></div>
      </div>
      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="progress-history-title">
          <div className={styles.sectionHeading}>
            <div><h2 id="progress-history-title">Histórico de treinos</h2><p>Última execução de cada rotina</p></div>
            {practiced.length > 5 && (
              <button type="button" className={styles.textButton} onClick={() => setShowHistory(!showHistory)}>
                {showHistory ? 'Ver menos' : `Ver todos (${practiced.length})`}
              </button>
            )}
          </div>
          {practiced.length > 0 ? (
            <div className={styles.list}>
              {(showHistory ? practiced : practiced.slice(0, 5)).map(({ workout, date, label }) => (
                <Link className={styles.listItem} key={workout.id} href={`/workout/${encodeURIComponent(workout.id)}${workoutQuery}`}>
                  <span>
                    <strong>{workout.nomeDoTreino}</strong>
                    <small>{label}{workout.arquivos ? ' · Arquivado' : ''}</small>
                  </span>
                  <time className={styles.listMeta} dateTime={date.toISOString()}>{formatDate(date)}</time>
                </Link>
              ))}
            </div>
          ) : records.historyKnown ? (
            <p className={styles.empty}>Nenhuma execução registrada.</p>
          ) : records.loading && <p className={styles.empty} role="status">Buscando o histórico…</p>}
        </section>
        <section className={styles.card} aria-labelledby="workouts-title">
          <div className={styles.sectionHeading}>
            <h2 id="workouts-title">Treinos ativos</h2>
            <Link className={styles.textButton} href={`/workouts${workoutQuery}`}>{student ? 'Ver todos' : 'Gerenciar'}</Link>
          </div>
          {active.length > 0 ? (
            <WorkoutRows items={active.slice(0, 5)} targetUid={targetUid} student={student} />
          ) : records.activeKnown ? (
            <div className={styles.empty}>
              <p>Nenhum treino ativo.</p>
              <Link className={styles.textButton} href={student ? '/chat' : `/workout/create${workoutQuery}`}>
                {student ? 'Falar com personal' : 'Criar treino'}
              </Link>
            </div>
          ) : records.loading && <p className={styles.empty} role="status">Buscando treinos…</p>}
        </section>
        <EvaluationList records={evaluations} targetUid={targetUid} student={student} admin={admin} />
        <WeightHistory evaluations={evaluations.rows} targetUid={targetUid} student={student} />
      </div>
    </>
  );
}

function StudentProgress({ userId }: { userId: string }) {
  const router = useRouter();
  return (
    <section className={`${styles.progress} student-progress`}>
      <header className={styles.studentHeader}>
        <button type="button" className={styles.back} onClick={() => router.back()} aria-label="Voltar">‹</button>
        <h1>Meu progresso</h1>
      </header>
      <ProgressDetails key={userId} ownerUid={userId} targetUid={userId} student />
    </section>
  );
}

function PersonalProgress({ userId, admin }: { userId: string; admin: boolean }) {
  const { userId: adminUserId, setUserId: setAdminUserId } = useUserScope();
  const { alunos, loading: rosterLoading, hasLoadedOnce, error: rosterError, refresh } = useDashboardData();
  const params = useSearchParams();
  const explicitId = params.get('studentId');
  const requestedId = readAdminStudentId(explicitId);
  const hasAdminScope = admin && explicitId !== null;
  const selected = requestedId
    ? alunos.find((item) => item.uid === requestedId || item.id === requestedId)
    : alunos.find((item) => item.vinculoDireto !== false) || alunos[0];
  const pendingStudentLink = !admin && selected?.vinculoDireto === false;
  const targetUid = admin ? hasAdminScope ? requestedId : readAdminStudentId(adminUserId)
    : pendingStudentLink ? '' : selected?.uid || '';
  const loadingRoster = rosterLoading && !hasLoadedOnce;
  const profileBreadcrumbs = hasAdminScope && targetUid ? [adminStudentBreadcrumb(targetUid)]
    : !admin && targetUid ? [{ label: 'Ficha do aluno', href: `/students/${encodeURIComponent(targetUid)}` }] : undefined;

  return (
    <PageShell title="Progresso" breadcrumbs={profileBreadcrumbs}>
      <div className={styles.progress}>
        {hasAdminScope ? (
          <Link href="/progress" className="button secondary" onClick={() => setAdminUserId('')}>Trocar aluno</Link>
        ) : admin ? <UserScopePicker /> : (
          <section className={styles.selectorCard}>
              <div className={styles.selectLabel}>
                <label htmlFor="progress-student">Aluno</label>
                <select id="progress-student" value={selected?.uid || ''} onChange={(event) => {
                  window.history.replaceState(null, '', `/progress?studentId=${encodeURIComponent(event.target.value)}`);
                }} disabled={!alunos.length}>
                  {!selected && <option value="" disabled>{loadingRoster ? 'Buscando alunos…' : 'Selecione um aluno'}</option>}
                  {alunos.map((item) => <option key={item.uid} value={item.uid}>{item.nome || item.email || 'Aluno'}{item.vinculoDireto === false ? ' (vínculo a confirmar)' : ''}</option>)}
                </select>
              </div>
              {pendingStudentLink && (
                <div>
                  <p role="status">O aluno precisa confirmar o vínculo antes de consultar o progresso.</p>
                  <Link href="/students#convite" className="button secondary">Abrir convite em Alunos</Link>
                </div>
              )}
              {!selected && !loadingRoster && !rosterError && <p>{requestedId ? 'Esse cadastro não está entre os seus alunos vinculados.' : 'Nenhum aluno vinculado.'}</p>}
          </section>
        )}
        {!admin && rosterError && <ProgressError retry={() => void refresh()}>Não foi possível atualizar a lista de alunos.</ProgressError>}
        {targetUid && <ProgressDetails key={JSON.stringify([userId, targetUid])} ownerUid={userId} targetUid={targetUid} admin={admin} />}
      </div>
    </PageShell>
  );
}

export default function ProgressPage() {
  const { user, role } = useAuth();
  if (!user?.uid || !role) return null;
  if (role === 'aluno') return <StudentProgress userId={user.uid} />;
  return (
    <Suspense fallback={<PageShell title="Progresso" />}>
      <PersonalProgress key={user.uid} userId={user.uid} admin={role === 'admin'} />
    </Suspense>
  );
}
