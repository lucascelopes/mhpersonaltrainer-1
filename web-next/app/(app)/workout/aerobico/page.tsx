'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { listenToAerobicWorkouts } from '@/lib/services/workouts';
import { useAuth } from '@/lib/auth';
import { WORKOUT_SYNC_TIMEOUT_MS } from '@/lib/hooks/useAssignedWorkoutList';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { getCachedAerobicWorkouts, subscribeAerobicWorkouts } from '@/lib/userWorkoutsCache';
import type { AerobicWorkout } from '@/lib/types/workout';
import AerobicEditor from '@/components/workout/AerobicEditor';
import { readAdminStudentId } from '@/lib/adminStudentScope';
import styles from './page.module.css';

const formatMinutes = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 20 });

export default function AerobicoPage() {
  return (
    <Suspense fallback={<PageShell title="Cárdio"><p role="status">Buscando rotinas…</p></PageShell>}>
      <AerobicContent />
    </Suspense>
  );
}

function AerobicContent() {
  const { userId, setUserId } = useUserScope();
  const { role, user } = useAuth();
  const params = useSearchParams();
  const isPersonal = role === 'professor' || role === 'personal';
  const canEdit = isPersonal || role === 'admin';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '');
  const [editing, setEditing] = useState<{ owner: string; id: string } | null>(null);
  const [notice, setNotice] = useState<{ owner: string; message: string } | null>(null);
  const selection = params.get('studentId');
  const hasAdminScope = role === 'admin' && selection !== null;
  const selectedStudent = roster.students.find((student) => student.id === selection);
  const pendingStudentLink = selectedStudent?.vinculoDireto === false;
  const owner = isPersonal ? pendingStudentLink ? '' : selectedStudent?.id || ''
    : hasAdminScope ? readAdminStudentId(selection) : userId;
  const workoutsHref = (hasAdminScope || isPersonal) && owner ? `/workouts?studentId=${encodeURIComponent(owner)}` : '/workouts';
  const requestedRoutine = params.get('rotina') || '';

  return (
    <PageShell title="Cárdio" breadcrumbs={[{ label: 'Treinos', href: workoutsHref }]}>
      {hasAdminScope ? (
        <Link href="/workout/aerobico" className="button secondary" onClick={() => setUserId('')}>Trocar aluno</Link>
      ) : <UserScopePicker />}
      {isPersonal && (
        <section className={`card ${styles.selector}`} aria-label="Escolha do aluno">
          <label>Aluno
            <select value={selectedStudent?.id || ''} onChange={(event) => {
              const query = new URLSearchParams(params.toString());
              if (event.target.value) query.set('studentId', event.target.value);
              else query.delete('studentId');
              query.delete('rotina');
              const search = query.toString();
              window.history.replaceState(null, '', search ? `/workout/aerobico?${search}` : '/workout/aerobico');
              setEditing(null);
              setNotice(null);
            }}>
              <option value="">Selecione um aluno</option>
              {roster.students.map(({ id, nome, vinculoDireto }) => <option value={id} key={id}>{nome}{vinculoDireto === false ? ' (vínculo a confirmar)' : ''}</option>)}
            </select>
          </label>
          {!roster.students.length && roster.loading && <p role="status">Buscando alunos…</p>}
          {pendingStudentLink && (
            <div>
              <p role="status">O aluno precisa confirmar o vínculo antes de consultar ou editar o cárdio.</p>
              <Link className="button secondary" href="/students#convite">Abrir convite em Alunos</Link>
              <button type="button" className="button secondary" onClick={roster.retry}>Atualizar vínculo</button>
            </div>
          )}
          {roster.error && <p role="status">{roster.error} <button type="button" className="button secondary" onClick={roster.retry}>Atualizar lista</button></p>}
          {!roster.students.length && !roster.loading && !roster.error && <p>Nenhum aluno vinculado.</p>}
          {selection && !selectedStudent && roster.students.length > 0 && !roster.loading && !roster.error && <p>Selecione um aluno vinculado para ver as rotinas.</p>}
        </section>
      )}
      {user && owner && !owner.includes('/') && (
        <AerobicList
          key={user.uid + ':' + owner}
          owner={owner}
          actor={user.uid}
          canEdit={canEdit}
          requestedRoutine={requestedRoutine}
          editId={editing?.owner === owner ? editing.id : null}
          onEdit={(id) => { setNotice(null); setEditing(id === null ? null : { owner, id }); }}
          onSaved={(message) => {
            setEditing((current) => current?.owner === owner ? null : current);
            setNotice({ owner, message });
          }}
          notice={notice?.owner === owner ? notice.message : ''}
        />
      )}
    </PageShell>
  );
}

