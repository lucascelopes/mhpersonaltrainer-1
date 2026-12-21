'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Barbell, CalendarDots, ClipboardText, CurrencyDollar, FileText, UsersThree } from '@phosphor-icons/react';
import { getCachedAgenda } from '@/lib/agendaCache';
import { fetchAppointmentsByDate } from '@/lib/services/scheduling';
import type { Appointment, AppointmentType } from '@/lib/types/scheduling';
import styles from './PersonalHomeOverview.module.css';

const appointmentLabels: Record<AppointmentType, string> = {
  treino: 'Treino',
  avaliacao: 'Avaliação',
  consulta: 'Consulta',
  acompanhamento: 'Acompanhamento',
  online: 'Atendimento online',
  presencial: 'Atendimento presencial',
};

const quickLinks = [
  { href: '/students', title: 'Alunos', Icon: UsersThree },
  { href: '/evaluations/create', title: 'Nova avaliação', Icon: ClipboardText },
  { href: '/documents', title: 'Documentos', Icon: FileText },
  { href: '/financeiro', title: 'Financeiro', Icon: CurrencyDollar },
];

type Props = {
  uid: string;
  role: 'personal' | 'professor';
  firstName: string;
  stats: { total: number; active: number; newThisMonth: number } | null;
  loadingStudents: boolean;
  studentsError: boolean;
};

const isToday = (date: Date, today: Date) =>
  date.getFullYear() === today.getFullYear()
  && date.getMonth() === today.getMonth()
  && date.getDate() === today.getDate();

export default function PersonalHomeOverview({ uid, role, firstName, stats, loadingStudents, studentsError }: Props) {
  const today = new Date();
  const dayKey = today.toDateString();
  const key = JSON.stringify([uid, role, dayKey]);
  const cached = getCachedAgenda<Appointment & { source?: string }>(uid, role);
  const cachedAppointments = cached?.filter((item) => item.source === 'appointment' && isToday(item.data, today));
  const [agenda, setAgenda] = useState<{ key: string; items: Appointment[]; failed: boolean } | null>(null);
  const current = agenda?.key === key ? agenda : null;
  const items = (current?.items ?? cachedAppointments ?? [])
    .filter((item) => !['cancelado', 'reagendado', 'nao_compareceu'].includes(item.status))
    .sort((a, b) => (a.horaInicio || '').localeCompare(b.horaInicio || ''));
  const loadingAgenda = !current && !items.length;

  useEffect(() => {
    let active = true;
    if (!uid) return;
    void fetchAppointmentsByDate(uid, new Date(), true).then((result) => {
      if (!active) return;
      const denied = Boolean(result.error && /permission|permissão|acesso negado/i.test(result.error));
      setAgenda({ key, items: result.data ?? (denied ? [] : cachedAppointments ?? []), failed: Boolean(result.error) });
    }).catch(() => {
      if (active) setAgenda({ key, items: cachedAppointments ?? [], failed: true });
    });
    return () => { active = false; };
  }, [uid, key]);

  return (
    <div className={styles.overview}>
      <header className={styles.heading}>
        <div>
          <p><time dateTime={`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`}>
            {today.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </time></p>
          <h1>Olá, {firstName}!</h1>
        </div>
        <Link className={styles.primary} href="/workout/create"><Barbell size={20} aria-hidden="true" /> Criar treino</Link>
      </header>

      <div className={styles.today}>
        <section className={styles.card} aria-labelledby="personal-today-heading">
          <div className={styles.cardHeading}>
            <h2 id="personal-today-heading"><CalendarDots size={20} aria-hidden="true" /> Atendimentos de hoje</h2>
            <Link href="/schedule">Abrir agenda <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          {current?.failed && <p role="status">{items.length ? 'Mostrando os últimos atendimentos disponíveis.' : 'A agenda está indisponível no momento.'}</p>}
          {items.length ? (
            <ul className={styles.appointments}>
              {items.slice(0, 3).map((item) => (
                <li key={item.id}>
                  <Link href={`/schedule/${encodeURIComponent(item.id)}`}>
                    <span className={styles.hour}>{item.horaInicio || 'Sem horário'}</span>
                    <span>
                      <strong>{item.alunoNome || item.servico || appointmentLabels[item.tipo] || 'Atendimento'}</strong>
                      <small>{item.status === 'concluido' ? 'Concluído' : item.servico || appointmentLabels[item.tipo] || 'Atendimento'}</small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : loadingAgenda ? <p role="status">Buscando atendimentos…</p>
            : !current?.failed && <p>Nenhum atendimento marcado para hoje.</p>}
        </section>

        <section className={styles.card} aria-labelledby="personal-roster-heading">
          <div className={styles.cardHeading}>
            <h2 id="personal-roster-heading">Seus alunos</h2>
            <Link href="/personal/summary">Ver resumo <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          {stats ? (
            <dl className={styles.metrics}>
              <div><dt>Cadastrados</dt><dd>{stats.total}</dd></div>
              <div><dt>Ativos</dt><dd>{stats.active}</dd></div>
              <div><dt>Novos no mês</dt><dd>{stats.newThisMonth}</dd></div>
            </dl>
          ) : (
            <p role="status">{loadingStudents ? 'Buscando seus alunos…' : 'O resumo dos alunos está indisponível.'}</p>
          )}
          {stats && studentsError && <p role="status">Mostrando o último resumo disponível.</p>}
        </section>
      </div>

      <nav className={styles.quick} aria-label="Atalhos do personal">
        {quickLinks.map(({ href, title, Icon }) => (
          <Link key={href} href={href}><Icon size={20} aria-hidden="true" />{title}</Link>
        ))}
      </nav>
    </div>
  );
}
