'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { useAssignedWorkoutList } from '@/lib/hooks/useAssignedWorkoutList';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { useAuth } from '@/lib/auth';
import { readAdminStudentId } from '@/lib/adminStudentScope';
import styles from './page.module.css';

export default function ArchivedWorkoutsPage() {
  return (
    <Suspense fallback={<PageShell title="Treinos arquivados" />}>
      <ArchivedWorkouts />
    </Suspense>
  );
}

function ArchivedWorkouts() {
  const { user, role } = useAuth();
  const { userId: selectedUserId, setUserId } = useUserScope();
  const viewerId = user?.uid || '';
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const requestedStudent = useSearchParams().get('studentId');
  const hasAdminScope = isAdmin && requestedStudent !== null;
  const roster = usePersonalStudentRoster(isPersonal ? viewerId : '');
  const student = requestedStudent
    ? roster.students.find((item) => item.id === requestedStudent || item.uid === requestedStudent)
    : roster.students.find((item) => item.vinculoDireto === true) || roster.students[0];
  const pendingStudentLink = student?.vinculoDireto === false;
  const userId = isPersonal ? student?.vinculoDireto === true ? student.id : ''
    : hasAdminScope ? readAdminStudentId(requestedStudent)
    : isAdmin ? selectedUserId : role === 'aluno' ? viewerId : '';
  const hasTarget = Boolean(viewerId && userId);
  const { workouts: rows, loading, error, offline, retry } = useAssignedWorkoutList(viewerId, userId, true);

  const studentQuery = userId && role !== 'aluno' ? `?studentId=${encodeURIComponent(userId)}` : '';
  const workoutsHref = '/workouts' + (isPersonal && student ? `?studentId=${encodeURIComponent(student.id)}` : hasAdminScope ? studentQuery : '');
  return (
    <PageShell
      title="Treinos arquivados"
      description="Consulte rotinas que foram retiradas da lista de treinos ativos."
      breadcrumbs={[{ label: 'Treinos', href: workoutsHref }]}
    >
      {hasAdminScope ? (
        <Link href="/workout/archived" className="button secondary" onClick={() => setUserId('')}>Trocar aluno</Link>
      ) : <UserScopePicker />}
      {isPersonal && (
        <section className={`card ${styles.selector}`}>
          <label htmlFor="archived-student">Aluno</label>
          <select id="archived-student" value={student?.id || ''} disabled={!roster.students.length}
            onChange={(event) => window.history.replaceState(null, '', `/workout/archived?studentId=${encodeURIComponent(event.target.value)}`)}>
            {!student && <option value="" disabled>{roster.loading ? 'Buscando alunos…' : 'Selecione um aluno'}</option>}
            {roster.students.map((item) => <option key={item.id} value={item.id}>{item.nome || item.email || 'Aluno'}{item.vinculoDireto === false ? ' (vínculo a confirmar)' : ''}</option>)}
          </select>
          {!student && !roster.error && !roster.loading && (
            <p className="subtle">{requestedStudent ? 'Esse cadastro não está entre seus alunos vinculados.' : 'Nenhum aluno vinculado disponível.'}</p>
          )}
          {pendingStudentLink && (
            <div>
              <p role="status">O aluno precisa confirmar o vínculo antes de consultar os treinos arquivados.</p>
              <Link className="button secondary" href="/students#convite">Abrir convite em Alunos</Link>
              <button type="button" className="button secondary" onClick={roster.retry}>Atualizar vínculo</button>
            </div>
          )}
          {roster.error && (
            <div role="status">
              <p>{roster.error}</p>
              <button type="button" className="button secondary" onClick={roster.retry}>Atualizar alunos</button>
            </div>
          )}
        </section>
      )}
      {isAdmin && !hasTarget && <p className="card subtle">Selecione um cadastro para consultar os treinos arquivados.</p>}
      <div className={styles.content}>
        {offline && (
          <p className="subtle" role="status">
            {rows.length ? 'Sem conexão. Mostrando os treinos disponíveis nesta aba.' : 'Conecte-se para atualizar os treinos arquivados.'}
          </p>
        )}
        {loading && !offline && <p className="subtle" role="status">Buscando treinos arquivados…</p>}
        {error && !offline && (
          <div role="status">
            <p className="subtle">{error === 'access' ? 'Seu acesso aos treinos arquivados foi alterado.' : 'Não foi possível atualizar os treinos arquivados.'}</p>
            <button type="button" className="button secondary" onClick={retry}>
              Tentar novamente
            </button>
          </div>
        )}
        {hasTarget && !offline && !loading && !error && !rows.length && (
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
