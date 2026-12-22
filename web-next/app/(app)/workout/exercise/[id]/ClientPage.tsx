'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { useDocumentData } from '@/lib/firestoreHooks';
import { mapExerciseDetail } from '@/lib/services/workouts';
import { getCachedExerciseCatalog, reconcileCatalogExercise } from '@/lib/exerciseCatalogCache';
import { usePathname } from 'next/navigation';

export default function ExerciseDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const exerciseId = exportedRouteId(pathname, '/workout/exercise', params.id);
  return <ExerciseDetailContent key={exerciseId} exerciseId={exerciseId} />;
}

function ExerciseDetailContent({ exerciseId }: { exerciseId: string }) {
  const { data, loading, error, online, hasSnapshot, pendingWrites, refresh } = useDocumentData(
    exerciseId ? ['treinors', exerciseId] : [],
  );
  const cached = useMemo(() => getCachedExerciseCatalog()?.items.find((item) => item.id === exerciseId) ?? null, [exerciseId]);
  const liveExercise = useMemo(() => data ? mapExerciseDetail(exerciseId, data) : null, [data, exerciseId]);
  const denied = Boolean(error && 'code' in error && (error.code === 'permission-denied' || error.code === 'unauthenticated'));
  const exercise = denied ? null : liveExercise ?? (!hasSnapshot ? cached : null);
  const ready = Boolean(liveExercise && online && !error);

  useEffect(() => {
    if (denied || hasSnapshot && !error && !pendingWrites) reconcileCatalogExercise(exerciseId, liveExercise);
  }, [denied, error, exerciseId, hasSnapshot, liveExercise, pendingWrites]);

  const media = [liveExercise?.videoUrl1080, liveExercise?.videoUrl720, liveExercise?.videoUrl]
    .map(parseVideoUrl).find(Boolean);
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
              <p className="subtle">{loading ? 'Consultando o vídeo…' : 'Aguarde a atualização do exercício para abrir o vídeo.'}</p>
            ) : media ? <ExerciseVideo key={media.href} url={media} title={exercise.nomeDoTreino} />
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

function ExerciseVideo({ url, title }: { url: URL; title: string }) {
  const [failed, setFailed] = useState(false);
  const canPlayInline = /\.(mp4|webm|ogv|ogg)$/i.test(url.pathname);
  return (
    <>
      {canPlayInline && !failed && (
        <video className="exercise-detail-video" src={url.href} controls playsInline preload="none"
          aria-label={`Demonstração de ${title}`} onError={() => setFailed(true)} />
      )}
      {failed && <p role="status">Não foi possível reproduzir aqui. Abra o vídeo em uma nova aba.</p>}
      <a className="button secondary" href={url.href} target="_blank" rel="noopener noreferrer">Abrir vídeo</a>
    </>
  );
}
