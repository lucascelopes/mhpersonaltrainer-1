'use client';

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { doc, getDocFromServer } from 'firebase/firestore';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { clearAgendaCache } from '@/lib/agendaCache';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { createAppointment, fetchAppointmentsByDate, hasAppointmentConflict, getAppointmentTypeLabel } from '@/lib/services/scheduling';
import { confirmLinkedStudent, firestoreService } from '@/lib/services/firestoreService';
import { parseScheduleDate } from '@/lib/scheduleDate';
import type { AppointmentType } from '@/lib/types/scheduling';
import styles from './page.module.css';

const types: AppointmentType[] = ['treino', 'avaliacao', 'consulta', 'acompanhamento', 'online', 'presencial'];
const isEnabled = (value: unknown) => value === true || value === 'true' || value === 1;
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const isUid = (value: string) => Boolean(value && !value.includes('/'));

type DirectoryProfile = {
  id: string;
  displayName?: string;
  display_name?: string;
  email?: string;
  accountType?: string;
  admin?: unknown;
  academyAccount?: unknown;
  professorAccount?: unknown;
  acessoSuspenso?: unknown;
  personalAccountId?: unknown;
  personalAccount?: unknown;
  nameDoSeuPersonal?: unknown;
};

function directoryRole(profile?: Omit<DirectoryProfile, 'id'>) {
  const type = String(profile?.accountType || '').trim().toLowerCase();
  if (!profile || isEnabled(profile.admin) || isEnabled(profile.academyAccount) ||
      type === 'admin' || type === 'academy' || type === 'academia') return null;
  const linkedStudent = type === 'aluno' || profile.personalAccountId || profile.personalAccount || profile.nameDoSeuPersonal;
  return !linkedStudent && (type === 'personal' || isEnabled(profile.professorAccount)) ? 'personal' : 'aluno';
}

function profileName(profile: Omit<DirectoryProfile, 'id'>, fallback: string) {
  return profile.displayName?.trim() || profile.display_name?.trim() || profile.email?.trim() || fallback;
}

