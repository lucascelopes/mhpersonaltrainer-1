'use client';

import { useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { formatDate, useDocumentData } from '@/lib/firestoreHooks';
import { APPOINTMENTS_COLLECTION, changeAppointmentStatus, mapAppointment, getAppointmentTypeLabel, getAppointmentStatusLabel } from '@/lib/services/scheduling';
import { getCachedAgenda } from '@/lib/agendaCache';
import { useAuth } from '@/lib/auth';
import type { Appointment } from '@/lib/types/scheduling';

import styles from './detail.module.css';

type AgendaAppointment = Appointment & { source?: string };

export default function ScheduleDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const appointmentId = useMemo(() => {
    const parts = pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    return last && last !== 'schedule' ? last : params.id;
  }, [pathname, params.id]);
  return <ScheduleDetailContent key={appointmentId} appointmentId={appointmentId} />;
}

function ScheduleDetailContent({ appointmentId }: { appointmentId: string }) {
  const { user, role } = useAuth();
  const { data, loading, error: syncError } = useDocumentData([APPOINTMENTS_COLLECTION, user?.uid ? appointmentId : '']);
  const cached = user?.uid && role
    ? getCachedAgenda<AgendaAppointment>(user.uid, role)?.find((item) => item.id === appointmentId && item.source === 'appointment')
    : null;
  const appointment = data ? mapAppointment(appointmentId, data) : loading ? cached : null;
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const pending = useRef(false);

  const waitingForPersonal = appointment?.requestedByStudent && appointment.status === 'agendado';
  const canConfirm = appointment?.status === 'agendado' && (!waitingForPersonal || role === 'admin' || appointment.personalId === user?.uid);
  const canCancel = appointment?.status === 'agendado' || appointment?.status === 'confirmado';
  const status = appointment && (waitingForPersonal ? 'Aguardando confirmação do personal' : getAppointmentStatusLabel(appointment.status));

  const saveStatus = async (next: 'confirmado' | 'cancelado') => {
    if (!data || !appointment || pending.current || syncError) return;
    if (next === 'cancelado' && !window.confirm('Cancelar este compromisso?')) return;
    pending.current = true;
    setSaving(true);
    setActionError('');
    try {
      const result = await changeAppointmentStatus(appointment.id, appointment.status, next);
      if (result.error) setActionError(result.error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <PageShell
      title={appointment?.servico || (appointment ? getAppointmentTypeLabel(appointment.tipo) : 'Compromisso')}
      breadcrumbs={[{ label: 'Agenda', href: '/schedule' }]}
    >
      {loading && !appointment && <p className="subtle" role="status">Buscando compromisso…</p>}
      {syncError && <p className="card" role="alert">Não foi possível atualizar o compromisso.</p>}
      {!loading && !syncError && !appointment && <p className="card">Compromisso indisponível.</p>}
      {appointment && (
        <section className={`card ${styles.detail}`}>
          <p className={styles.status} role="status">{status}</p>
          <dl className={styles.facts}>
            <div><dt>Data</dt><dd>{formatDate(appointment.data)}</dd></div>
            <div><dt>Horário</dt><dd>{appointment.horaInicio || '—'}{appointment.horaFim ? ` às ${appointment.horaFim}` : ''}</dd></div>
            {role === 'aluno' && appointment.personalNome && <div><dt>Personal</dt><dd>{appointment.personalNome}</dd></div>}
            {role !== 'aluno' && appointment.alunoNome && <div><dt>Aluno</dt><dd>{appointment.alunoNome}</dd></div>}
            {appointment.local && <div><dt>Local</dt><dd>{appointment.local}</dd></div>}
          </dl>
          {appointment.observacoes && (
            <div className={styles.notes}><h2>Observações</h2><p>{appointment.observacoes}</p></div>
          )}
          {actionError && <p role="alert">{actionError}</p>}
          {(canConfirm || canCancel) && (
            <div className={styles.actions}>
              {canConfirm && <button className="button" type="button" onClick={() => void saveStatus('confirmado')} disabled={!data || saving || Boolean(syncError)}>Confirmar horário</button>}
              {canCancel && <button className="button secondary" type="button" onClick={() => void saveStatus('cancelado')} disabled={!data || saving || Boolean(syncError)}>Cancelar compromisso</button>}
            </div>
          )}
        </section>
      )}
    </PageShell>
  );
}
