'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Barbell } from '@phosphor-icons/react';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { workoutTemplates } from '@/lib/workoutTemplates';
import styles from '../categories/page.module.css';

export default function WorkoutTemplatesPage() {
  return <Suspense><WorkoutTemplates /></Suspense>;
}

function WorkoutTemplates() {
  const { role } = useAuth();
  const params = useSearchParams();
  const canUseTemplates = role === 'personal' || role === 'professor' || role === 'admin';
  const studentId = params.get('studentId');

  return (
    <PageShell
      title="Modelos de treino"
      description={canUseTemplates ? 'Escolha uma base editável para montar o treino do aluno ou uma rotina geral.' : undefined}
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      {canUseTemplates ? (
        <div className={styles.catalog}>
          <Link className={`button secondary ${styles.more}`} href="/workout/categories">Buscar exercícios</Link>
          <ul className={styles.results}>
            {workoutTemplates.map((template) => {
              const query = new URLSearchParams({ modelo: template.id });
              if (studentId && !studentId.includes('/')) query.set('studentId', studentId);
              return (
                <li key={template.id}>
                  <Link className={`card ${styles.templateCard}`} href={`/workout/create?${query}`} aria-label={`Usar modelo ${template.title}`}>
                    <span className={styles.templatePhoto}>
                      <Barbell size={36} aria-hidden="true" />
                      <img src={template.foto} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />
                    </span>
                    <div className={styles.templateContent}>
                      <h2>{template.title}</h2>
                      <p>{template.description}</p>
                      <p className="subtle">{template.exercises.length} exercícios · {template.duracao}</p>
                      <ul>{template.exercises.map((exercise) => <li key={exercise.id}>{exercise.name}</li>)}</ul>
                      <strong>Usar modelo</strong>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <div className={`card ${styles.state}`}>
          <p>Para acompanhar uma rotina, abra seus treinos. A biblioteca reúne os exercícios e vídeos disponíveis.</p>
          <Link className="button" href="/workouts">Meus treinos</Link>
          <Link className="button secondary" href="/workout/categories">Biblioteca de exercícios</Link>
        </div>
      )}
    </PageShell>
  );
}
