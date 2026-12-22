'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { useDocumentData } from '@/lib/firestoreHooks';
import { mapExerciseDetail } from '@/lib/services/workouts';
import { getCachedExerciseCatalog, reconcileCatalogExercise } from '@/lib/exerciseCatalogCache';
import { usePathname } from 'next/navigation';

const EXERCISE_SYNC_TIMEOUT_MS = 8000;

export default function ExerciseDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const exerciseId = exportedRouteId(pathname, '/workout/exercise', params.id);
  return <ExerciseDetailContent key={exerciseId} exerciseId={exerciseId} />;
}

function ExerciseDetailContent({ exerciseId }: { exerciseId: string }) {
  const { data, loading, error, online, hasSnapshot, serverConfirmed, refresh } = useDocumentData(
    exerciseId ? ['treinors', exerciseId] : [],
    EXERCISE_SYNC_TIMEOUT_MS,
  );
  const cached = useMemo(() => getCachedExerciseCatalog()?.items.find((item) => item.id === exerciseId) ?? null, [exerciseId]);
  const liveExercise = useMemo(() => data ? mapExerciseDetail(exerciseId, data) : null, [data, exerciseId]);
  const denied = Boolean(error && 'code' in error && (error.code === 'permission-denied' || error.code === 'unauthenticated'));
  const exercise = denied ? null : liveExercise ?? (!hasSnapshot ? cached : null);
  const ready = Boolean(liveExercise && serverConfirmed);

  useEffect(() => {
    if (denied || serverConfirmed) reconcileCatalogExercise(exerciseId, liveExercise);
  }, [denied, exerciseId, liveExercise, serverConfirmed]);

  const media = Array.from(new Map(
    [liveExercise?.videoUrl1080, liveExercise?.videoUrl720, liveExercise?.videoUrl]
      .map(parseVideoUrl)
      .filter((url): url is URL => url !== null)
      .map((url) => [url.href, url]),
  ).values());
  const photo = exercise?.fotoDoTreino || (/^[A-Za-z0-9]{20}$/.test(exerciseId) ? `/workout-photos/exercises/${exerciseId}.jpg` : null);

  return (
    <PageShell
      title={exercise?.nomeDoTreino || 'Exercício'}
      breadcrumbs={[{ label: 'Biblioteca de exercícios', href: '/workout/categories' }]}
    >
      {loading && !exercise && <p className="subtle" role="status">Buscando exercício…</p>}
      {(error || !online) && (
        <div className="card exercise-detail-state">
          <p role="status">{!online ? 'Sem conexão para atualizar este exercício.' : 'Não foi possível atualizar o exercício.'}
            {exercise && ' Mostrando os últimos dados disponíveis.'}</p>
          <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
        </div>
      )}
      {!loading && !error && online && !exercise && (
        <div className="card exercise-detail-state">
          <p>Exercício não encontrado.</p>
          <Link className="button secondary" href="/workout/categories">Voltar à biblioteca</Link>
        </div>
      )}
      {exercise && (
        <div className="exercise-detail">
          <section className="card exercise-detail-info" aria-label="Dados do exercício">
            <h2>{exercise.colecao || 'Geral'}</h2>
            {photo && (
              <img
                key={photo}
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
            {!ready ? (
              <p className="subtle">{online && !error ? 'Consultando o vídeo…' : 'O vídeo fica disponível depois que a ficha for atualizada.'}</p>
            ) : media.length ? <ExerciseVideo key={JSON.stringify(media.map((url) => url.href))} urls={media} title={exercise.nomeDoTreino} />
              : <p className="subtle">Ainda não há vídeo cadastrado para este exercício.</p>}
          </section>
        </div>
      )}
    </PageShell>
  );
}

function parseVideoUrl(value?: string | null) {
  try {
    const url = new URL(value || '');
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function ExerciseVideo({ urls, title }: { urls: URL[]; title: string }) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const playable = urls.filter((url) => /\.(mp4|webm|ogv|ogg)$/i.test(url.pathname));
  const current = playable[sourceIndex];
  const exhausted = playable.length > 0 && !current;
  const external = current || urls.find((url) => !playable.includes(url)) || urls[0];

  return (
    <>
      {current && (
        <video key={current.href} className="exercise-detail-video" src={current.href} controls playsInline preload="none"
          aria-label={`Demonstração de ${title}`} onError={() => setSourceIndex(sourceIndex + 1)} />
      )}
      {current && sourceIndex > 0 && <p role="status">Versão alternativa disponível. Toque para reproduzir.</p>}
      {exhausted && <p role="status">Não foi possível reproduzir aqui. Abra o vídeo em uma nova aba.</p>}
      <a className="button secondary" href={external.href} target="_blank" rel="noopener noreferrer">Abrir vídeo</a>
    </>
  );
}