const normalizeSearch = (value: string) => value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function ParticipantPicker({ label, profiles, selected, onSelect, disabled, loading }: {
  label: 'Aluno' | 'Personal';
  profiles: DirectoryProfile[];
  selected?: DirectoryProfile;
  onSelect: (id: string) => void;
  disabled: boolean;
  loading: boolean;
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const term = normalizeSearch(search);
  const results = term.length < 2 ? [] : profiles.filter((profile) =>
    [profileName(profile, ''), profile.email, profile.id].some((value) => value && normalizeSearch(value).includes(term)),
  );

  return (
    <fieldset className={styles.participant} disabled={disabled}>
      <legend>{label}</legend>
      {selected ? (
        <div className={styles.selection}>
          <div><strong>{profileName(selected, label)}</strong>{selected.email && <small>{selected.email}</small>}</div>
          <button type="button" className="button secondary" aria-label={`Trocar ${label.toLowerCase()}`} onClick={() => onSelect('')}>Trocar</button>
        </div>
      ) : (
        <>
          <label htmlFor={id}>Buscar {label.toLowerCase()} por nome ou e-mail</label>
          <input id={id} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          {term.length >= 2 && (
            results.length > 0 ? (
              <>
                <ul className={styles.results} aria-label={`Resultados de ${label.toLowerCase()}`}>
                  {results.slice(0, 6).map((profile) => (
                    <li key={profile.id}>
                      <button type="button" onClick={() => { setSearch(''); onSelect(profile.id); }}>
                        <strong>{profileName(profile, label)}</strong>
                        {profile.email && <small>{profile.email}</small>}
                        {isEnabled(profile.acessoSuspenso) && <small>Suspenso</small>}
                      </button>
                    </li>
                  ))}
                </ul>
                {results.length > 6 && <small>Digite mais caracteres para refinar a busca.</small>}
              </>
            ) : <p role="status">{loading ? 'Buscando usuários…' : 'Nenhum resultado para esta busca.'}</p>
          )}
        </>
      )}
    </fieldset>
  );
}

export default function ScheduleCreatePage() {
  const { user, role } = useAuth();
  const { userId } = useUserScope();
  const params = useSearchParams();
  const isPersonal = role === 'personal' || role === 'professor';
  const isStudent = role === 'aluno';
  const isAdmin = role === 'admin';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '');
  const directory = useCollectionData<DirectoryProfile>(isAdmin ? ['users'] : []);
  const studentProfiles = useMemo(() => directory.data.filter((profile) => directoryRole(profile) === 'aluno'), [directory.data]);
  const personalProfiles = useMemo(() => directory.data.filter((profile) => directoryRole(profile) === 'personal'), [directory.data]);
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
  const adminStudent = studentProfiles.find((profile) => profile.id === requestedStudent);
  const adminPersonal = personalProfiles.find((profile) => profile.id === personalInput);
  const studentId = isPersonal ? rosterStudent?.uid || rosterStudent?.id || '' : isStudent ? user?.uid || '' : adminStudent?.id || '';
  const personalId = isPersonal ? user?.uid || '' : isStudent ? linkedPersonalId : adminPersonal?.id || '';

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
    if (!navigator.onLine) {
      setError('Reconecte-se para conferir os horários e salvar. Os dados do formulário foram mantidos.');
      return;
    }

    pending.current = true;
    setSaving(true);
    setError('');
    try {
      let studentName = isStudent ? user.displayName : rosterStudent?.nome || 'Aluno';
      let personalName = isStudent ? linkedPersonalName : user.displayName;
      if (isPersonal) {
        let student: { nome: string } | null | undefined;
        try {
          if (rosterStudent?.vinculoDireto) {
            student = await confirmLinkedStudent(user.uid, studentId);
          } else {
            // Older rosters can contain students linked only through the professional's invite code.
            const students = await firestoreService.getAlunosDoPersonal(user.uid, { throwOnError: true });
            student = students.find((item) => (item.uid || item.id) === studentId);
          }
        } catch (lookupError) {
          if ((lookupError as { code?: string })?.code !== 'permission-denied') {
            setError('Não foi possível confirmar o vínculo agora. Os dados do formulário foram mantidos.');
            return;
          }
        }
        if (!student) {
          roster.retry();
          setStudentInput('');
          setError('Esse aluno não está mais vinculado à sua conta.');
          return;
        }
        studentName = student.nome;
      }
      if (isAdmin) {
        const [student, personal] = await Promise.all([studentId, personalId].map((id) => getDocFromServer(doc(db, 'users', id))));
        const studentAccount = student.data();
        const personalAccount = personal.data();
        if (!studentAccount || directoryRole(studentAccount) !== 'aluno' ||
            !personalAccount || directoryRole(personalAccount) !== 'personal') {
          setError('Um dos cadastros mudou. Selecione novamente o aluno e o personal.');
          return;
        }
        studentName = profileName(studentAccount, 'Aluno');
        personalName = profileName(personalAccount, 'Personal');
      }

      const checks = await Promise.all([
        ...(!isStudent ? [fetchAppointmentsByDate(personalId, appointmentDate, true)] : []),
        ...(!isPersonal ? [fetchAppointmentsByDate(studentId, appointmentDate)] : []),
      ]);
      if (checks.some((check) => check.error || !check.data)) {
        setError('Não foi possível conferir os horários. Tente novamente.');
        return;
      }
      if (checks.some((check) => hasAppointmentConflict(check.data || [], start, end))) {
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
              {!roster.loading && !roster.error && !roster.students.length && (
                <p>Nenhum aluno vinculado. <Link href="/students#convite">Ver convites em Alunos</Link></p>
              )}
            </div>
          )}
          {isAdmin && (
            <>
              {directory.loading && !directory.data.length && <p role="status">Buscando usuários…</p>}
              {directory.error && <p role="alert">Não foi possível atualizar a lista de usuários. <button type="button" className="button secondary" onClick={() => window.location.reload()}>Recarregar página</button></p>}
              <ParticipantPicker label="Aluno" profiles={studentProfiles} selected={adminStudent} onSelect={setStudentInput} disabled={saving} loading={directory.loading} />
              <ParticipantPicker label="Personal" profiles={personalProfiles} selected={adminPersonal} onSelect={setPersonalInput} disabled={saving} loading={directory.loading} />
            </>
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
