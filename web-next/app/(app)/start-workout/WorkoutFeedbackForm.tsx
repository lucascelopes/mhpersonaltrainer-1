'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { submitWorkoutFeedback } from '@/lib/services/feedback';
import type { User } from '@/lib/types/user';
import styles from './page.module.css';

export default function WorkoutFeedbackForm({ user, workoutName }: { user: User; workoutName?: string }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const pending = useRef(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating || pending.current || status === 'sent') return;
    if (!navigator.onLine) {
      setStatus('error');
      return;
    }
    pending.current = true;
    setStatus('sending');
    const result = await submitWorkoutFeedback({
      userId: user.uid,
      personalId: user.personalAccountId,
      codigoDoPersonal: user.codigoPersonal,
      yourName: user.displayName,
      imgUser: user.photoUrl,
      comentarioDoAluno: comment.trim(),
      estrela: rating,
      nomeDoTreino: workoutName,
    });
    setStatus(result.error ? 'error' : 'sent');
    pending.current = false;
  }

  if (status === 'sent') return (
    <div className={styles.feedbackForm}>
      <p role="status">Feedback enviado.</p>
      <Link className="button secondary" href="/feedbacks">Ver meus feedbacks</Link>
    </div>
  );

  return (
    <details className={styles.workoutFeedback}>
      <summary>Enviar feedback ao personal</summary>
      <form onSubmit={send} className={styles.feedbackForm}>
        <fieldset disabled={status === 'sending'}>
          <legend>Como foi o treino?</legend>
          <div className={styles.ratingChoices}>
            {[1, 2, 3, 4, 5].map((value) => (
              <label key={value}>
                <input type="radio" name="workout-rating" value={value} checked={rating === value} required
                  onChange={() => setRating(value)} aria-label={`Nota ${value} de 5`} />
                <span>{value}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="workout-feedback-comment">Comentário <small>(opcional)</small></label>
        <textarea id="workout-feedback-comment" rows={3} maxLength={1200} value={comment}
          placeholder="Conte como se sentiu ou o que precisa de ajuste"
          onChange={(event) => setComment(event.target.value)} disabled={status === 'sending'} />
        {status === 'error' && <p role="alert">Não foi possível enviar o feedback. Confira sua conexão e tente novamente.</p>}
        <button type="submit" className="button secondary" disabled={!rating || status === 'sending'}>
          {status === 'sending' ? 'Enviando…' : 'Enviar feedback'}
        </button>
      </form>
    </details>
  );
}
