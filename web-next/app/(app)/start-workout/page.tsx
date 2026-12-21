'use client';

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useUserScope } from '@/lib/firestoreHooks';
import { useAuth } from '@/lib/auth';
import { fetchAvailableExercises, fetchUserWorkoutById, fetchUserWorkouts, updateUserWorkout } from '@/lib/services/workouts';
import { getCachedUserWorkouts } from '@/lib/userWorkoutsCache';
import type { UserWorkout } from '@/lib/types/workout';
import styles from './page.module.css';

const IconClose = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M18 6l-12 12" />
    <path d="M6 6l12 12" />
  </svg>
);

const IconPause = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon is-fill">
    <path d="M7 6h4v12H7z" />
    <path d="M13 6h4v12h-4z" />
  </svg>
);

const IconPlay = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon is-fill">
    <path d="M8 5l11 7-11 7V5z" />
  </svg>
);

const IconCheck = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M5 12l4 4 10-10" />
  </svg>
);

const IconVolumeOn = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M3 9v6h4l5 4V5L7 9H3z" />
    <path d="M16 8a4 4 0 0 1 0 8" />
    <path d="M19 5a7 7 0 0 1 0 14" />
  </svg>
);

const IconVolumeOff = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M3 9v6h4l5 4V5L7 9H3z" />
    <path d="M16 9l5 5" />
    <path d="M21 9l-5 5" />
  </svg>
);

const formatDuration = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

const normalizeName = (value: string) => value.trim().toLowerCase();

const parseMetricValue = (value: number | string | undefined, fallback: number) => {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  if (!text) return fallback;
  const match = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return fallback;
  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
};

