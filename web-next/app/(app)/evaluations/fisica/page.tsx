'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import PhysicalEvaluationEditor from '@/components/PhysicalEvaluationEditor';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import { formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { getEvaluationStatusLabel, getSkinfoldProtocolLabel, readPhysicalEvaluation } from '@/lib/services/evaluations';
import { physicalCompositionMetrics } from '@/lib/physicalEvaluationDisplay';
import styles from './page.module.css';

export default function PhysicalEvaluationPage() {
  return (
    <PageShell title="Avaliação física" breadcrumbs={[{ label: 'Avaliações', href: '/evaluations' }]}>
      <Suspense fallback={<p role="status">Buscando avaliação física…</p>}><PhysicalEvaluationContent /></Suspense>
    </PageShell>
  );
}

function PhysicalEvaluationContent() {
  const { role, user } = useAuth();
  const { userId } = useUserScope();
  const isPersonal = role === 'personal' || role === 'professor';
  const canEdit = isPersonal || role === 'admin';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '');
  const params = useSearchParams();
  const [selected, setTarget] = useState<string | null>(null);
  const target = selected ?? params.get('studentId') ?? '';
  const student = roster.students.find((student) => student.id === target);
  const pendingLink = isPersonal && student?.vinculoDireto === false;
  const owner = isPersonal ? pendingLink ? '' : student?.id || '' : userId;
  const validOwner = Boolean(owner && !owner.includes('/'));
  const { data, loading, error } = useCollectionData<{ id: string; [key: string]: unknown }>(
    validOwner ? ['users', owner, 'avaliacoesFisicas'] : [],
  );
  const history = data.map((row) => readPhysicalEvaluation(row.id, row, owner))
    .sort((a, b) => (b.dataRegistrada?.getTime() ?? 0) - (a.dataRegistrada?.getTime() ?? 0));

  return (
    <>
      <UserScopePicker />
      <div className={styles.layout}>
        {isPersonal && (
          <section className={`card ${styles.selector}`} aria-label="Aluno da avaliação">
            <label>Aluno<select value={student?.id || ''} onChange={(event) => setTarget(event.target.value)}>
              <option value="">Selecione um aluno</option>
              {roster.students.map((student) => <option key={student.id} value={student.id}>{student.nome}{student.vinculoDireto === false ? ' (vínculo a confirmar)' : ''}</option>)}
            </select></label>
            {roster.loading && !roster.students.length && <p role="status">Buscando alunos…</p>}
            {pendingLink && (
              <p role="status">
                O aluno precisa confirmar o vínculo para receber avaliações.{' '}
                <Link href="/students#convite">Abrir convite em Alunos</Link>
              </p>
            )}
            {target && !student && !roster.loading && !roster.error && <p role="status">O aluno deste link está indisponível na sua lista.</p>}
            {roster.error && <p role="alert">{roster.error} <button className="button secondary" type="button" onClick={roster.retry}>Atualizar lista</button></p>}
          </section>
        )}
        {canEdit && validOwner && <PhysicalEvaluationEditor key={owner} owner={owner} />}
        {validOwner && (
          <section className={styles.history} aria-labelledby="physical-history">
            <h2 id="physical-history">Histórico</h2>
            {error && <p role="alert">Não foi possível atualizar o histórico de avaliações físicas.</p>}
            {loading && !history.length && <p role="status">Buscando avaliações…</p>}
            {!loading && !error && !history.length && <p className="card">Nenhuma avaliação física registrada.</p>}
            {history.map((entry) => {
              const protocol = entry.composicaoCorporal?.protocoloDobras;
              const metrics = physicalCompositionMetrics(entry.composicaoCorporal);
              return (
                <article className={`card ${styles.entry}`} key={entry.id}>
                  <header>
                    <div><h3>{entry.dataRegistrada ? formatDate(entry.dataRegistrada) : 'Data não registrada'}</h3>
                      {protocol && <p>{getSkinfoldProtocolLabel(protocol)}</p>}
                    </div>
                    <p className="subtle">{getEvaluationStatusLabel(entry.status)}</p>
                  </header>
                  {!!metrics.length && <dl>{metrics.map(({ label, text }) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>}
                  <Link className="button secondary" href={'/evaluations/' + encodeURIComponent(entry.id) + '?type=fisica' + (canEdit ? '&studentId=' + encodeURIComponent(owner) : '')}>
                    Abrir avaliação
                  </Link>
                </article>
              );
            })}
          </section>
        )}
      </div>
    </>
  );
}
