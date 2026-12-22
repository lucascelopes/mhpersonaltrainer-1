'use client';

import Link from 'next/link';
import { latestWorkoutExecution, workoutStatusOn } from '@/lib/workoutExecution';
import { useId, useMemo, useState } from 'react';
import type { Aluno } from '@/lib/services/firestoreService';
import type { UserWorkout } from '@/lib/types/workout';
import type { FeedbackItem } from '@/lib/types/feedback';
import './PersonalWorkoutsDashboard.css';

type Props = {
  students: Aluno[];
  selectedStudent: Aluno | null;
  selectedStudentId: string;
  archivedHref: string;
  onSelectStudent: (id: string) => void;
  unavailableSelection: boolean;
  workouts: UserWorkout[];
  loadingStudents: boolean;
  studentsError: string | null;
  loadingWorkouts: boolean;
  workoutsOffline: boolean;
  workoutsError: string;
  onRetryWorkouts: () => void;
  feedbacks: FeedbackItem[];
  loadingFeedbacks: boolean;
  feedbacksError: boolean;
  onAssistant: (prompt: string) => void;
};

const weekday = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

const initials = (value?: string) =>
  (value || 'MH')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

const dayKey = (name: string) => name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim().slice(0, 3);

const displayDate = (date: Date) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })
    .format(date)
    .replace('.', '');

const workoutDuration = (workout: UserWorkout) => {
  const duration = String(workout.duracao ?? '').trim();
  if (!duration) return 'Duração não informada';
  return /^\d+$/.test(duration) ? `${duration} min` : duration;
};

const workoutExercises = (workout: UserWorkout) => Array.isArray(workout.treino) ? workout.treino.length : 0;

const isCompletedOn = (workout: UserWorkout, date: Date) => workoutStatusOn(workout, date) === 'completed';

const recentTime = (workout: UserWorkout) =>
  (workout.updatedAt ?? workout.createdAt)?.getTime() || 0;

const fullDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

