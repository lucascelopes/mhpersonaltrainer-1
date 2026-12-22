'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { fetchAppointmentById, confirmAppointment, cancelAppointment } from '@/lib/services/scheduling';
import { getCachedAgenda, rememberAgenda } from '@/lib/agendaCache';
import { useAuth } from '@/lib/auth';
import type { Appointment, AppointmentStatus } from '@/lib/types/scheduling';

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
  const { userId } = useUserScope();
  const { user, role } = useAuth();
  const getCachedAppointment = () => user?.uid && role
    ? getCachedAgenda<AgendaAppointment>(user.uid, role)?.find((item) => item.id === appointmentId && item.source === 'appointment') || null
    : null;
  const [appointment, setAppointment] = useState<Appointment | null>(() => getCachedAppointment());
  const [loading, setLoading] = useState(() => !getCachedAppointment());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      const cached = getCachedAppointment();
      setAppointment(cached);
      setLoading(!cached);
      setError('');
      if (!userId) {
        if (role) {
          setLoading(false);
          setError('Usuario nao encontrado.');
        }
        return;
      }
      const result = await fetchAppointmentById(appointmentId);
      if (!active) return;
      if (result.data) {
        setAppointment(result.data);
      } else if (!cached || result.error === 'Agendamento não encontrado') {
        setAppointment(null);
        setError(result.error || 'Horario nao encontrado.');
      }
      setLoading(false);
    };
    load();
    return () => {
      active = false;
    };
  }, [appointmentId, userId, user?.uid, role]);

  const rememberStatus = (status: AppointmentStatus) => {
    if (!user?.uid || !role) return;
    const cached = getCachedAgenda<AgendaAppointment>(user.uid, role);
    if (cached) rememberAgenda(user.uid, role, cached.map((item) => item.id === appointmentId && item.source === 'appointment' ? { ...item, status } : item));
  };

  const handleConfirm = async () => {
    if (!userId || !appointment) return;
    setSaving(true);
    const result = await confirmAppointment(appointment.id);
    if (result.error) {
      setError(result.error);
      setSaving(false);
      return;
    }
    setError('');
    setAppointment({ ...appointment, status: 'confirmado' });
    rememberStatus('confirmado');
    setSaving(false);
  };

  const handleCancel = async () => {
    if (!userId || !appointment) return;
    setSaving(true);
    const result = await cancelAppointment(appointment.id);
    if (result.error) {
      setError(result.error);
      setSaving(false);
      return;
    }
    setError('');
    setAppointment({ ...appointment, status: 'cancelado' });
    rememberStatus('cancelado');
    setSaving(false);
  };

  return (
    <PageShell
      title={`Horario ${appointmentId}`}
      description="Detalhes do horario agendado."
      breadcrumbs={[{ label: 'Agenda', href: '/schedule' }]}
    >
      {loading && <p className="subtle">Carregando...</p>}
      {error && <p style={{ color: '#c0392b' }}>{error}</p>}
      {appointment && (
        <div className="card">
          <p><strong>Tipo:</strong> {appointment.tipo}</p>
          <p><strong>Status:</strong> {appointment.status}</p>
          <p><strong>Data:</strong> {formatDate(appointment.data)}</p>
          <p><strong>Inicio:</strong> {appointment.horaInicio}</p>
          <p><strong>Fim:</strong> {appointment.horaFim}</p>
          {appointment.observacoes && (
            <p style={{ marginTop: 8 }}><strong>Observacoes:</strong> {appointment.observacoes}</p>
          )}
          <div style={{ marginTop: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="button" type="button" onClick={handleConfirm} disabled={saving}>
              Confirmar
            </button>
            <button className="button secondary" type="button" onClick={handleCancel} disabled={saving}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </PageShell>
  );
}