export default function StartWorkoutPage() {
  const { userId } = useUserScope();
  const { user, role, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const workoutParam = searchParams.get('workoutId') || searchParams.get('id');
  const studentId = searchParams.get('studentId') || '';
  const isStudent = role === 'aluno';
  const targetUserId = authLoading || !role ? '' : isStudent ? user?.uid || '' : studentId || userId;
  const ownerUid = user?.uid || '';
  const workoutScope = `${ownerUid}:${targetUserId}:${workoutParam || ''}`;
  const cachedWorkouts = ownerUid && targetUserId ? getCachedUserWorkouts(ownerUid, targetUserId, false)?.items : null;
  const cachedWorkout = workoutParam
    ? cachedWorkouts?.find((item) => item.id === workoutParam) || null
    : cachedWorkouts?.[0] || null;
  const [workoutRecord, setWorkoutRecord] = useState<{ scope: string; data: UserWorkout | null }>(() => ({ scope: workoutScope, data: cachedWorkout }));
  const [loadingRecord, setLoadingRecord] = useState(() => ({ scope: workoutScope, loading: !cachedWorkout }));
  const workout = workoutRecord.scope === workoutScope ? workoutRecord.data : cachedWorkout;
  const loading = loadingRecord.scope === workoutScope ? loadingRecord.loading : !cachedWorkout;
  const [completion, setCompletion] = useState<{
    scope: string;
    status: 'saving' | 'saved' | 'error';
    message?: string;
  } | null>(null);
  const pendingCompletion = useRef<string | null>(null);
  const completionState = completion?.scope === workoutScope ? completion : null;
  const saving = completionState?.status === 'saving';
  const saved = completionState?.status === 'saved';
  const [loadError, setLoadError] = useState<{ scope: string; message: string } | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const loadMessage = loadError?.scope === workoutScope ? loadError.message : '';
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [completedExercises, setCompletedExercises] = useState<Set<number>>(new Set());
  const [currentExerciseIndex, setCurrentExerciseIndex] = useState(0);
  const [currentSetIndex, setCurrentSetIndex] = useState(0);
  const [readyToFinish, setReadyToFinish] = useState(false);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoCurrent, setVideoCurrent] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completionHeading = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (readyToFinish || saved) completionHeading.current?.focus();
  }, [readyToFinish, saved]);

  useEffect(() => {
    let active = true;
    const resolveVideoUrls = async (workoutData: UserWorkout) => {
      const stored = workoutData.videoUrls || [];
      const needsFallback = (workoutData.treino || []).some(
        (treino, index) => treino && !stored[index]
      );
      if (!needsFallback) return stored;
      const exercisesResult = await fetchAvailableExercises();
      const videoByName = new Map<string, string>();
      (exercisesResult.data || []).forEach((exercise) => {
        const url = exercise.videoUrl1080 || exercise.videoUrl720 || exercise.videoUrl;
        if (url) {
          videoByName.set(normalizeName(exercise.nomeDoTreino), url);
        }
      });
      return (workoutData.treino || []).map(
        (name, index) => stored[index] || videoByName.get(normalizeName(name || '')) || ''
      );
    };
    const load = async () => {
      if (!targetUserId) {
        setWorkoutRecord({ scope: workoutScope, data: null });
        setLoadingRecord({ scope: workoutScope, loading: false });
        return;
      }
      setWorkoutRecord({ scope: workoutScope, data: cachedWorkout });
      setLoadingRecord({ scope: workoutScope, loading: !cachedWorkout });
      setLoadError(null);
      try {
        const result = workoutParam
          ? await fetchUserWorkoutById(targetUserId, workoutParam)
          : await fetchUserWorkouts(targetUserId, false);
        if (!active) return;
        const loaded = Array.isArray(result.data) ? result.data[0] : result.data;
        if (loaded) {
          setWorkoutRecord({ scope: workoutScope, data: loaded });
          setLoadingRecord({ scope: workoutScope, loading: false });
          const videoUrls = await resolveVideoUrls(loaded);
          if (!active) return;
          setWorkoutRecord({ scope: workoutScope, data: { ...loaded, videoUrls } });
        } else if (!result.error) {
          setWorkoutRecord({ scope: workoutScope, data: null });
        } else {
          if (/não encontrado|permission|permissão/i.test(result.error)) {
            setWorkoutRecord({ scope: workoutScope, data: null });
          }
          setLoadError({ scope: workoutScope, message: 'Não foi possível abrir este treino. Tente novamente ou volte à lista.' });
        }
      } catch {
        if (active) setLoadError({ scope: workoutScope, message: 'Não foi possível atualizar este treino. Tente novamente.' });
      } finally {
        if (active) setLoadingRecord({ scope: workoutScope, loading: false });
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [ownerUid, targetUserId, workoutParam, loadAttempt]);

  useEffect(() => {
    if (!workout) return;
    setElapsedSeconds(0);
    setPaused(false);
    setCompletedExercises(new Set());
    setCurrentExerciseIndex(0);
    setCurrentSetIndex(0);
    setReadyToFinish(false);
  }, [workoutScope, workout?.id]);

  useEffect(() => {
    if (!workout || paused || readyToFinish || saved) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, readyToFinish, saved, workout?.id]);

  const handleVideoToggle = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      try {
        await video.play();
      } catch {
        // Ignore play failures from autoplay restrictions.
      }
    } else {
      video.pause();
    }
  };

  const handleVideoMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setVideoMuted(video.muted);
  };

  const handleVideoSeek = (event: ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    if (!video) return;
    const next = Number(event.target.value);
    if (!Number.isFinite(next)) return;
    video.currentTime = next;
    setVideoCurrent(next);
  };

  const exerciseItems = useMemo(() => {
    if (!workout?.treino?.length) return [];
    return workout.treino.map((name, index) => ({
      id: `${workout.id}-${index}`,
      name: String(name || '').trim(),
      series: workout.seriesRep?.[index],
      reps: workout.repeticoes?.[index],
      carga: workout.carga?.[index],
      intervalo: workout.intervalo?.[index],
      sets: workout.seriesValues?.[index],
      videoUrl: workout.videoUrls?.[index],
    }));
  }, [workout]);

  const totalExercises = exerciseItems.length;
  const currentExercise = exerciseItems[currentExerciseIndex];
  const currentSeriesCount = currentExercise?.sets?.length || parseMetricValue(currentExercise?.series, 1);
  const currentProgress =
    currentExercise && !completedExercises.has(currentExerciseIndex)
      ? currentSetIndex / Math.max(currentSeriesCount, 1)
      : 0;
  const progress = totalExercises
    ? Math.min(100, Math.round(((completedExercises.size + currentProgress) / totalExercises) * 100))
    : 0;
  const videoProgress = videoDuration ? Math.min(100, (videoCurrent / videoDuration) * 100) : 0;
  const videoTimeLabel = videoDuration
    ? `${formatDuration(Math.floor(videoCurrent))} / ${formatDuration(Math.floor(videoDuration))}`
    : '00:00 / 00:00';

  useEffect(() => {
    setVideoDuration(0);
    setVideoCurrent(0);
    setVideoPlaying(false);
    setVideoReady(false);
    setVideoMuted(true);
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
      video.muted = true;
    }
  }, [currentExercise?.videoUrl]);

  const handleCompleteSet = () => {
    if (!currentExercise || readyToFinish) return;
    const nextSet = currentSetIndex + 1;
    if (nextSet >= currentSeriesCount) {
      setCompletedExercises((prev) => {
        const next = new Set(prev);
        next.add(currentExerciseIndex);
        return next;
      });
      if (currentExerciseIndex < totalExercises - 1) {
        setCurrentExerciseIndex((prev) => prev + 1);
        setCurrentSetIndex(0);
      } else {
        setCurrentSetIndex(currentSeriesCount);
        setReadyToFinish(true);
      }
    } else {
      setCurrentSetIndex(nextSet);
    }
  };

  const handleSkipExercise = () => {
    if (readyToFinish) return;
    if (currentExerciseIndex < totalExercises - 1) {
      setCurrentExerciseIndex((prev) => prev + 1);
      setCurrentSetIndex(0);
    } else {
      setReadyToFinish(true);
    }
  };

  const handleComplete = async () => {
    if (!workout || !targetUserId || saved || pendingCompletion.current) return;
    if (!navigator.onLine) {
      setCompletion({ scope: workoutScope, status: 'error', message: 'Sem conexão. Reconecte-se e tente concluir o treino novamente.' });
      return;
    }

    pendingCompletion.current = workoutScope;
    setCompletion({ scope: workoutScope, status: 'saving' });
    try {
      const result = await updateUserWorkout(targetUserId, workout.id, { lastCompletedAt: new Date() });
      if (result.error) throw new Error(result.error);
      setCompletion({ scope: workoutScope, status: 'saved' });
    } catch {
      setCompletion({ scope: workoutScope, status: 'error', message: 'Não foi possível registrar a conclusão. Seu progresso continua nesta tela. Tente novamente.' });
    } finally {
      pendingCompletion.current = null;
    }
  };

  const completionPanel = (
    <section className={`card ${styles.completion}`} aria-labelledby="workout-completion-title">
      <h2 ref={completionHeading} tabIndex={-1} id="workout-completion-title">{saved ? 'Treino concluído' : 'Concluir treino'}</h2>
      {saved ? (
        <>
          <p role="status">A conclusão foi registrada.</p>
          <Link href="/workouts" className="button primary">Voltar para treinos</Link>
        </>
      ) : (
        <>
          {isStudent && (
            <p>
              {completedExercises.size} de {totalExercises} {totalExercises === 1 ? 'exercício concluído' : 'exercícios concluídos'}
              {' · '}{formatDuration(elapsedSeconds)}
            </p>
          )}
          {completionState?.status === 'error' && <p role="alert">{completionState.message}</p>}
          <button type="button" className="student-start-button" onClick={handleComplete} disabled={saving || !workout}>
            {saving ? 'Registrando conclusão…' : completionState?.status === 'error' ? 'Tentar novamente' : 'Registrar conclusão'}
          </button>
        </>
      )}
    </section>
  );

  const workoutLoadNotice = loadMessage && (
    <div className="card">
      <p role="status">{loadMessage}</p>
      <button type="button" className="button secondary" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Tentar carregar novamente</button>
    </div>
  );

  if (isStudent) {
    const currentSet = currentExercise?.sets?.[currentSetIndex];
    const seriesLabel = String(currentExercise?.series || '').trim();
    const repsLabel = String(currentSet?.reps ?? currentExercise?.reps ?? '').trim();
    const cargaLabel = String(currentSet?.load ?? currentExercise?.carga ?? '').trim();
    const intervaloLabel = String(currentSet?.interval ?? currentExercise?.intervalo ?? '').trim();
    const details = [
      currentSet
        ? `Série ${currentSetIndex + 1} de ${currentSeriesCount}${repsLabel ? ` · ${repsLabel} reps` : ''}`
        : seriesLabel && repsLabel ? `${seriesLabel} séries × ${repsLabel} reps` : seriesLabel || repsLabel,
      cargaLabel ? `${cargaLabel} kg` : '',
      intervaloLabel ? `${intervaloLabel}s` : '',
    ]
      .filter(Boolean)
      .join(' - ');

    return (
      <section className={`student-start ${styles.root}`}>
        <header className="student-start-header">
          <button
            type="button"
            className="student-start-action"
            onClick={() => router.push('/workouts')}
            disabled={saving}
            aria-label="Sair do treino em andamento"
          >
            <IconClose />
          </button>
          <div className="student-start-title">
            <strong>{workout?.nomeDoTreino || 'Treino'}</strong>
            <span>{formatDuration(elapsedSeconds)}</span>
          </div>
          <button
            type="button"
            className="student-start-action"
            onClick={() => setPaused((prev) => !prev)}
            disabled={readyToFinish || !workout}
            aria-label={paused ? 'Retomar treino' : 'Pausar treino'}
            aria-pressed={paused}
          >
            {paused ? <IconPlay /> : <IconPause />}
          </button>
        </header>

        {workoutLoadNotice}
        {readyToFinish || saved ? completionPanel : (
        <>
        <div
          className="student-start-progress"
          role="progressbar"
          aria-label="Progresso do treino"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
        >
          <span style={{ width: `${progress}%` }} />
        </div>

        {currentExercise?.videoUrl && (
          <div className="student-start-video">
            <video
              ref={videoRef}
              src={currentExercise.videoUrl}
              playsInline
              muted={videoMuted}
              autoPlay
              loop
              preload="metadata"
              controlsList="nodownload noplaybackrate noremoteplayback"
              disablePictureInPicture
              onContextMenu={(event) => event.preventDefault()}
              onLoadedMetadata={(event) => {
                const duration = event.currentTarget.duration || 0;
                setVideoDuration(duration);
                setVideoCurrent(event.currentTarget.currentTime || 0);
                setVideoReady(true);
                setVideoMuted(event.currentTarget.muted);
                if (event.currentTarget.muted) {
                  const playPromise = event.currentTarget.play();
                  if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(() => undefined);
                  }
                }
              }}
              onTimeUpdate={(event) => {
                setVideoCurrent(event.currentTarget.currentTime || 0);
              }}
              onPlay={() => setVideoPlaying(true)}
              onPause={() => setVideoPlaying(false)}
              onEnded={() => setVideoPlaying(false)}
            />
            {!videoReady && (
              <div className="student-video-placeholder">
                <span>Carregando video...</span>
              </div>
            )}
            <div className={`student-video-overlay${videoPlaying ? '' : ' is-visible'}`}>
              <button
                type="button"
                className="student-video-overlay-btn"
                onClick={handleVideoToggle}
                aria-label={videoPlaying ? 'Pausar video' : 'Tocar video'}
              >
                {videoPlaying ? <IconPause /> : <IconPlay />}
              </button>
            </div>
            <div className="student-video-controls">
              <div className="student-video-progress">
                <div className="student-video-progress-track">
                  <span style={{ width: `${videoProgress}%` }} />
                </div>
                <input
                  type="range"
                  min="0"
                  max={videoDuration || 0}
                  step="0.1"
                  value={videoCurrent}
                  onChange={handleVideoSeek}
                  className="student-video-slider"
                  aria-label="Progresso do video"
                />
              </div>
              <div className="student-video-controls-row">
                <button
                  type="button"
                  className="student-video-btn"
                  onClick={handleVideoToggle}
                  aria-label={videoPlaying ? 'Pausar video' : 'Tocar video'}
                >
                  {videoPlaying ? <IconPause /> : <IconPlay />}
                </button>
                <span className="student-video-time">{videoTimeLabel}</span>
                <button
                  type="button"
                  className="student-video-btn"
                  onClick={handleVideoMute}
                  aria-label={videoMuted ? 'Ativar som' : 'Desativar som'}
                >
                  {videoMuted ? <IconVolumeOff /> : <IconVolumeOn />}
                </button>
              </div>
            </div>
          </div>
        )}

        {currentExercise && (
          <div className="student-current-card">
            <div className="student-current-header">
              <div className="student-current-number">{currentExerciseIndex + 1}</div>
              <div className="student-current-info">
                <strong>{currentExercise.name}</strong>
                {details && <span>{details}</span>}
              </div>
            </div>
            <div className="student-current-sets">
              <span className="student-current-sets-title">Séries</span>
              <div className="student-current-sets-grid">
                {Array.from({ length: currentSeriesCount }).map((_, index) => {
                  const isCompleted = index < currentSetIndex || completedExercises.has(currentExerciseIndex);
                  const isActive = index === currentSetIndex && !completedExercises.has(currentExerciseIndex);
                  return (
                    <div
                      key={`${currentExercise.id}-set-${index}`}
                      className={`student-set-circle${isCompleted ? ' is-complete' : ''}${isActive ? ' is-active' : ''}`}
                    >
                      {isCompleted ? <IconCheck /> : index + 1}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="student-current-actions">
              <button
                type="button"
                className="student-start-button"
                onClick={handleCompleteSet}
              >
                Completar série
              </button>
              <button
                type="button"
                className="student-start-skip"
                onClick={handleSkipExercise}
              >
                Pular exercício
              </button>
            </div>
          </div>
        )}

        <div className="student-start-upcoming">
          <h3>Próximos exercícios</h3>
          {loading ? (
            <div className="student-loading">
              <p className="student-home-kicker">Carregando treino</p>
              <p className="student-home-sub">Preparando exercicios.</p>
            </div>
          ) : !workout && loadMessage ? null : exerciseItems.length > currentExerciseIndex + 1 ? (
            exerciseItems.slice(currentExerciseIndex + 1).map((exercise, index) => (
              <div key={exercise.id} className="student-start-card">
                <div className="student-start-index">
                  <span>{currentExerciseIndex + 2 + index}</span>
                </div>
                <div className="student-start-info">
                  <strong>{exercise.name}</strong>
                  <div className="student-start-meta">
                    {exercise.series || exercise.reps ? (
                      <span>
                        {exercise.series || '-'} x {exercise.reps || '-'}
                      </span>
                    ) : null}
                    {exercise.carga ? <span>{exercise.carga} kg</span> : null}
                    {exercise.intervalo ? <span>{exercise.intervalo}s</span> : null}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="student-workout-empty">
              <p>{currentExercise ? 'Este é o último exercício.' : 'Nenhum exercício cadastrado.'}</p>
            </div>
          )}
        </div>

        </>
        )}
      </section>
    );
  }

  return (
    <PageShell
      title="Iniciar treino"
      description="Comece o treino atual com timer e checklist."
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      {workoutLoadNotice}
      {loading ? (
        <p className="subtle">Carregando treino...</p>
      ) : workout ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          <div className="card">
            <h3>Treino do dia</h3>
            <p className="subtle" style={{ marginTop: 8 }}>
              {workout.nomeDoTreino ?? 'Nenhum treino encontrado'}
            </p>
            {completionPanel}
          </div>
          <div className="card">
            <h3>Checklist</h3>
            {workout.treino?.length ? (
              <ul style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                {workout.treino.map((item: string, index: number) => (
                  <li key={`${item}-${index}`}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="subtle" style={{ marginTop: 8 }}>
                Nenhum exercicio cadastrado.
              </p>
            )}
          </div>
        </div>
      ) : loadMessage ? null : (
        <p className="subtle">Nenhum treino encontrado.</p>
      )}
    </PageShell>
  );
}
