'use client';

import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import styles from '../tools.module.css';

export default function AiFeedbackPage() {
  const { role } = useAuth();
  const isStudent = role === 'aluno';
  const draft = isStudent
    ? 'Ajude a organizar um feedback sobre meu treino para o meu personal. Pergunte o que funcionou, o que foi difícil e o que eu gostaria de ajustar.'
    : 'Ajude a redigir um feedback sobre um treino. Pergunte primeiro o que observei, quais foram as dificuldades e quais próximos passos considero adequados.';

  return (
    <PageShell title="Rascunho de feedback" breadcrumbs={[{ label: 'MH Assistente', href: '/ai' }]}>
      <section className={`card ${styles.section}`}>
        <h2>Escreva com ajuda do assistente</h2>
        <p className="subtle">Descreva o treino em suas palavras e revise o rascunho antes de compartilhá-lo.</p>
        <div className={styles.actions}>
          <Link href={`/ai/assistant?prompt=${encodeURIComponent(draft)}`} className="button">Preparar rascunho</Link>
          <Link href="/feedbacks" className="button secondary">Ver feedbacks registrados</Link>
        </div>
      </section>
    </PageShell>
  );
}
