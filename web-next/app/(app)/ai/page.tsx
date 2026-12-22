'use client';

import PageShell from '@/components/PageShell';
import Link from 'next/link';
import AiInsightsPanel from '@/components/AiInsightsPanel';
import { useAuth } from '@/lib/auth';
import styles from './tools.module.css';

const tools = [
  { href: '/ai/assistant', title: 'Conversar com o assistente', description: 'Faça uma pergunta sobre treinos ou avaliações.' },
  { href: '/ai/calendar', title: 'Planejar a semana', description: 'Consulte a agenda e prepare uma pergunta sobre horários.' },
  { href: '/ai/feedback', title: 'Rascunho de feedback', description: 'Organize suas observações antes de compartilhar.' },
  { href: '/ai/image-analysis', title: 'Análise de imagem', description: 'Envie uma imagem para análise.' },
];

export default function AiHubPage() {
  const { role } = useAuth();
  const hasUsageHistory = role === 'personal' || role === 'professor' || role === 'admin';

  return (
    <PageShell title="MH Assistente" description="Treinos, avaliações e planejamento.">
      <div className={styles.tools}>
        <div className={styles.tiles}>
          {tools.map(({ href, title, description }) => (
            <Link key={href} href={href} className={`card ${styles.tile}`}>
              <strong>{title}</strong>
              <p className="subtle">{description}</p>
            </Link>
          ))}
          {hasUsageHistory && (
            <Link href="/ai/gpt-dashboard" className={`card ${styles.tile}`}>
              <strong>Uso do assistente</strong>
              <p className="subtle">Consulte a atividade registrada na sua conta.</p>
            </Link>
          )}
        </div>
        {role !== 'aluno' && <AiInsightsPanel />}
      </div>
    </PageShell>
  );
}