function AerobicList({ actor, owner, canEdit, requestedRoutine, editId, onEdit, onSaved, notice }: {
  actor: string;
  owner: string;
  canEdit: boolean;
  requestedRoutine: string;
  editId: string | null;
  onEdit: (id: string | null) => void;
  onSaved: (message: string) => void;
  notice: string;
}) {
  const cached = getCachedAerobicWorkouts(actor, owner);
  const [rows, setRows] = useState<AerobicWorkout[]>(cached?.items || []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState(false);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    function syncConnection() { setOffline(!navigator.onLine); }
    const reconnect = () => {
      syncConnection();
      setAttempt((value) => value + 1);
    };
    syncConnection();
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', syncConnection);
    const reportUnavailable = () => {
      setLoading(false);
      setError(true);
    };
    const timeout = window.setTimeout(reportUnavailable, WORKOUT_SYNC_TIMEOUT_MS);
    const unsubscribeCache = subscribeAerobicWorkouts(actor, owner, (items, accessDenied) => {
      window.clearTimeout(timeout);
      setRows(items);
      setLoading(false);
      setError(Boolean(accessDenied));
    });
    const unsubscribe = listenToAerobicWorkouts(actor, owner, () => {
      window.clearTimeout(timeout);
      reportUnavailable();
    });
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', syncConnection);
      unsubscribe();
      unsubscribeCache();
    };
  }, [actor, owner, attempt]);

  const target = rows.find((item) => item.id === requestedRoutine);
  useEffect(() => {
    if (target) document.getElementById('rotina-' + target.id)?.scrollIntoView({ block: 'start' });
  }, [target?.id]);

  const routineToEdit = editId ? rows.find((item) => item.id === editId) : undefined;
  const sorted = [...rows].sort((a, b) => ((b.updatedAt || b.createdAt)?.getTime() ?? 0) - ((a.updatedAt || a.createdAt)?.getTime() ?? 0));
  return (
    <div className={styles.layout}>
      <div className={styles.toolbar}>
        <h2>Rotinas de cárdio</h2>
        {canEdit && editId === null && <button type="button" className="button primary" onClick={() => onEdit('')}>Nova rotina</button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {canEdit && editId !== null && (!editId || routineToEdit) && (
        <AerobicEditor key={editId} owner={owner} routine={routineToEdit} onSaved={onSaved} onCancel={() => onEdit(null)} />
      )}
      {offline && <p role="status">Sem conexão. As rotinas serão atualizadas quando você voltar a ficar online.</p>}
      {error && (
        <div className={styles.toolbar}>
          <p role="alert">Não foi possível atualizar as rotinas.</p>
          <button type="button" className="button secondary" onClick={() => { setError(false); setLoading(!rows.length); setAttempt((value) => value + 1); }}>Tentar novamente</button>
        </div>
      )}
      {loading && !offline && <p role="status">Buscando rotinas…</p>}
      {!rows.length && !loading && !error && !offline && <p className="card">Nenhuma rotina de cárdio cadastrada.</p>}
      {sorted.map((routine) => (
        <article key={routine.id} id={'rotina-' + routine.id} className={`card ${styles.routine}`}>
          <header className={styles.toolbar}>
            <div>
              <h3>{routine.items?.[0]?.nome || routine.treino || 'Rotina de cárdio'}</h3>
              {(routine.updatedAt || routine.createdAt) && <p className="subtle">Atualizada em {formatDate(routine.updatedAt || routine.createdAt)}</p>}
            </div>
            {canEdit && editId === null && <button type="button" className="button secondary" onClick={() => onEdit(routine.id)}>Editar rotina</button>}
          </header>
          {routine.aquecimento && <div><h4>Aquecimento</h4><p>{routine.aquecimento}</p></div>}
          <ol className={styles.activities} aria-label="Atividades">
            {(routine.items || []).map((item, index) => {
              const metrics = [
                item.duracaoMin !== undefined ? formatMinutes.format(item.duracaoMin) + ' min' : '',
                item.intensidade || '',
                item.series !== undefined ? item.series + ' séries' : '',
                item.repeticoes !== undefined ? item.repeticoes + ' repetições' : '',
                item.carga !== undefined ? item.carga + ' kg' : '',
              ].filter(Boolean);
              return (
                <li key={index}>
                  <strong>{item.nome}</strong>
                  {metrics.length > 0 && <p className="subtle">{metrics.join(' · ')}</p>}
                </li>
              );
            })}
          </ol>
          {routine.voltaacalma && <div><h4>Volta à calma</h4><p>{routine.voltaacalma}</p></div>}
          {routine.observacoes && <div><h4>Observações</h4><p>{routine.observacoes}</p></div>}
        </article>
      ))}
    </div>
  );
}
