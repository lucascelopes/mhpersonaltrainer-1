'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { doc, getDocFromServer } from 'firebase/firestore';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { useUserScope } from '@/lib/firestoreHooks';
import { clearAgendaCache } from '@/lib/agendaCache';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { createAppointment, fetchAppointmentsByDate, getAppointmentTypeLabel } from '@/lib/services/scheduling';
import { firestoreService } from '@/lib/services/firestoreService';
import { parseScheduleDate } from '@/lib/scheduleDate';
import type { Appointment, AppointmentType } from '@/lib/types/scheduling';
import styles from './page.module.css';

const types: AppointmentType[] = ['treino', 'avaliacao', 'consulta', 'acompanhamento', 'online', 'presencial'];
const inactiveStatuses = ['cancelado', 'reagendado', 'nao_compareceu'];
const isEnabled = (value: unknown) => value === true || value === 'true' || value === 1;
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const isUid = (value: string) => Boolean(value && !value.includes('/'));
const hasConflict = (appointments: Appointment[], start: string, end: string) => appointments.some((item) =>
  !inactiveStatuses.includes(item.status) && validTime(item.horaInicio || '') && validTime(item.horaFim || '')
  && start < item.horaFim && item.horaInicio < end,
);

export default function ScheduleCreatePage() {
  const { user, role } = useAuth();
  const { userId } = useUserScope();
  const params = useSearchParams();
  const isPersonal = role === 'personal' || role === 'professor';
  const isStudent = role === 'aluno';
  const isAdmin = role === 'admin';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '');
  const [type, setType] = useState<AppointmentType>('treino');
  const [date, setDate] = useState(() => params.get('date') || '');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [notes, setNotes] = useState('');
  const [studentInput, setStudentInput] = useState<string | null>(null);
  const [personalInput, setPersonalInput] = useState('');
  const [legacyPersonal, setLegacyPersonal] = useState<{ code: string; id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState('');
  const pending = useRef(false);

  const personalCode = String(user?.codigoPersonal || '').trim();
  const legacy = legacyPersonal?.code === personalCode ? legacyPersonal : null;
  const linkedPersonalId = user?.personalAccountId || legacy?.id || '';
  const linkedPersonalName = user?.nameDoSeuPersonal || legacy?.name || 'Seu personal vinculado';
  const requestedStudent = studentInput ?? params.get('studentId') ?? (isAdmin ? userId : '');
  const rosterStudent = roster.students.find((student) => (student.uid || student.id) === requestedStudent);
  const studentId = isPersonal ? rosterStudent?.uid || rosterStudent?.id || '' : isStudent ? user?.uid || '' : requestedStudent.trim();
  const personalId = isPersonal ? user?.uid || '' : isStudent ? linkedPersonalId : personalInput.trim();

  useEffect(() => {
    if (!isStudent || user?.personalAccountId || !personalCode || personalCode === '0') return;
    let active = true;
    void firestoreService.getPersonalProfileByCode(personalCode).then((profile) => {
      if (active) setLegacyPersonal({ code: personalCode, id: profile?.uid || '', name: profile?.displayName || '' });
    }).catch(() => {
      if (active) setLegacyPersonal({ code: personalCode, id: '', name: '' });
    });
    return () => { active = false; };
  }, [isStudent, personalCode, user?.personalAccountId]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current || savedId || !user?.uid || !(isPersonal || isStudent || isAdmin)) return;
    const appointmentDate = parseScheduleDate(date);
    if (!appointmentDate || !validTime(start) || !validTime(end) || end <= start) {
      setError('Informe uma data válida e um horário de fim posterior ao início.');
      return;
    }
    const startsAt = new Date(appointmentDate);
    const [hours, minutes] = start.split(':').map(Number);
    startsAt.setHours(hours, minutes);
    if (isStudent && startsAt.getTime() <= Date.now()) {
      setError('Solicite um horário futuro.');
      return;
    }
    if (!isUid(studentId) || !isUid(personalId) || studentId === personalId) {
      setError('Selecione um aluno e um personal válidos.');
      return;
    }

    pending.current = true;
    setSaving(true);
    setError('');
    try {
      let studentName = isStudent ? user.displayName : rosterStudent?.nome || 'Aluno';
      let personalName = isStudent ? linkedPersonalName : user.displayName;
      if (isPersonal) {
        const currentStudents = await firestoreService.getAlunosDoPersonal(user.uid, { throwOnError: true });
        const student = currentStudents.find((item) => (item.uid || item.id) === studentId);
        if (!student) {
          roster.retry();
          setError('Esse aluno não está mais vinculado à sua conta.');
          return;
        }
        studentName = student.nome;
      }
      if (isAdmin) {
        const [student, personal] = await Promise.all([studentId, personalId].map((id) => getDocFromServer(doc(db, 'users', id))));
        const studentAccount = student.data();
        const personalAccount = personal.data();
        if (!studentAccount || [studentAccount.admin, studentAccount.academyAccount, studentAccount.professorAccount].some(isEnabled)
          || !personalAccount || !isEnabled(personalAccount.professorAccount)) {
          setError('Confira os UIDs. O compromisso precisa de um aluno e um personal.');
          return;
        }
        studentName = studentAccount.displayName || studentAccount.display_name || 'Aluno';
        personalName = personalAccount.displayName || personalAccount.display_name || 'Personal';
      }

      const checks = await Promise.all([
        ...(!isStudent ? [fetchAppointmentsByDate(personalId, appointmentDate, true)] : []),
        ...(!isPersonal ? [fetchAppointmentsByDate(studentId, appointmentDate)] : []),
      ]);
      if (checks.some((check) => check.error || !check.data)) {
        setError('Não foi possível conferir os horários. Tente novamente.');
        return;
      }
      if (checks.some((check) => hasConflict(check.data || [], start, end))) {
        setError('Já existe um compromisso nesse intervalo. Escolha outro horário.');
        return;
      }

      const result = await createAppointment({
        alunoId: studentId,
        personalId,
        alunoNome: studentName || 'Aluno',
        personalNome: personalName || 'Personal',
        data: appointmentDate,
        horaInicio: start,
        horaFim: end,
        tipo: type,
        status: 'agendado',
        requestedByStudent: isStudent,
        observacoes: notes.trim(),
      });
      if (result.error || !result.data) {
        setError('Não foi possível salvar o compromisso. Os dados foram mantidos para uma nova tentativa.');
        return;
      }
      clearAgendaCache();
      setSavedId(result.data);
    } catch {
      setError('Não foi possível salvar o compromisso. Tente novamente.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <PageShell
      title={isStudent ? 'Solicitar horário' : 'Novo compromisso'}
      breadcrumbs={[{ label: 'Agenda', href: '/schedule' }]}
    >
      {!(isPersonal || isStudent || isAdmin) ? (
        <div className="card"><p>Esse perfil não cria compromissos nesta agenda.</p><Link href="/schedule">Voltar à agenda</Link></div>
      ) : savedId ? (
        <section className={'card ' + styles.form}>
          <h2 role="status">{isStudent ? 'Solicitação registrada' : 'Compromisso salvo'}</h2>
          {isStudent && <p>O horário ainda precisa da confirmação do personal.</p>}
          <Link className="button" href={'/schedule?date=' + encodeURIComponent(date)}>Ver o dia na agenda</Link>
          <Link href={'/schedule/' + encodeURIComponent(savedId)}>Abrir compromisso</Link>
        </section>
      ) : (
        <form className={'card ' + styles.form} onSubmit={handleSubmit}>
          {isStudent && (
            <div>
              <strong>{linkedPersonalName}</strong>
              <p>{linkedPersonalId ? 'O horário solicitado fica pendente até a confirmação do personal.'
                : !personalCode || personalCode === '0' ? 'Vincule um personal para solicitar um horário.'
                : !legacy ? 'Buscando seu personal…'
                : 'Não foi possível identificar o personal vinculado. Confira seu vínculo antes de continuar.'}</p>
              {!linkedPersonalId && (!personalCode || personalCode === '0' || legacy) && <Link href="/personal/change-code">Conferir vínculo</Link>}
            </div>
          )}
          {isPersonal && (
            <div>
              <label>
                Aluno
                <select required value={studentId} disabled={saving || !roster.students.length} onChange={(event) => setStudentInput(event.target.value)}>
                  <option value="">Selecione um aluno</option>
                  {roster.students.map((student) => <option key={student.id} value={student.uid || student.id}>{student.nome}</option>)}
                </select>
              </label>
              {roster.error && <p role="status">{roster.error} <button type="button" className="button secondary" onClick={roster.retry}>Atualizar lista</button></p>}
              {roster.loading && !roster.students.length && <p role="status">Buscando alunos…</p>}
            </div>
          )}
          {isAdmin && (
            <div className={styles.times}>
              <label>UID do aluno<input required value={requestedStudent} disabled={saving} onChange={(event) => setStudentInput(event.target.value)} /></label>
              <label>UID do personal<input required value={personalInput} disabled={saving} onChange={(event) => setPersonalInput(event.target.value)} /></label>
            </div>
          )}
          <label>
            Tipo de compromisso
            <select value={type} onChange={(event) => setType(event.target.value as AppointmentType)} disabled={saving}>
              {types.map((item) => <option key={item} value={item}>{getAppointmentTypeLabel(item)}</option>)}
            </select>
          </label>
          <label>Data<input type="date" required value={date} disabled={saving} onChange={(event) => setDate(event.target.value)} /></label>
          <div className={styles.times}>
            <label>Início<input type="time" required value={start} disabled={saving} onChange={(event) => setStart(event.target.value)} /></label>
            <label>Fim<input type="time" required value={end} disabled={saving} onChange={(event) => setEnd(event.target.value)} /></label>
          </div>
          <label>Observações<textarea rows={3} value={notes} disabled={saving} onChange={(event) => setNotes(event.target.value)} /></label>
          {error && <p role="alert">{error}</p>}
          <button className="button" type="submit" disabled={saving || !studentId || !personalId}>
            {saving ? 'Salvando…' : isStudent ? 'Solicitar horário' : 'Salvar compromisso'}
          </button>
        </form>
      )}
    </PageShell>
  );
}