export default function PersonalWorkoutsDashboard({
  students,
  selectedStudent,
  selectedStudentId,
  archivedHref,
  onSelectStudent,
  unavailableSelection,
  workouts,
  loadingStudents,
  studentsError,
  loadingWorkouts,
  workoutsOffline,
  workoutsError,
  onRetryWorkouts,
  feedbacks,
  loadingFeedbacks,
  feedbacksError,
  onAssistant,
}: Props) {
  const listId = useId();
  const [expandedStudentId, setExpandedStudentId] = useState('');
  const showAll = Boolean(selectedStudentId && expandedStudentId === selectedStudentId);
  const orderedWorkouts = useMemo(() => [...workouts].sort((first, second) =>
    recentTime(second) - recentTime(first) ||
    (first.nomeDoTreino || '').localeCompare(second.nomeDoTreino || '', 'pt-BR')
  ), [workouts]);
  const week = useMemo(() => {
    const today = new Date();
    const mondayOffset = (today.getDay() + 6) % 7;
    const monday = new Date(today);
    monday.setDate(today.getDate() - mondayOffset);
    return weekday.map((label, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const assigned = orderedWorkouts.filter((workout) => {
        const assignedDays = workout.diasDaSemana || [];
        return assignedDays.some((day) => dayKey(String(day)) === dayKey(label));
      });
      return { label, date, assigned };
    });
  }, [orderedWorkouts]);

  const completedByDay = week.map((day) => workouts.filter((workout) => isCompletedOn(workout, day.date)).length);
  const maxCompletedByDay = Math.max(0, ...completedByDay);
  const feedback = feedbacks[0];
  const firstName = selectedStudent?.nome?.split(' ')[0] || 'seu aluno';
  const studentQuery = selectedStudentId ? `?studentId=${encodeURIComponent(selectedStudentId)}` : '';
  const pendingStudentLink = selectedStudent?.vinculoDireto === false;
  const createQuery = selectedStudent?.vinculoDireto === true && selectedStudent.status === 'ativo'
    ? `?studentId=${encodeURIComponent(selectedStudent.id)}` : '';
  const workoutUrl = (id: string) => `/workout/${encodeURIComponent(id)}${studentQuery}`;

  return (
    <div className="personal-workouts-page">
      <section className="personal-workouts-hero">
        <div>
          <h1>Treinos</h1>
        </div>
        {!pendingStudentLink && <Link href={`/workout/create${createQuery}`} className="personal-workouts-primary">Criar treino</Link>}
      </section>

      <section className="personal-workouts-focus">
        <div className="personal-workouts-board">
          <div className="personal-workouts-student-select">
            <div className="personal-workouts-avatar large">
              {selectedStudent?.photoUrl ? <img src={selectedStudent.photoUrl} alt="" /> : <span>{initials(selectedStudent?.nome)}</span>}
            </div>
            <div className="personal-workouts-student-copy">
              <strong>{selectedStudent?.nome || (loadingStudents ? 'Carregando alunos...' : 'Selecione um aluno')}</strong>
              {pendingStudentLink && <span>Vínculo a confirmar</span>}
              {selectedStudent?.status === 'inativo' && <span>Aluno inativo</span>}
              {unavailableSelection && <span role="status">O aluno deste link está indisponível. Selecione outro aluno.</span>}
            </div>
            <label className="sr-only" htmlFor="workouts-student-select">Trocar aluno</label>
            <select
              id="workouts-student-select"
              value={selectedStudentId}
              onChange={(event) => onSelectStudent(event.target.value)}
              disabled={loadingStudents || !students.length}
            >
              {!selectedStudent && <option value="">{loadingStudents ? 'Buscando alunos…' : students.length ? 'Selecione um aluno' : studentsError ? 'Alunos indisponíveis' : 'Nenhum aluno ativo'}</option>}
              {students.map((student) => <option key={student.id} value={student.id}>{student.nome}{student.vinculoDireto === false ? ' (vínculo a confirmar)' : student.status === 'inativo' ? ' (inativo)' : ''}</option>)}
            </select>
          </div>

          <div className="personal-workouts-resources">
            <Link href={`/workout/templates${createQuery}`} className="button secondary sm">Modelos de treino</Link>
            <Link href="/workout/categories" className="button secondary sm">Biblioteca de exercícios</Link>
            {!pendingStudentLink && <Link href={archivedHref} className="button secondary sm">Treinos arquivados</Link>}
          </div>
          {pendingStudentLink ? (
            <div className="personal-workouts-week-card personal-workouts-week-empty" role="status">
              <strong>Confirme o vínculo para ver os treinos</strong>
              <span>O aluno precisa abrir o convite e confirmar na própria conta.</span>
              <Link href="/students#convite" className="button secondary">Abrir convite em Alunos</Link>
            </div>
          ) : <div className="personal-workouts-week-card">
            <div className="personal-workouts-week-head">
              <div>
                <h2>Semana de treino</h2>
                <p>{selectedStudent ? `Plano ativo de ${firstName}` : 'Organize os treinos programados ao longo da semana.'}</p>
              </div>
            </div>
            {selectedStudent && workoutsOffline && (
              <p className="subtle" role="status">
                {workouts.length ? 'Sem conexão. Mostrando a última lista disponível.' : 'Conecte-se para atualizar os treinos deste aluno.'}
              </p>
            )}
            {selectedStudent && workoutsError && !workoutsOffline && (
              <div className="personal-workouts-week-empty" role="status">
                <strong>{workoutsError}</strong>
                {workouts.length > 0 && <span>Mostrando a última lista disponível.</span>}
                <button type="button" className="button secondary" onClick={onRetryWorkouts}>Tentar novamente</button>
              </div>
            )}
            <div className={`personal-workouts-week-grid${selectedStudent && !loadingWorkouts && (!workoutsError || workouts.length) ? '' : ' is-empty'}`}>
              {loadingStudents ? (
                <div className="personal-workouts-week-empty" role="status">
                  <strong>Carregando alunos</strong>
                  <span>O plano semanal aparecerá assim que a lista estiver pronta.</span>
                </div>
              ) : studentsError && !selectedStudent ? (
                <div className="personal-workouts-week-empty" role="alert">
                  <strong>Não foi possível carregar os alunos</strong>
                  <span>Atualize a página para tentar novamente.</span>
                </div>
              ) : selectedStudent && loadingWorkouts && workoutsOffline ? null
              : selectedStudent && loadingWorkouts ? (
                <div className="personal-workouts-week-empty" role="status">
                  <strong>Carregando plano semanal</strong>
                  <span>Buscando os treinos de {firstName}.</span>
                </div>
              ) : selectedStudent && workoutsError && !workouts.length ? null
              : selectedStudent ? week.map(({ label, date, assigned }) => (
                <article key={label} className={`personal-workouts-day${assigned.length ? '' : ' is-rest'}${date.toDateString() === new Date().toDateString() ? ' is-today' : ''}`} aria-label={`${label}, ${displayDate(date)}`}>
                  <small>{label}<em>{displayDate(date)}</em></small>
                  {assigned.length ? assigned.map((workout) => {
                    const status = workoutStatusOn(workout, date);
                    return (
                      <Link key={workout.id} href={workoutUrl(workout.id)}>
                        <strong>{workout.nomeDoTreino || 'Treino'}</strong>
                        <span>{workoutExercises(workout)} exercícios</span>
                        <footer className={status ? undefined : "is-unrecorded"}>
                          <span>{workoutDuration(workout)}</span>
                          {status === 'completed' && <b>Concluído</b>}
                          {status === 'partial' && <b className="is-partial">Execução parcial</b>}
                        </footer>
                      </Link>
                    );
                  }) : (
                    <div><strong>Sem treino</strong></div>
                  )}
                </article>
              )) : (
                <div className="personal-workouts-week-empty" role="status">
                  <strong>Nenhum aluno selecionado</strong>
                  <span>O plano semanal aparecerá aqui depois da seleção.</span>
                </div>
              )}
            </div>
          </div>}
        </div>
      </section>

      {!pendingStudentLink && <>
      <section className="personal-workouts-recent">
        <div className="personal-workouts-section-heading">
          <div>
            <h2>{selectedStudent ? `Treinos de ${firstName}` : 'Treinos do aluno'}</h2>
          </div>
          <div className="personal-workouts-recent-actions">
            <Link href={selectedStudent ? `/workout/aerobico?studentId=${encodeURIComponent(selectedStudent.id)}` : '/workout/aerobico'}>Cárdio</Link>
            {selectedStudent && <Link href={`/students/${encodeURIComponent(selectedStudent.id)}`}>Ver ficha</Link>}
          </div>
        </div>
        {loadingStudents ? (
          <p className="personal-workouts-empty" role="status">Carregando alunos...</p>
        ) : studentsError && !selectedStudent ? (
          <p className="personal-workouts-empty" role="alert">Não foi possível carregar os alunos. Atualize a página para tentar novamente.</p>
        ) : loadingWorkouts ? (
          <p className="personal-workouts-empty" role="status">Carregando os treinos do aluno...</p>
        ) : selectedStudent && workoutsError && !workouts.length ? (
          <p className="personal-workouts-empty">Os treinos recentes estão indisponíveis.</p>
        ) : workouts.length ? (
          <>
            <div className="personal-workouts-recent-list" id={listId}>
              {(showAll ? orderedWorkouts : orderedWorkouts.slice(0, 4)).map((workout) => {
                const execution = latestWorkoutExecution(workout);
                return (
                  <Link key={workout.id} href={workoutUrl(workout.id)} className="personal-workouts-recent-item">
                    <strong>{workout.nomeDoTreino || 'Treino'}</strong>
                    <span>{workoutExercises(workout)} exercícios · {workoutDuration(workout)}</span>
                    <small className={execution ? (execution.partial ? 'is-partial' : 'is-completed') : undefined}>
                      {execution ? `${execution.label} · ${fullDate.format(execution.date)}` : 'Sem execução registrada'}
                    </small>
                  </Link>
                );
              })}
            </div>
            {orderedWorkouts.length > 4 && (
              <button type="button" className="button secondary personal-workouts-expand" aria-expanded={showAll} aria-controls={listId}
                onClick={() => setExpandedStudentId(showAll ? '' : selectedStudentId)}>
                {showAll ? 'Mostrar menos' : `Ver todos os treinos (${orderedWorkouts.length})`}
              </button>
            )}
          </>
        ) : (
          <p className="personal-workouts-empty">{selectedStudent ? 'Nenhum treino disponível ainda. Crie a primeira rotina para este aluno.' : 'Selecione um aluno para consultar os treinos recentes.'}</p>
        )}
      </section>

      <aside className="personal-workouts-assistant">
        <div>
          <p className="personal-workouts-assistant-label">MH Assistente</p>
          <h2>Precisa de uma ideia para o próximo treino?</h2>
          <p>Crie uma sugestão para {firstName} e ajuste antes de salvar.</p>
        </div>
        <div className="personal-workouts-assistant-actions">
          <button type="button" onClick={() => onAssistant(`Monte um treino semanal para ${selectedStudent?.nome || 'um aluno'}, com base nos objetivos e no histórico.`)}>
            Criar com assistente
          </button>
          <Link href={`/workout/create${createQuery}`}>Criar manualmente</Link>
        </div>
      </aside>

      <section className="personal-workouts-footer-strip">
        <div>
          <h2>Acompanhamento</h2>
          <p>Última execução de cada treino nesta semana e feedback do aluno.</p>
        </div>
        <div className="personal-workouts-bars" aria-label="Atividade semanal">
          {loadingStudents || loadingWorkouts ? (
            <p className="personal-workouts-bars-empty" role="status">Buscando atividade…</p>
          ) : maxCompletedByDay ? (
            completedByDay.map((count, index) => (
              <i key={weekday[index]} style={{ height: `${count ? Math.max(14, (count / maxCompletedByDay) * 86) : 0}%` }}>
                <span>{weekday[index]}{count ? ` · ${count}` : ''}</span>
              </i>
            ))
          ) : (
            <p className="personal-workouts-bars-empty">
              {workoutsError ? 'Atividade indisponível.' : selectedStudent ? 'Sem execuções registradas nesta semana.' : 'Selecione um aluno.'}
            </p>
          )}
        </div>
        <div className="personal-workouts-feedback">
          <strong>{feedback?.nomeDoTreino || 'Feedback do aluno'}</strong>
          {feedback?.comentarioDoAluno && <span>{feedback.comentarioDoAluno}</span>}
          {feedbacksError && <span role="alert">Não foi possível atualizar os feedbacks.</span>}
          {loadingFeedbacks && !feedback && <span role="status">Buscando feedbacks…</span>}
          {!loadingFeedbacks && !feedbacksError && !feedback && selectedStudent && <span>Nenhum feedback registrado.</span>}
          {selectedStudent && (
            <Link href={`/feedbacks?studentId=${encodeURIComponent(selectedStudent.uid)}`}>Ver feedbacks</Link>
          )}
        </div>
      </section>
      </>}
    </div>
  );
}
