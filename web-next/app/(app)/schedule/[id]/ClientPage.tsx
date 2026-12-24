'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { formatDate, useDocumentData, useUserScope } from '@/lib/firestoreHooks';
import { APPOINTMENTS_COLLECTION, changeAppointmentStatus, mapAppointment, getAppointmentTypeLabel, getAppointmentStatusLabel } from '@/lib/services/scheduling';
import { getAgendaScope, getCachedAgenda, reconcileCachedAppointment } from '@/lib/agendaCache';
import { getScheduleDateKey, SCHEDULE_SYNC_TIMEOUT_MS } from '@/lib/scheduleDate';
import { useAuth } from '@/lib/auth';
import type { Appointment } from '@/lib/types/scheduling';

import styles from './detail.module.css';

type AgendaAppointment = Appointment & { source?: string };

export default function ScheduleDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const appointmentId = exportedRouteId(pathname, '/schedule', params.id);
  return <ScheduleDetailContent key={appointmentId} appointmentId={appointmentId} />;
}

function ScheduleDetailContent({ appointmentId }: { appointmentId: string }) {
  const { user, role } = useAuth();
  const { userId } = useUserScope();
  const { data, loading, error: syncError, hasSnapshot, serverConfirmed, online, refresh } = useDocumentData(
    [APPOINTMENTS_COLLECTION, user?.uid ? appointmentId : ''],
    SCHEDULE_SYNC_TIMEOUT_MS,
  );
  const uid = user?.uid || '';
  const scope = getAgendaScope(role, userId);
  const synced = useMemo(() => data ? mapAppointment(appointmentId, data) : null, [appointmentId, data]);
  const cached = uid && scope && !hasSnapshot
    ? getCachedAgenda<AgendaAppointment>(uid, scope)?.find((item) => item.id === appointmentId && item.source === 'appointment')
    : null;
  const denied = Boolean(syncError && 'code' in syncError && (syncError.code === 'permission-denied' || syncError.code === 'unauthenticated'));
  const appointment = denied ? null : synced ?? cached;
  const appointmentEnd = typeof appointment?.endAtMs === 'number' ? new Date(appointment.endAtMs) : null;
  const agendaHref = appointment ? `/schedule?date=${getScheduleDateKey(appointment.data)}` : '/schedule';
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    if (!uid || !scope) return;
    if (denied || serverConfirmed) reconcileCachedAppointment(uid, scope, appointmentId, synced);
  }, [uid, scope, appointmentId, denied, serverConfirmed, synced]);

  const waitingForPersonal = appointment?.requestedByStudent && appointment.status === 'agendado';
  const canConfirm = appointment?.status === 'agendado' && (!waitingForPersonal || role === 'admin' || appointment.personalId === user?.uid);
  const canCancel = appointment?.status === 'agendado' || appointment?.status === 'confirmado';
  const canChange = Boolean(synced && serverConfirmed && !syncError);
  const status = appointment && (waitingForPersonal ? 'Aguardando confirmação do personal' : getAppointmentStatusLabel(appointment.status));

  const saveStatus = async (next: 'confirmado' | 'cancelado') => {
    if (!canChange || !synced || pending.current) return;
    if (next === 'cancelado' && !window.confirm('Cancelar este compromisso?')) return;
    pending.current = true;
    setSaving(true);
    setActionError('');
    try {
      const result = await changeAppointmentStatus(synced.id, synced.status, next);
      if (result.error) setActionError(result.error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <PageShell
      title={appointment?.servico || (appointment ? getAppointmentTypeLabel(appointment.tipo) : 'Compromisso')}
      breadcrumbs={[{ label: 'Agenda', href: agendaHref }]}
    >
      {loading && !appointment && <p className="subtle" role="status">Buscando compromisso…</p>}
      {(syncError || !online) && (
        <div className={`card ${styles.detail}`} role="status">
          <p>{!online ? 'Sem conexão para atualizar o compromisso.' : 'Não foi possível atualizar o compromisso.'}
            {appointment && ' Mostrando o último horário disponível.'}</p>
          {online && <div><button className="button secondary" type="button" onClick={refresh}>Tentar novamente</button></div>}
        </div>
      )}
      {!loading && !syncError && online && !appointment && <p className="card">Compromisso indisponível.</p>}
      {appointment && (
        <section className={`card ${styles.detail}`}>
          <p className={styles.status} role="status">{status}</p>
          <dl className={styles.facts}>
            <div><dt>Data</dt><dd>{formatDate(appointment.data)}</dd></div>
            <div>
              <dt>Horário</dt>
              <dd>
                {appointment.horaInicio || '—'}
                {appointment.horaFim ? ` às ${appointment.horaFim}` : ''}
                {appointmentEnd && getScheduleDateKey(appointmentEnd) !== getScheduleDateKey(appointment.data)
                  ? ` de ${formatDate(appointmentEnd)}` : ''}
              </dd>
            </div>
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
              {canConfirm && <button className="button" type="button" onClick={() => void saveStatus('confirmado')} disabled={!canChange || saving}>Confirmar horário</button>}
              {canCancel && <button className="button secondary" type="button" onClick={() => void saveStatus('cancelado')} disabled={!canChange || saving}>Cancelar compromisso</button>}
            </div>
          )}
        </section>
      )}
    </PageShell>
  );
}
