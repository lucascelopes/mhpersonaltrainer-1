'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/firestoreHooks';
import { getAssistantUsage, type AssistantUsageItem } from '@/lib/services/assistantSuggestions';
import styles from '../tools.module.css';

export default function AiGptDashboardPage() {
  const { user, role } = useAuth();
  const uid = user?.uid || '';
  const hasHistory = role === 'personal' || role === 'professor' || role === 'admin';
  const [result, setResult] = useState<{ uid: string; items: AssistantUsageItem[] | null } | null>(null);

  useEffect(() => {
    if (!uid || !hasHistory) return;
    let active = true;
    void getAssistantUsage(uid, Number.POSITIVE_INFINITY).then((items) => {
      if (active) setResult({ uid, items });
    }).catch(() => {
      if (active) setResult({ uid, items: null });
    });
    return () => { active = false; };
  }, [uid, hasHistory]);

  const current = result?.uid === uid ? result : null;
  const items = current?.items;
  const lastUsed = (items || []).reduce<Date | null>((last, item) => {
    return item.lastUsedAt && (!last || item.lastUsedAt > last) ? item.lastUsedAt : last;
  }, null);

  return (
    <PageShell title="Uso do assistente" breadcrumbs={[{ label: 'MH Assistente', href: '/ai' }]}>
      <section className={`card ${styles.section}`}>
        <h2>Atividade da sua conta</h2>
        {!hasHistory && <p className="subtle">O histórico de perguntas enviadas está disponível para contas profissionais e administrativas.</p>}
        {hasHistory && !current && <p className="subtle" role="status">Buscando o histórico…</p>}
        {hasHistory && current && !items && <p className="subtle" role="alert">Não foi possível consultar o histórico do assistente.</p>}
        {hasHistory && items?.length === 0 && <p className="subtle">Ainda não há uso registrado no assistente web.</p>}
        {hasHistory && items && items.length > 0 && (
          <dl className={styles.metrics}>
            <div><dt>Perguntas respondidas registradas</dt><dd>{items.reduce((sum, item) => sum + item.count, 0)}</dd></div>
            <div><dt>Perguntas diferentes</dt><dd>{items.length}</dd></div>
            <div><dt>Último uso registrado</dt><dd>{lastUsed ? formatDate(lastUsed) : '—'}</dd></div>
          </dl>
        )}
        <div className={styles.actions}>
          <Link href="/ai/assistant" className="button">Abrir assistente</Link>
        </div>
      </section>
    </PageShell>
  );
}
