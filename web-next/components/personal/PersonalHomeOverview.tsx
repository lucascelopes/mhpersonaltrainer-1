'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Barbell, CalendarDots, ClipboardText, CurrencyDollar, FileText, UsersThree } from '@phosphor-icons/react';
import { clearAgendaCache, getCachedAgenda, getCachedPersonalToday, rememberPersonalToday, type PersonalTodayItem } from '@/lib/agendaCache';
import { firestoreHelpers, useCollectionData } from '@/lib/firestoreHooks';
import { APPOINTMENTS_COLLECTION, mapAppointment } from '@/lib/services/scheduling';
import { parseScheduleDate } from '@/lib/scheduleDate';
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

const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function summarizeToday(appointments: Appointment[], day: string): PersonalTodayItem[] {
  return appointments
    .filter((item) => localDay(item.data) === day && !['cancelado', 'reagendado', 'nao_compareceu'].includes(item.status))
    .sort((left, right) => (left.horaInicio || '99:99').localeCompare(right.horaInicio || '99:99', 'pt-BR', { numeric: true }))
    .slice(0, 3)
    .map((item) => ({
      id: item.id,
      hour: item.horaInicio || 'Sem horário',
      title: item.alunoNome || item.servico || appointmentLabels[item.tipo] || 'Atendimento',
      detail: item.status === 'concluido' ? 'Concluído' : item.servico || appointmentLabels[item.tipo] || 'Atendimento',
    }));
}

export default function PersonalHomeOverview({ uid, role, firstName, stats, loadingStudents, studentsError }: Props) {
  const [day, setDay] = useState(() => localDay(new Date()));
  const filters = useMemo(() => uid ? [firestoreHelpers.where('personalId', '==', uid)] : [], [uid]);
  const { data, hasSnapshot, loading, error, pendingWrites, refresh } =
    useCollectionData(uid ? [APPOINTMENTS_COLLECTION] : [], filters);
  const liveItems = useMemo(() => summarizeToday(data.filter((row) => row.data != null)
    .map((row) => mapAppointment(row.id, row)), day), [data, day]);
  const denied = error && 'code' in error && ['permission-denied', 'unauthenticated'].includes(String(error.code));
  const cached = !denied && !hasSnapshot ? getCachedPersonalToday(uid, role, day)
    ?? summarizeToday((getCachedAgenda<Appointment & { source?: string }>(uid, role) || [])
      .filter((item) => item.source === 'appointment'), day) : [];
  const items = denied ? [] : hasSnapshot ? liveItems : cached;

  useEffect(() => {
    const updateDay = () => setDay(localDay(new Date()));
    const nextDay = new Date();
    nextDay.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(updateDay, Math.max(0, nextDay.getTime() - Date.now()) + 50);
    window.addEventListener('focus', updateDay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', updateDay);
    };
  }, [day]);

  useEffect(() => {
    if (denied) {
      clearAgendaCache();
    } else if (hasSnapshot && !pendingWrites && !error) {
      rememberPersonalToday(uid, role, day, liveItems);
    }
  }, [day, denied, error, hasSnapshot, liveItems, pendingWrites, role, uid]);

  return (
    <div className={styles.overview}>
      <header className={styles.heading}>
        <div>
          <p><time dateTime={day}>
            {parseScheduleDate(day)?.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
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
          {error && (
            <div className={styles.notice}>
              <p role="status">{items.length ? 'Mostrando os últimos atendimentos disponíveis.' : 'A agenda está indisponível no momento.'}</p>
              {!denied && <button type="button" onClick={refresh} className={styles.retry}>Tentar novamente</button>}
            </div>
          )}
          {items.length ? (
            <ul className={styles.appointments}>
              {items.map((item) => (
                <li key={item.id}>
                  <Link href={`/schedule/${encodeURIComponent(item.id)}`}>
                    <span className={styles.hour}>{item.hour}</span>
                    <span>
                      <strong>{item.title}</strong>
                      {item.detail !== item.title && <small>{item.detail}</small>}
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : loading ? <p role="status">Buscando atendimentos…</p>
            : !error && <p>Nenhum atendimento marcado para hoje.</p>}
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
