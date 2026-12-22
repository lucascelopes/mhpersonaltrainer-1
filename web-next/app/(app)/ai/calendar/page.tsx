'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { getCachedAgenda } from '@/lib/agendaCache';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/firestoreHooks';
import { fetchAppointments } from '@/lib/services/scheduling';
import type { Appointment } from '@/lib/types/scheduling';
import styles from '../tools.module.css';

const activeStatuses = new Set(['agendado', 'confirmado', 'reagendado', 'em_andamento']);
const draft = 'Ajude a organizar minha semana. Pergunte primeiro quais horários tenho disponíveis e quais são minhas prioridades.';

export default function AiCalendarPage() {
  const { role, user } = useAuth();
  const uid = user?.uid || '';
  const isPersonal = role === 'personal' || role === 'professor' || role === 'admin';
  const [result, setResult] = useState<{ uid: string; role: string; items: Appointment[] | null; error: boolean } | null>(null);

  useEffect(() => {
    if (!uid || !role) return;
    let active = true;
    void fetchAppointments(uid, isPersonal).then(({ data }) => {
      if (active) setResult({ uid, role, items: data ?? null, error: !data });
    });
    return () => { active = false; };
  }, [uid, role, isPersonal]);

  const current = result?.uid === uid && result.role === role ? result : null;
  const cached = role ? getCachedAgenda<Appointment & { source?: string }>(uid, role) : null;
  const items = current ? current.items : cached?.filter((item) => !item.source || item.source === 'appointment') ?? null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setDate(end.getDate() + 7);
  const upcoming = (items || [])
    .filter((item) => activeStatuses.has(item.status) && item.data >= today && item.data < end)
    .sort((a, b) => a.data.getTime() - b.data.getTime() || (a.horaInicio || '').localeCompare(b.horaInicio || ''));

  return (
    <PageShell title="Planejar a semana" breadcrumbs={[{ label: 'MH Assistente', href: '/ai' }]}>
      <div className={styles.tools}>
        <section className={`card ${styles.section}`} aria-labelledby="ai-agenda-heading">
          <h2 id="ai-agenda-heading">Agendamentos dos próximos 7 dias</h2>
          {current?.error && <p className="subtle" role="alert">Não foi possível atualizar os agendamentos.</p>}
          {!items && !current?.error && <p className="subtle" role="status">Buscando agendamentos…</p>}
          {items && !current?.error && !upcoming.length && <p className="subtle">Você não tem agendamentos ativos nesse período.</p>}
          {upcoming.length > 0 && (
            <ul className={styles.list}>
              {upcoming.map((item) => (
                <li key={item.id}>
                  <Link className={styles.entry} href={`/schedule/${encodeURIComponent(item.id)}`}>
                    <strong>{item.servico || 'Agendamento'}</strong>
                    <small>{formatDate(item.data)}{item.horaInicio ? ` · ${item.horaInicio}` : ''}</small>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className={styles.actions}>
            <Link className="button secondary" href="/schedule">Abrir agenda</Link>
          </div>
        </section>
        <section className={`card ${styles.section}`}>
          <h2>Organizar horários com o assistente</h2>
          <p className="subtle">Informe seus horários e prioridades para receber sugestões. Os agendamentos são editados na Agenda.</p>
          <div className={styles.actions}>
            <Link href={`/ai/assistant?prompt=${encodeURIComponent(draft)}`} className="button">Preparar pergunta</Link>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
