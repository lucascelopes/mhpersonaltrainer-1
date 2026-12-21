'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import { formatDate, useUserScope } from '@/lib/firestoreHooks';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { useStudentFeedback } from '@/lib/hooks/useStudentFeedback';
import styles from './page.module.css';

export default function FeedbacksPage() {
  const { role } = useAuth();
  const { userId } = useUserScope();
  const { alunos, loading: rosterLoading, error: rosterError } = useDashboardData();
  const [requestedStudent, setRequestedStudent] = useState('');
  const [ready, setReady] = useState(false);
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';

  useEffect(() => {
    setRequestedStudent(new URLSearchParams(window.location.search).get('studentId') || '');
    setReady(true);
  }, []);

  const student = isPersonal && ready
    ? alunos.find((item) => item.uid === requestedStudent || item.id === requestedStudent) || alunos[0]
    : undefined;
  const targetId = isPersonal ? student?.uid : userId;
  const { feedbacks, loading, error } = useStudentFeedback(targetId);
  const canShowEmpty = Boolean(targetId) && !loading && !error && feedbacks.length === 0;

  return (
    <PageShell
      title={role === 'aluno' ? 'Meus feedbacks' : 'Feedbacks'}
      description={isPersonal || isAdmin
        ? 'Consulte os comentários e as respostas de cada aluno.'
        : 'Consulte os comentários que você enviou e as respostas recebidas.'}
    >
      {isAdmin && <UserScopePicker />}
      <div className={styles.page}>
        {isPersonal && (
          <section className={`card ${styles.selector}`} aria-label="Aluno acompanhado">
            {alunos.length > 0 ? (
              <label>
                Aluno
                <select value={student?.uid || ''} onChange={(event) => {
                  const studentId = event.target.value;
                  setRequestedStudent(studentId);
                  window.history.replaceState(null, '', `/feedbacks?studentId=${encodeURIComponent(studentId)}`);
                }}>
                  {!student && <option value="">Selecione um aluno</option>}
                  {alunos.map((item) => <option key={item.uid} value={item.uid}>{item.nome}</option>)}
                </select>
              </label>
            ) : ready && !rosterLoading && !rosterError ? (
              <p>Vincule um aluno para consultar seus feedbacks.</p>
            ) : null}
            {rosterError && <p role="alert">Não foi possível consultar a lista de alunos.</p>}
            {(!ready || rosterLoading) && !alunos.length && <p role="status">Buscando alunos…</p>}
          </section>
        )}
        {isAdmin && !targetId && <p className="card subtle">Selecione um aluno para consultar os feedbacks.</p>}
        {loading && <p className="card subtle" role="status">Buscando feedbacks…</p>}
        {error && (
          <p className="card subtle" role="alert">
            {'code' in error && error.code === 'permission-denied'
              ? 'O histórico de feedbacks deste cadastro está indisponível para sua conta.'
              : 'Não foi possível atualizar os feedbacks.'}
          </p>
        )}
        {canShowEmpty && (
          <div className={`card ${styles.empty}`}>
            <h2>{isPersonal || isAdmin ? 'Nenhum feedback deste aluno' : 'Você ainda não enviou feedback'}</h2>
            {role === 'aluno' && <Link className="button secondary" href="/chat">Conversar com meu personal</Link>}
          </div>
        )}
        {feedbacks.length > 0 && (
          <ul className={styles.list} aria-label="Feedbacks registrados">
            {feedbacks.map((feedback) => (
              <li key={feedback.id} className={`card ${styles.feedback}`}>
                <div className={styles.heading}>
                  <div>
                    <h2>{feedback.nomeDoTreino || 'Feedback'}</h2>
                    {feedback.horaDeTermino && <p>{formatDate(feedback.horaDeTermino)}</p>}
                  </div>
                  {typeof feedback.estrela === 'number' && feedback.estrela >= 1 && feedback.estrela <= 5 && (
                    <span className={styles.rating}>Nota {feedback.estrela}/5</span>
                  )}
                </div>
                {feedback.comentarioDoAluno && <p className={styles.message}>{feedback.comentarioDoAluno}</p>}
                {feedback.respostaDoProf && (
                  <div className={styles.reply}>
                    <h3>Resposta do personal</h3>
                    <p className={styles.message}>{feedback.respostaDoProf}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}
