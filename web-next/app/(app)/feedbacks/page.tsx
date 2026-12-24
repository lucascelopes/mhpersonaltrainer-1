'use client';

import { Suspense, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import { formatDate, useUserScope } from '@/lib/firestoreHooks';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { useStudentFeedback } from '@/lib/hooks/useStudentFeedback';
import { respondToFeedback } from '@/lib/services/feedback';
import type { User } from '@/lib/types/user';
import styles from './page.module.css';

function FeedbackReply({ feedbackPath, personal }: { feedbackPath: string; personal: User }) {
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const pending = useRef(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || pending.current || status === 'sent') return;
    if (!navigator.onLine) {
      setStatus('error');
      return;
    }
    pending.current = true;
    setStatus('sending');
    const result = await respondToFeedback(feedbackPath, draft, {
      id: personal.uid, name: personal.displayName, photoUrl: personal.photoUrl,
    });
    setStatus(result.error ? 'error' : 'sent');
    pending.current = false;
  }

  if (status === 'sent') return <p role="status">Resposta enviada.</p>;

  return (
    <details className={styles.reply}>
      <summary>Responder ao aluno</summary>
      <form className={styles.replyForm} onSubmit={send}>
        <label>Resposta
          <textarea rows={3} maxLength={1200} value={draft} autoComplete="off"
            onChange={(event) => setDraft(event.target.value)} disabled={status === 'sending'} required />
        </label>
        {status === 'error' && <p role="alert">Não foi possível enviar a resposta. Confira sua conexão e tente novamente.</p>}
        <button className="button primary" disabled={!draft.trim() || status === 'sending'}>
          {status === 'sending' ? 'Enviando…' : 'Enviar resposta'}
        </button>
      </form>
    </details>
  );
}

function FeedbackHistory() {
  const { role, user } = useAuth();
  const { userId } = useUserScope();
  const { alunos, loading: rosterLoading, error: rosterError } = useDashboardData();
  const requestedStudent = useSearchParams().get('studentId')?.trim() || '';
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';

  const student = isPersonal ? requestedStudent
    ? alunos.find((item) => item.uid === requestedStudent || item.id === requestedStudent)
    : alunos[0] : undefined;
  const targetId = isPersonal ? student?.uid : isAdmin || role === 'aluno' ? userId : undefined;
  const { feedbacks, loading, error, hasSnapshot, online, refresh } = useStudentFeedback(targetId);
  const canShowEmpty = hasSnapshot && !error && feedbacks.length === 0;

  return (
    <PageShell
      title={role === 'aluno' ? 'Meus feedbacks' : 'Feedbacks'}
      description={isPersonal || isAdmin
        ? isPersonal ? 'Acompanhe os feedbacks dos seus alunos e responda por aqui.' : 'Consulte o histórico de feedbacks por aluno.'
        : 'Consulte os comentários que você enviou e as respostas recebidas.'}
    >
      {isAdmin && <UserScopePicker />}
      <div className={styles.page}>
        {isPersonal && (
          <section className={`card ${styles.selector}`} aria-label="Aluno acompanhado">
            {alunos.length > 0 ? (
              <div className={styles.studentField}>
                <label htmlFor="feedback-student">Aluno</label>
                <select id="feedback-student" value={student?.uid || ''} onChange={(event) => {
                  const studentId = event.target.value;
                  window.history.replaceState(null, '', `/feedbacks?studentId=${encodeURIComponent(studentId)}`);
                }}>
                  {!student && <option value="" disabled>Selecione um aluno</option>}
                  {alunos.map((item) => <option key={item.uid} value={item.uid}>{item.nome || item.email || 'Aluno'}</option>)}
                </select>
              </div>
            ) : !requestedStudent && !rosterLoading && !rosterError ? (
              <p>Vincule um aluno para consultar seus feedbacks.</p>
            ) : null}
            {requestedStudent && !student && !rosterLoading && !rosterError && (
              <p>Esse cadastro não está entre os seus alunos vinculados.</p>
            )}
            {rosterError && <p role="alert">Não foi possível consultar a lista de alunos.</p>}
            {rosterLoading && !alunos.length && <p role="status">Buscando alunos…</p>}
          </section>
        )}
        {isAdmin && !targetId && <p className="card subtle">Selecione um aluno para consultar os feedbacks.</p>}
        {loading && <p className="card subtle" role="status">Buscando feedbacks…</p>}
        {targetId && !online && (
          <p className="card subtle" role="status">
            {hasSnapshot ? 'Sem conexão. Mostrando os últimos feedbacks consultados.' : 'Reconecte-se para consultar os feedbacks.'}
          </p>
        )}
        {error && online && (
          <div className="card subtle">
            <p role="alert">{'code' in error && error.code === 'permission-denied'
              ? 'O histórico de feedbacks deste cadastro está indisponível para sua conta.'
              : 'Não foi possível atualizar os feedbacks.'}</p>
            <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
          </div>
        )}
        {canShowEmpty && (
          <div className={`card ${styles.empty}`}>
            <h2>{isPersonal || isAdmin ? 'Nenhum feedback deste aluno' : 'Você ainda não enviou feedback'}</h2>
            {role === 'aluno' && <Link className="button secondary" href="/workouts">Ver meus treinos</Link>}
          </div>
        )}
        {feedbacks.length > 0 && (
          <ul className={styles.list} aria-label="Feedbacks registrados">
            {feedbacks.map((feedback) => (
              <li key={feedback.refPath ?? feedback.id} className={`card ${styles.feedback}`}>
                <div className={styles.heading}>
                  <div>
                    <h2>{feedback.nomeDoTreino || 'Feedback'}</h2>
                    {feedback.horaDeTermino && <p>{formatDate(feedback.horaDeTermino)}</p>}
                  </div>
                  {typeof feedback.estrela === 'number' && feedback.estrela >= 1 && feedback.estrela <= 5 && (
                    <span className={styles.rating}>Nota {feedback.estrela}/5</span>
                  )}
                </div>
                {feedback.comentarioDoAluno && (
                  <div className={styles.comment}>
                    <h3>{isPersonal || isAdmin ? 'Comentário do aluno' : 'Seu comentário'}</h3>
                    <p className={styles.message}>{feedback.comentarioDoAluno}</p>
                  </div>
                )}
                {feedback.respostaDoProf && (
                  <div className={styles.reply}>
                    <h3>Resposta do personal</h3>
                    <p className={styles.message}>{feedback.respostaDoProf}</p>
                  </div>
                )}
                {!feedback.respostaDoProf && isPersonal && user && feedback.refPath && (
                  <FeedbackReply feedbackPath={feedback.refPath} personal={user} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}

export default function FeedbacksPage() {
  return (
    <Suspense fallback={<PageShell title="Feedbacks" />}>
      <FeedbackHistory />
    </Suspense>
  );
}
