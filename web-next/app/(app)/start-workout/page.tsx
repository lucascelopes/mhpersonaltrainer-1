'use client';

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useUserScope } from '@/lib/firestoreHooks';
import { useOwnWorkoutDetail } from '@/lib/hooks/useOwnWorkoutDetail';
import { useAuth } from '@/lib/auth';
import { fetchAvailableExercises, fetchUserWorkoutById, recordAssignedWorkoutSession, refreshUserWorkoutsNow } from '@/lib/services/workouts';
import { formatWorkoutMetric, workoutExerciseLayout, workoutSetMetric } from '@/lib/workoutSets';
import { getCachedUserWorkouts } from '@/lib/userWorkoutsCache';
import { forgetWorkoutExecution, newWorkoutExecution, readWorkoutExecution, rememberWorkoutExecution, type WorkoutExecution } from '@/lib/workoutExecutionDraft';
import type { UserWorkout } from '@/lib/types/workout';
import WorkoutFeedbackForm from './WorkoutFeedbackForm';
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
  const fallbackWorkout = workoutRecord.scope === workoutScope ? workoutRecord.data : cachedWorkout;
  const ownWorkoutId = isStudent && targetUserId ? workoutParam || fallbackWorkout?.id || '' : '';
  const ownWorkout = useOwnWorkoutDetail(isStudent ? ownerUid : '', ownWorkoutId);
  const workout = ownWorkoutId ? ownWorkout.workout : fallbackWorkout;
  const loading = ownWorkoutId ? ownWorkout.loading : ownWorkout.online && !workout &&
    (loadingRecord.scope === workoutScope ? loadingRecord.loading : !cachedWorkout);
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
  const fallbackLoadError = loadError?.scope === workoutScope ? loadError.message : '';
  const loadMessage = !ownWorkout.online
    ? workout ? 'Sem conexão. Você está vendo a última versão disponível deste treino.' : 'Reconecte-se para abrir este treino.'
    : ownWorkoutId
      ? ownWorkout.accessDenied ? 'Este treino está indisponível para sua conta.'
        : ownWorkout.error ? 'Não foi possível atualizar este treino.'
          : !loading && !workout ? 'Treino não encontrado.' : ''
      : fallbackLoadError;
  const [session, setSession] = useState<{ key: string; execution: WorkoutExecution } | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoCurrent, setVideoCurrent] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completionHeading = useRef<HTMLHeadingElement | null>(null);
  const [catalogVideos, setCatalogVideos] = useState<Map<string, string> | null>(null);
  const needsCatalog = Boolean(workout?.treino?.some((name, index) => name && !workout.videoUrls?.[index]));

  useEffect(() => {
    let active = true;
    if (!needsCatalog || !ownWorkout.online || catalogVideos) return;
    void fetchAvailableExercises().then(({ data }) => {
      if (!active || !data) return;
      const videoByName = new Map<string, string>();
      data.forEach((exercise) => {
        const url = exercise.videoUrl1080 || exercise.videoUrl720 || exercise.videoUrl;
        if (url) {
          videoByName.set(normalizeName(exercise.nomeDoTreino), url);
        }
      });
      setCatalogVideos(videoByName);
    });
    return () => { active = false; };
  }, [catalogVideos, needsCatalog, ownWorkout.online]);

  useEffect(() => {
    if (ownWorkoutId || !ownWorkout.online) return;
    let active = true;
    const load = async () => {
      if (!targetUserId) {
        setWorkoutRecord({ scope: workoutScope, data: null });
        setLoadingRecord({ scope: workoutScope, loading: false });
        return;
      }
      setLoadingRecord({ scope: workoutScope, loading: !cachedWorkout });
      setLoadError(null);
      try {
        const result = workoutParam
          ? await fetchUserWorkoutById(targetUserId, workoutParam)
          : await refreshUserWorkoutsNow(targetUserId, false);
        if (!active) return;
        const loaded = Array.isArray(result.data) ? result.data[0] : result.data;
        if (loaded) {
          setWorkoutRecord({ scope: workoutScope, data: loaded });
        } else if (!result.error) {
          setWorkoutRecord({ scope: workoutScope, data: null });
        } else {
          if (result.accessDenied || /não encontrado|permission|permissão/i.test(result.error)) {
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
  }, [targetUserId, workoutScope, workoutParam, loadAttempt, ownWorkoutId, ownWorkout.online]);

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
      setCount: workout.seriesValues?.[index]?.length || Math.max(1, Math.floor(parseMetricValue(workout.seriesRep?.[index], 1))),
      videoUrl: workout.videoUrls?.[index] || catalogVideos?.get(normalizeName(String(name || ''))),
    }));
  }, [catalogVideos, workout]);

  const totalExercises = exerciseItems.length;
  const structure = JSON.stringify(exerciseItems.map((item) => [item.name, item.setCount]));
  const executionKey = isStudent && ownerUid && workout && totalExercises
    ? JSON.stringify([ownerUid, workout.id, structure])
    : '';
  const currentSession = session?.key === executionKey ? session.execution : null;
  const sessionReady = Boolean(currentSession);
  const execution = currentSession || newWorkoutExecution();
  const { exercise: currentExerciseIndex, set: currentSetIndex, completed: completedExercises, paused, ready: readyToFinish, elapsed: elapsedSeconds } = execution;
  const partial = isStudent && completedExercises.length < totalExercises;
  const currentExercise = exerciseItems[currentExerciseIndex];
  const currentSeriesCount = currentExercise?.setCount || 1;
  const currentProgress =
    currentExercise && !completedExercises.includes(currentExerciseIndex)
      ? currentSetIndex / Math.max(currentSeriesCount, 1)
      : 0;
  const progress = totalExercises
    ? Math.min(100, Math.round(((completedExercises.length + currentProgress) / totalExercises) * 100))
    : 0;
  const videoProgress = videoDuration ? Math.min(100, (videoCurrent / videoDuration) * 100) : 0;
  const videoTimeLabel = videoDuration
    ? `${formatDuration(Math.floor(videoCurrent))} / ${formatDuration(Math.floor(videoDuration))}`
    : '00:00 / 00:00';

  useEffect(() => {
    if (!executionKey) return;
    const setCounts = (JSON.parse(structure) as [string, number][]).map(([, count]) => count);
    setSession((previous) => previous?.key === executionKey
      ? previous
      : { key: executionKey, execution: readWorkoutExecution(executionKey, setCounts) });
  }, [executionKey, structure]);

  useEffect(() => {
    if (executionKey && currentSession && !saving && !saved) {
      rememberWorkoutExecution(executionKey, currentSession);
    }
  }, [executionKey, currentSession, saving, saved]);

  useEffect(() => {
    if (!executionKey || !sessionReady || paused || readyToFinish || saved) return;
    const timer = window.setInterval(() => {
      setSession((previous) => previous?.key === executionKey && !previous.execution.paused && !previous.execution.ready
        ? { ...previous, execution: { ...previous.execution, elapsed: previous.execution.elapsed + 1 } }
        : previous);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [executionKey, sessionReady, paused, readyToFinish, saved]);

  useEffect(() => {
    if (readyToFinish || saved) completionHeading.current?.focus();
  }, [readyToFinish, saved]);

  useEffect(() => {
    setVideoDuration(0);
    setVideoCurrent(0);
    setVideoPlaying(false);
    setVideoReady(false);
    setVideoFailed(false);
    setVideoMuted(true);
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
      video.muted = true;
    }
  }, [currentExercise?.id, currentExercise?.videoUrl]);

  const updateExecution = (update: (previous: WorkoutExecution) => WorkoutExecution) =>
    setSession((previous) => previous?.key === executionKey
      ? { ...previous, execution: update(previous.execution) }
      : previous);

  const advance = (previous: WorkoutExecution) =>
    previous.exercise === totalExercises - 1
      ? { ...previous, ready: true }
      : { ...previous, exercise: previous.exercise + 1, set: 0 };

  const handleCompleteSet = () => updateExecution((previous) => {
    const exercise = exerciseItems[previous.exercise];
    if (previous.paused || previous.ready || !exercise) return previous;
    const performedSets = previous.performedSets + 1;
    if (previous.set + 1 < exercise.setCount) return { ...previous, set: previous.set + 1, performedSets };
    return advance({ ...previous, completed: [...previous.completed, previous.exercise], performedSets });
  });

  const handleSkipExercise = () => updateExecution((previous) =>
    previous.paused || previous.ready ? previous : advance(previous));

  const handleComplete = async () => {
    if (!workout || !targetUserId || saved || pendingCompletion.current) return;
    if (isStudent && !execution.performedSets) return;
    if (!navigator.onLine) {
      setCompletion({ scope: workoutScope, status: 'error', message: 'Sem conexão. Reconecte-se e tente concluir o treino novamente.' });
      return;
    }

    pendingCompletion.current = workoutScope;
    setCompletion({ scope: workoutScope, status: 'saving' });
    try {
      const result = await recordAssignedWorkoutSession(targetUserId, workout.id, isStudent ? {
        layout: workoutExerciseLayout(workout),
        completedExercises,
      } : undefined);
      if (result.error) {
        setCompletion({ scope: workoutScope, status: 'error', message: result.error });
        return;
      }
      if (executionKey) forgetWorkoutExecution(executionKey);
      setCompletion({ scope: workoutScope, status: 'saved' });
    } catch {
      setCompletion({ scope: workoutScope, status: 'error', message: 'Não foi possível registrar a conclusão. Seu progresso continua nesta tela. Tente novamente.' });
    } finally {
      pendingCompletion.current = null;
    }
  };

  const completionPanel = (
    <section className={`card ${styles.completion}`} aria-labelledby="workout-completion-title">
      <h2 ref={completionHeading} tabIndex={-1} id="workout-completion-title">
        {saved ? partial ? 'Execução registrada' : 'Treino concluído' : isStudent && !execution.performedSets ? 'Nenhuma série registrada' : 'Concluir treino'}
      </h2>
      {saved ? (
        <>
          <p role="status">{partial ? 'A execução parcial foi registrada no seu progresso.' : 'A conclusão foi registrada.'}</p>
          {isStudent && user && (user.personalAccountId || Number(user.codigoPersonal) > 0) && (
            <WorkoutFeedbackForm key={workoutScope} user={user} workoutName={workout?.nomeDoTreino} />
          )}
          {isStudent && <Link href="/progress" className="button secondary">Ver meu progresso</Link>}
          <Link href="/workouts" className="button primary">Voltar para treinos</Link>
        </>
      ) : isStudent && !execution.performedSets ? (
        <>
          <p>Marque pelo menos uma série para registrar uma execução.</p>
          <button type="button" className="student-start-button" onClick={() => updateExecution(newWorkoutExecution)}>Recomeçar treino</button>
          <Link href="/workouts" className="button secondary">Voltar para treinos</Link>
        </>
      ) : (
        <>
          {isStudent && (
            <p>
              {execution.performedSets} {execution.performedSets === 1 ? 'série registrada' : 'séries registradas'}
              {' · '}
              {completedExercises.length} de {totalExercises} {totalExercises === 1 ? 'exercício concluído' : 'exercícios concluídos'}
              {' · '}{formatDuration(elapsedSeconds)}
            </p>
          )}
          {completionState?.status === 'error' && <p role="alert">{completionState.message}</p>}
          <button type="button" className="student-start-button" onClick={handleComplete} disabled={saving || !workout}>
            {saving ? 'Registrando…' : completionState?.status === 'error' ? 'Tentar novamente' : partial ? 'Registrar execução parcial' : 'Registrar conclusão'}
          </button>
        </>
      )}
    </section>
  );

  const workoutLoadNotice = loadMessage && (
    <div className="card">
      <p role="status">{loadMessage}</p>
      {ownWorkout.online && !ownWorkout.accessDenied && (ownWorkout.error || fallbackLoadError) && (
        <button
          type="button"
          className="button secondary"
          onClick={ownWorkoutId ? ownWorkout.refresh : () => setLoadAttempt((attempt) => attempt + 1)}
        >
          Tentar carregar novamente
        </button>
      )}
    </div>
  );

  if (isStudent) {
    if (workout?.arquivos) {
      return (
        <PageShell title="Treino arquivado">
          <div className={`card ${styles.completion}`}>
            <p>Esta rotina está disponível no histórico.</p>
            <Link href="/workouts" className="button primary">Ver treinos ativos</Link>
          </div>
        </PageShell>
      );
    }
    const currentSet = currentExercise?.sets?.[currentSetIndex];
    const repsLabel = currentSet?.reps ?? workoutSetMetric(currentExercise?.reps, currentSeriesCount, currentSetIndex);
    const cargaLabel = formatWorkoutMetric(currentSet?.load ?? workoutSetMetric(currentExercise?.carga, currentSeriesCount, currentSetIndex), 'kg');
    const intervaloLabel = formatWorkoutMetric(currentSet?.interval ?? workoutSetMetric(currentExercise?.intervalo, currentSeriesCount, currentSetIndex), 's');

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
            onClick={() => updateExecution((previous) => ({ ...previous, paused: !previous.paused }))}
            disabled={readyToFinish || !currentSession}
            aria-label={paused ? 'Retomar treino' : 'Pausar treino'}
            aria-pressed={paused}
          >
            {paused ? <IconPlay /> : <IconPause />}
          </button>
        </header>

        {workoutLoadNotice}
        {loading ? (
          <p className="card" role="status">Carregando treino…</p>
        ) : !workout ? (
          <div className={`card ${styles.completion}`}>
            {!loadMessage && <p>Nenhum treino ativo encontrado.</p>}
            <Link href="/workouts" className="button secondary">Voltar para treinos</Link>
          </div>
        ) : totalExercises === 0 ? (
          <div className={`card ${styles.completion}`}>
            <p>Este treino ainda não tem exercícios.</p>
            <Link href="/workouts" className="button secondary">Voltar para treinos</Link>
          </div>
        ) : readyToFinish || saved ? completionPanel : (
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

        {currentExercise && (
          <div className="student-current-card">
            <div className="student-current-header">
              <div className="student-current-number" aria-hidden="true">{currentExerciseIndex + 1}</div>
              <div className="student-current-info">
                <h2>{currentExercise.name}</h2>
                <span role="status">Série {currentSetIndex + 1} de {currentSeriesCount}</span>
              </div>
            </div>
            <dl className={styles.metrics}>
              <div><dt>Repetições</dt><dd>{repsLabel || '—'}</dd></div>
              <div><dt>Carga</dt><dd>{cargaLabel || '—'}</dd></div>
              <div><dt>Descanso</dt><dd>{intervaloLabel || '—'}</dd></div>
            </dl>
            <div className="student-current-sets">
              <span className="student-current-sets-title">Séries</span>
              <div className="student-current-sets-grid">
                {Array.from({ length: currentSeriesCount }).map((_, index) => {
                  const isCompleted = index < currentSetIndex || completedExercises.includes(currentExerciseIndex);
                  const isActive = index === currentSetIndex && !isCompleted;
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
                disabled={paused || !currentSession}
              >
                Completar série
              </button>
              <button
                type="button"
                className="student-start-skip"
                onClick={handleSkipExercise}
                disabled={paused || !currentSession}
              >
                Pular exercício
              </button>
            </div>
            {paused && <p className="subtle" role="status">Treino pausado. Use o botão de retomar para continuar.</p>}
          </div>
        )}

        {currentExercise?.videoUrl && videoFailed && <p className="subtle">Vídeo indisponível.</p>}
        {currentExercise?.videoUrl && !videoFailed && (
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
              onError={() => setVideoFailed(true)}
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

        <div className="student-start-upcoming">
          <h3>Próximos exercícios</h3>
          {exerciseItems.length > currentExerciseIndex + 1 ? (
            exerciseItems.slice(currentExerciseIndex + 1).map((exercise, index) => (
              <div key={exercise.id} className="student-start-card">
                <div className="student-start-index">
                  <span>{currentExerciseIndex + 2 + index}</span>
                </div>
                <div className="student-start-info">
                  <strong>{exercise.name}</strong>
                  <div className="student-start-meta">
                    <span>{exercise.setCount} {exercise.setCount === 1 ? 'série' : 'séries'}</span>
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
