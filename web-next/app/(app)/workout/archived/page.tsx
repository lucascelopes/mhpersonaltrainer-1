'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { refreshUserWorkoutsNow } from '@/lib/services/workouts';
import { getCachedUserWorkouts, invalidateUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { useAuth } from '@/lib/auth';
import type { UserWorkout } from '@/lib/types/workout';
import styles from './page.module.css';

type ArchiveState = {
  scope: string;
  rows: UserWorkout[];
  loading: boolean;
  error: boolean;
};

export default function ArchivedWorkoutsPage() {
  return (
    <Suspense fallback={<PageShell title="Treinos arquivados" />}>
      <ArchivedWorkouts />
    </Suspense>
  );
}

function ArchivedWorkouts() {
  const { user, role } = useAuth();
  const { userId: selectedUserId } = useUserScope();
  const viewerId = user?.uid || '';
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const requestedStudent = useSearchParams().get('studentId') || '';
  const roster = usePersonalStudentRoster(isPersonal ? viewerId : '', true);
  const student = requestedStudent
    ? roster.students.find((item) => item.id === requestedStudent || item.uid === requestedStudent)
    : roster.students[0];
  const userId = isPersonal ? student?.id || '' : isAdmin ? selectedUserId : role === 'aluno' ? viewerId : '';
  const scope = viewerId && userId ? JSON.stringify([viewerId, userId]) : '';
  const [state, setState] = useState<ArchiveState | null>(null);
  const [retry, setRetry] = useState(0);
  const cached = scope ? getCachedUserWorkouts(viewerId, userId, true) : null;
  const current = state?.scope === scope ? state : null;
  const rows = current?.rows ?? cached?.items ?? [];
  const loading = Boolean(scope) && (current?.loading ?? !cached);
  const error = current?.error ?? false;

  useEffect(() => {
    if (!scope) return;
    let active = true;
    const previous = getCachedUserWorkouts(viewerId, userId, true);
    setState({ scope, rows: previous?.items || [], loading: !previous, error: false });
    const unsubscribe = subscribeUserWorkouts(viewerId, userId, true, (items) => {
      if (active) setState({ scope, rows: items, loading: false, error: false });
    });
    const fail = (message?: string | null) => {
      if (!active) return;
      const denied = /permission|permissão|insufficient|acesso negado/i.test(message || '');
      if (denied) invalidateUserWorkouts(viewerId, userId);
      const items = !denied && viewerId === userId ? previous?.items : null;
      setState({ scope, rows: items || [], loading: false, error: true });
    };
    void refreshUserWorkoutsNow(userId, true).then((result) => {
      if (!active) return;
      if (result.data) setState({ scope, rows: result.data, loading: false, error: false });
      else fail(result.error);
    }, () => fail());
    const reconnect = () => setRetry((value) => value + 1);
    window.addEventListener('online', reconnect);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', reconnect);
    };
  }, [scope, viewerId, userId, retry]);

  const studentQuery = userId && role !== 'aluno' ? `?studentId=${encodeURIComponent(userId)}` : '';
  const workoutsHref = `/workouts${isPersonal ? studentQuery : ''}`;
  return (
    <PageShell
      title="Treinos arquivados"
      description="Consulte rotinas que foram retiradas da lista de treinos ativos."
      breadcrumbs={[{ label: 'Treinos', href: workoutsHref }]}
    >
      <UserScopePicker />
      {isPersonal && (
        <section className={`card ${styles.selector}`}>
          <label htmlFor="archived-student">Aluno</label>
          <select id="archived-student" value={student?.id || ''} disabled={!roster.students.length}
            onChange={(event) => window.history.replaceState(null, '', `/workout/archived?studentId=${encodeURIComponent(event.target.value)}`)}>
            {!student && <option value="" disabled>{roster.loading ? 'Buscando alunos…' : 'Selecione um aluno'}</option>}
            {roster.students.map((item) => <option key={item.id} value={item.id}>{item.nome || item.email || 'Aluno'}</option>)}
          </select>
          {!student && !roster.error && !roster.loading && (
            <p className="subtle">{requestedStudent ? 'Esse cadastro não está entre seus alunos vinculados.' : 'Nenhum aluno vinculado disponível.'}</p>
          )}
          {roster.error && (
            <div role="status">
              <p>{roster.error}</p>
              <button type="button" className="button secondary" onClick={roster.retry}>Atualizar alunos</button>
            </div>
          )}
        </section>
      )}
      {isAdmin && !scope && <p className="card subtle">Selecione um cadastro para consultar os treinos arquivados.</p>}
      <div className={styles.content}>
        {loading && !rows.length && <p className="subtle" role="status">Buscando treinos arquivados…</p>}
        {error && (
          <div role="status">
            <p className="subtle">Não foi possível atualizar os treinos arquivados.</p>
            <button type="button" className="button secondary" onClick={() => setRetry((value) => value + 1)}>
              Tentar novamente
            </button>
          </div>
        )}
        {scope && !loading && !error && !rows.length && (
          <div className={`card ${styles.empty}`}>
            <h2>Nenhum treino arquivado</h2>
            <Link className="button secondary" href={workoutsHref}>Ver treinos ativos</Link>
          </div>
        )}
        {rows.length > 0 && (
          <ul className={styles.list} aria-label="Treinos arquivados">
            {rows.map((row) => (
              <li key={row.id}>
                <Link className={`card ${styles.workout}`} href={`/workout/${encodeURIComponent(row.id)}${studentQuery}`}>
                  <strong>{row.nomeDoTreino || 'Treino'}</strong>
                  <small>{row.treino.length} {row.treino.length === 1 ? 'exercício' : 'exercícios'}
                    {row.updatedAt && ` · Atualizado em ${formatDate(row.updatedAt)}`}</small>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}
