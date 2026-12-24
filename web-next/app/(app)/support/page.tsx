'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { ensureConversation } from '@/lib/services/chat';
import styles from './page.module.css';

const studentLinks = [
  { title: 'Seus treinos', href: '/workouts', description: 'Encontre suas rotinas e as orientações do personal.' },
  { title: 'Suas avaliações', href: '/evaluations', description: 'Abra avaliações, resultados e devolutivas.' },
  { title: 'Preferências de notificação', href: '/profile/notifications', description: 'Ajuste os avisos exibidos no portal.' },
];

const professionalLinks = [
  { title: 'Criar treino', href: '/workout/create', description: 'Prescreva exercícios e séries para um aluno.' },
  { title: 'Agenda', href: '/schedule', description: 'Organize horários e confira seus atendimentos.' },
  { title: 'Avaliações', href: '/evaluations', description: 'Acompanhe resultados e avaliações dos alunos.' },
];

const ticketTopics = [
  { title: 'Conta e acesso', queue: 'administrativo' },
  { title: 'Pagamentos', queue: 'financeiro' },
  { title: 'Problema técnico', queue: 'tecnico' },
];

export default function SupportHomePage() {
  const { user, role } = useAuth();
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const isProfessional = role === 'personal' || role === 'professor';
  const guides = isProfessional ? professionalLinks : studentLinks;

  async function openSupportChat() {
    if (!user || pending.current) return;
    if (!navigator.onLine) {
      setError('Sem conexão. Reconecte-se e tente abrir a conversa novamente.');
      return;
    }
    pending.current = true;
    setOpening(true);
    setError('');
    try {
      const thread = await ensureConversation({
        userId: user.uid,
        userName: user.displayName || 'Usuário',
        userPhoto: user.photoUrl,
        otherUserId: 'support',
        otherName: 'Suporte MH',
        type: 'support',
      });
      router.push('/chat/' + encodeURIComponent(thread.id));
    } catch {
      setError('Não foi possível abrir a conversa. Tente novamente ou abra um chamado.');
    } finally {
      pending.current = false;
      setOpening(false);
    }
  }

  return (
    <PageShell title="Central de suporte" breadcrumbs={[{ label: 'Suporte' }]}>
      <div className={styles.layout}>
        <section className={`card ${styles.contact}`} aria-labelledby="support-contact">
          <h2 id="support-contact">Como podemos ajudar?</h2>
          <p>Converse com a equipe do MH Personal ou abra um chamado para acompanhar um problema.</p>
          <div className={styles.actions}>
            {role === 'admin' ? (
              <Link href="/admin/support" className="button primary">Abrir fila de atendimento</Link>
            ) : (
              <button className="button primary" type="button" onClick={() => void openSupportChat()} disabled={!user || opening}>
                {opening ? 'Abrindo conversa…' : 'Falar com o suporte'}
              </button>
            )}
            <Link href="/support/ticket" className="button secondary">Abrir chamado</Link>
            {role !== 'admin' && <Link href="/support/ticket?view=history" className="button secondary">Meus chamados</Link>}
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
        <section className={styles.section} aria-labelledby="support-topics">
          <h2 id="support-topics">Chamados por assunto</h2>
          <div className={styles.grid}>
            {ticketTopics.map(({ title, queue }) => <Link key={queue} className="card" href={'/support/ticket?queue=' + queue}>{title}</Link>)}
          </div>
        </section>
        <section className={styles.section} aria-labelledby="support-guides">
          <h2 id="support-guides">Acesso rápido</h2>
          <div className={styles.grid}>
            {guides.map(({ title, href, description }) => <Link key={href} className={`card ${styles.guide}`} href={href}><strong>{title}</strong><span>{description}</span></Link>)}
          </div>
        </section>
      </div>
    </PageShell>
  );
}
