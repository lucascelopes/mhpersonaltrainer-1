'use client';

import { useEffect, useMemo, useState } from 'react';
import PageShell from '@/components/PageShell';
import { fetchExerciseById } from '@/lib/services/workouts';
import { getCachedExerciseCatalog } from '@/lib/exerciseCatalogCache';
import type { Exercise } from '@/lib/types/workout';
import { usePathname } from 'next/navigation';

export default function ExerciseDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const exerciseId = useMemo(() => {
    const parts = pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    return last && last !== 'exercise' ? last : params.id;
  }, [pathname, params.id]);
  return <ExerciseDetailContent key={exerciseId} exerciseId={exerciseId} />;
}

function ExerciseDetailContent({ exerciseId }: { exerciseId: string }) {
  const [exercise, setExercise] = useState<Exercise | null>(() => getCachedExerciseCatalog()?.items.find((item) => item.id === exerciseId) || null);
  const [loading, setLoading] = useState(() => !getCachedExerciseCatalog()?.items.some((item) => item.id === exerciseId));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      const cached = getCachedExerciseCatalog()?.items.find((item) => item.id === exerciseId) || null;
      setExercise(cached);
      setLoading(!cached);
      setError('');
      const result = await fetchExerciseById(exerciseId);
      if (!active) return;
      if (result.data) {
        setExercise(result.data);
      } else if (!cached || result.error === 'Exercício não encontrado') {
        setExercise(null);
        setError(result.error || 'Exercicio nao encontrado.');
      }
      setLoading(false);
    };
    load();
    return () => {
      active = false;
    };
  }, [exerciseId]);

  const media = [exercise?.videoUrl1080, exercise?.videoUrl720, exercise?.videoUrl]
    .find((url) => typeof url === 'string' && /^https?:\/\//i.test(url));
  const photo = exercise?.fotoDoTreino || (/^[A-Za-z0-9]{20}$/.test(exerciseId) ? `/workout-photos/exercises/${exerciseId}.jpg` : null);

  return (
    <PageShell
      title={exercise?.nomeDoTreino || 'Exercício'}
      breadcrumbs={[{ label: 'Biblioteca de exercícios', href: '/workout/categories' }]}
    >
      {loading && <p className="subtle" role="status">Buscando exercício…</p>}
      {error && (
        <div className="card exercise-detail-state">
          <p role="alert">{error === 'Exercício não encontrado' ? 'Exercício não encontrado.' : 'Não foi possível consultar o exercício.'}</p>
          <a className="button secondary" href="/workout/categories">Voltar à biblioteca</a>
        </div>
      )}
      {exercise && (
        <div className="exercise-detail">
          <section className="card exercise-detail-info" aria-label="Dados do exercício">
            <h2>{exercise.colecao || 'Geral'}</h2>
            {photo && (
              <img
                src={photo}
                alt={exercise.nomeDoTreino}
                onError={(event) => { event.currentTarget.hidden = true; }}
              />
            )}
            {(exercise.seriesRep != null || exercise.intervalo != null) && (
              <dl>
                {exercise.seriesRep != null && <div><dt>Séries e repetições de referência</dt><dd>{exercise.seriesRep}</dd></div>}
                {exercise.intervalo != null && <div><dt>Descanso de referência</dt><dd>{exercise.intervalo}</dd></div>}
              </dl>
            )}
          </section>
          <section className="card exercise-detail-state" aria-label="Vídeo do exercício">
            <h2>Vídeo de demonstração</h2>
            {media
              ? <a className="button secondary" href={media} target="_blank" rel="noopener noreferrer">Abrir vídeo</a>
              : <p className="subtle">Ainda não há vídeo cadastrado para este exercício.</p>}
          </section>
        </div>
      )}
    </PageShell>
  );
}
