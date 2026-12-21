'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import type { Aluno } from '@/lib/services/firestoreService';
import type { UserWorkout } from '@/lib/types/workout';
import type { FeedbackItem } from '@/lib/types/feedback';
import './PersonalWorkoutsDashboard.css';

type Props = {
  students: Aluno[];
  selectedStudent: Aluno | null;
  selectedStudentId: string;
  onSelectStudent: (id: string) => void;
  studentQuery: string;
  onStudentQueryChange: (query: string) => void;
  workouts: UserWorkout[];
  loadingStudents: boolean;
  studentsError: string | null;
  loadingWorkouts: boolean;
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

const isCompleted = (workout: UserWorkout) => Boolean(workout.lastCompletedAt);

export default function PersonalWorkoutsDashboard({
  students,
  selectedStudent,
  selectedStudentId,
  onSelectStudent,
  studentQuery,
  onStudentQueryChange,
  workouts,
  loadingStudents,
  studentsError,
  loadingWorkouts,
  workoutsError,
  onRetryWorkouts,
  feedbacks,
  loadingFeedbacks,
  feedbacksError,
  onAssistant,
}: Props) {
  const filteredStudents = useMemo(() => {
    const term = studentQuery.trim().toLowerCase();
    if (!term) return students;
    return students.filter((student) =>
      `${student.nome} ${student.email}`.toLowerCase().includes(term)
    );
  }, [studentQuery, students]);

  const visibleStudents = useMemo(() => {
    if (!selectedStudent || filteredStudents.some((student) => student.id === selectedStudent.id)) return filteredStudents;
    return [selectedStudent, ...filteredStudents];
  }, [filteredStudents, selectedStudent]);

  const week = useMemo(() => {
    const today = new Date();
    const mondayOffset = (today.getDay() + 6) % 7;
    const monday = new Date(today);
    monday.setDate(today.getDate() - mondayOffset);
    return weekday.map((label, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const matchingWorkout = selectedStudent ? workouts.find((workout) => {
        const assignedDays = workout.diasDaSemana || [];
        return assignedDays.some((day) => dayKey(String(day)) === dayKey(label));
      }) : undefined;
      return { label, date, workout: matchingWorkout };
    });
  }, [selectedStudent, workouts]);

  const completedByDay = week.map((day) => workouts.filter((workout) => workout.lastCompletedAt?.toDateString() === day.date.toDateString()).length);
  const maxCompletedByDay = Math.max(0, ...completedByDay);
  const feedback = feedbacks[0];
  const firstName = selectedStudent?.nome?.split(' ')[0] || 'seu aluno';
  const createQuery = selectedStudent?.vinculoDireto === true
    ? `?studentId=${encodeURIComponent(selectedStudent.id)}` : '';

  return (
    <div className="personal-workouts-page">
      <section className="personal-workouts-hero">
        <div>
          <p className="personal-workouts-kicker">PLANEJAMENTO DE TREINO</p>
          <h1>Treinos</h1>
          <p>Organize a semana e acompanhe cada evolução.</p>
        </div>
        <Link href={`/workout/create${createQuery}`} className="personal-workouts-primary">Criar treino</Link>
      </section>

      <section className="personal-workouts-focus">
        <div className="personal-workouts-board">
          <div className="personal-workouts-student-select">
            <div className="personal-workouts-avatar large">
              {selectedStudent?.photoUrl ? <img src={selectedStudent.photoUrl} alt="" /> : <span>{initials(selectedStudent?.nome)}</span>}
            </div>
            <div className="personal-workouts-student-copy">
              <strong>{selectedStudent?.nome || (loadingStudents ? 'Carregando alunos...' : 'Selecione um aluno')}</strong>
              <span>{selectedStudent ? `${selectedStudent.treinosConcluidos ?? 0} treinos concluídos` : loadingStudents ? 'Buscando seus alunos.' : 'Escolha uma pessoa para montar o plano.'}</span>
            </div>
            <label className="sr-only" htmlFor="workouts-student-select">Trocar aluno</label>
            <select
              id="workouts-student-select"
              value={selectedStudentId}
              onChange={(event) => onSelectStudent(event.target.value)}
              disabled={loadingStudents || !visibleStudents.length}
            >
              {!visibleStudents.length && <option value="">{loadingStudents ? 'Carregando alunos...' : studentsError ? 'Alunos indisponíveis' : 'Nenhum aluno ativo'}</option>}
              {visibleStudents.map((student) => <option key={student.id} value={student.id}>{student.nome}</option>)}
            </select>
          </div>

          <div className="personal-workouts-resources">
            <Link href={`/workout/templates${createQuery}`} className="button secondary sm">Modelos de treino</Link>
            <Link href="/workout/categories" className="button secondary sm">Biblioteca de exercícios</Link>
          </div>
          <div className="personal-workouts-week-card">
            <div className="personal-workouts-week-head">
              <div>
                <h2>Semana de treino</h2>
                <p>{selectedStudent ? `Plano ativo de ${firstName}` : 'Organize os treinos programados ao longo da semana.'}</p>
              </div>
            </div>
            {selectedStudent && workoutsError && (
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
              ) : selectedStudent && loadingWorkouts ? (
                <div className="personal-workouts-week-empty" role="status">
                  <strong>Carregando plano semanal</strong>
                  <span>Buscando os treinos de {firstName}.</span>
                </div>
              ) : selectedStudent && workoutsError && !workouts.length ? null
              : selectedStudent ? week.map(({ label, date, workout }) => (
                <article key={label} className={`personal-workouts-day${workout ? '' : ' is-rest'}${date.toDateString() === new Date().toDateString() ? ' is-today' : ''}`}>
                  <small>{label}<em>{displayDate(date)}</em></small>
                  {workout ? (
                    <Link href={`/workout/${workout.id}?studentId=${selectedStudentId}`}>
                      <strong>{workout.nomeDoTreino || 'Treino'}</strong>
                      <span>{workoutExercises(workout)} exercícios</span>
                      <footer>{workoutDuration(workout)} {isCompleted(workout) && <b>Concluído</b>}</footer>
                    </Link>
                  ) : (
                    <div><strong>Sem treino</strong><span>Nenhuma rotina programada para este dia.</span></div>
                  )}
                </article>
              )) : (
                <div className="personal-workouts-week-empty" role="status">
                  <strong>Nenhum aluno selecionado</strong>
                  <span>O plano semanal aparecerá aqui depois da seleção.</span>
                </div>
              )}
            </div>
          </div>
        </div>

      </section>

      <section className="personal-workouts-recent">
        <div className="personal-workouts-section-heading">
          <div>
            <p className="personal-workouts-kicker">ACOMPANHAMENTO</p>
            <h2>{selectedStudent ? `Últimos treinos de ${firstName}` : 'Últimos treinos'}</h2>
          </div>
          <div className="personal-workouts-recent-actions">
            <Link href={selectedStudent ? `/workout/aerobico?studentId=${encodeURIComponent(selectedStudent.id)}` : '/workout/aerobico'}>Cárdio</Link>
            {selectedStudent && <Link href={`/students/${selectedStudent.id}`}>Ver perfil</Link>}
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
          <div className="personal-workouts-recent-list">
            {workouts.slice(0, 4).map((workout) => (
              <Link key={workout.id} href={`/workout/${workout.id}?studentId=${selectedStudentId}`} className="personal-workouts-recent-item">
                <strong>{workout.nomeDoTreino || 'Treino'}</strong>
                <span>{workoutExercises(workout)} exercícios · {workoutDuration(workout)}</span>
                <small className={isCompleted(workout) ? 'is-completed' : ''}>{isCompleted(workout) ? 'Concluído' : 'Programado'}</small>
              </Link>
            ))}
          </div>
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
          <Link href="/workout/create">Criar manualmente</Link>
        </div>
      </aside>

      <section className="personal-workouts-footer-strip">
        <div>
          <p className="personal-workouts-kicker">VISÃO DO PERSONAL</p>
          <h2>Ritmo de acompanhamento</h2>
          <p>Os treinos concluídos e os retornos dos alunos aparecem aqui conforme a carteira evolui.</p>
        </div>
        <div className="personal-workouts-bars" aria-label="Atividade semanal">
          {loadingStudents || loadingWorkouts ? <p className="personal-workouts-bars-empty" role="status">Carregando atividade...</p> : maxCompletedByDay ? completedByDay.map((count, index) => <i key={weekday[index]} style={{ height: `${count ? Math.max(14, (count / maxCompletedByDay) * 86) : 0}%` }}><span>{weekday[index]}{count ? ` · ${count}` : ''}</span></i>) : <p className="personal-workouts-bars-empty">Sem treinos concluídos nesta semana.</p>}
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
    </div>
  );
}
