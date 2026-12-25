'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { fetchAvailableExercises, refreshAvailableExercises } from '@/lib/services/workouts';
import type { Exercise, WorkoutSet } from '@/lib/types/workout';
import { getEditableWorkoutSets, summarizeWorkoutSets } from '@/lib/workoutSets';
import { getMHWorkoutPhoto } from '@/lib/workoutPhotos';
import { getCachedExerciseCatalog, subscribeExerciseCatalog } from '@/lib/exerciseCatalogCache';
import { workoutTemplates, type WorkoutExerciseDraft, type WorkoutTemplate } from '@/lib/workoutTemplates';
import styles from './WorkoutComposer.module.css';

type SeriesDraft = Pick<WorkoutExerciseDraft, 'name' | 'sets' | 'reps' | 'load' | 'interval' | 'seriesValues'>;

export function SeriesEditor<T extends SeriesDraft>({ exercise, onChange }: { exercise: T; onChange: (next: T) => void }) {
  const defaults = { reps: exercise.reps, load: exercise.load, interval: exercise.interval };
  const values = getEditableWorkoutSets(exercise.seriesValues, exercise.sets, defaults);
  const count = values.length;
  const [removedSets, setRemovedSets] = useState<WorkoutSet[]>([]);
  const restorableCount = count + removedSets.length;
  const canDuplicate = restorableCount < 30;
  const focusAtCount = useRef<number | null>(null);
  const lastRepetitions = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusAtCount.current !== count) return;
    focusAtCount.current = null;
    lastRepetitions.current?.focus();
  }, [count]);

  const commit = (next: WorkoutSet[]) => onChange({
    ...exercise,
    sets: String(next.length),
    seriesValues: next,
    reps: summarizeWorkoutSets(next, 'reps'),
    load: summarizeWorkoutSets(next, 'load'),
    interval: summarizeWorkoutSets(next, 'interval'),
  });
  const change = (index: number, field: 'reps' | 'load' | 'interval', value: string) => {
    commit(values.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };
  const resize = (nextCount: number) => {
    if (nextCount === count) return;
    if (nextCount < count) {
      setRemovedSets([...values.slice(nextCount), ...removedSets]);
      commit(values.slice(0, nextCount));
      return;
    }
    const restoredCount = nextCount - count;
    const retained = [...values, ...removedSets.slice(0, restoredCount)];
    const lastSet = retained.at(-1) || defaults;
    setRemovedSets(removedSets.slice(restoredCount));
    commit(Array.from({ length: nextCount }, (_, index) => retained[index] || { ...lastSet }));
  };

  const duplicate = (index: number) => {
    if (!canDuplicate) return;
    focusAtCount.current = count + 1;
    commit([...values, { ...values[index] }]);
  };

  return <div className={styles.seriesEditor} role="group" aria-label={`Séries de ${exercise.name}`}>
    <div className={styles.seriesControls}>
      <label className={styles.setCount}>Quantidade de séries
        <select value={count} onChange={(event) => resize(Number(event.target.value))}>
          {Array.from({ length: Math.max(30, restorableCount) }, (_, index) => (
            <option value={index + 1} key={index + 1}>{index + 1}</option>
          ))}
        </select>
      </label>
      <button type="button" className={styles.addSeries} disabled={count >= 30} onClick={() => resize(count + 1)}>
        Adicionar série
      </button>
      {removedSets.length > 0 && (
        <button type="button" className={styles.addSeries} onClick={() => {
          focusAtCount.current = restorableCount;
          resize(restorableCount);
        }}>
          Restaurar séries
        </button>
      )}
    </div>
    {values.map((series, index) => (
      <div className={styles.seriesRow} key={index}>
        <strong className={styles.seriesNumber}>Série {index + 1}</strong>
        <button
          type="button"
          className={styles.duplicateSeries}
          aria-label={`Duplicar série ${index + 1}`}
          disabled={!canDuplicate}
          onClick={() => duplicate(index)}
        >
          Duplicar
        </button>
        <div className={styles.metrics}>
          {(['reps', 'load', 'interval'] as const).map((field) => (
            <label key={field}>
              {field === 'reps' ? 'Repetições' : field === 'load' ? 'Carga' : 'Descanso (s)'}
              <input
                ref={field === 'reps' && index === count - 1 ? lastRepetitions : undefined}
                value={series[field]}
                aria-label={`Série ${index + 1}: ${field === 'reps' ? 'repetições' : field === 'load' ? 'carga' : 'descanso em segundos'}`}
                inputMode={field === 'interval' ? 'numeric' : field === 'load' ? 'decimal' : 'text'}
                onChange={(event) => change(index, field, event.target.value)}
              />
            </label>
          ))}
        </div>
      </div>
    ))}
  </div>;
}

const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const useFallbackPhoto = (event: SyntheticEvent<HTMLImageElement>, name: string, category = '') => {
  const image = event.currentTarget;
  const fallback = getMHWorkoutPhoto(name, category);
  if (image.getAttribute('src') === fallback) {
    image.hidden = true;
    return;
  }
  image.src = fallback;
};

type WorkoutComposerProps = {
  selectedExercises: WorkoutExerciseDraft[];
  onExercisesChange: (exercises: WorkoutExerciseDraft[]) => void;
  onApplyTemplate: (template: WorkoutTemplate) => void;
  hasWorkoutDraft: boolean;
  activeTemplateId: string;
};

export default function WorkoutComposer({
  selectedExercises,
  onExercisesChange,
  onApplyTemplate,
  hasWorkoutDraft,
  activeTemplateId,
}: WorkoutComposerProps) {
  const [availableExercises, setAvailableExercises] = useState<Exercise[]>(() => getCachedExerciseCatalog()?.items || []);
  const [loading, setLoading] = useState(() => !getCachedExerciseCatalog());
  const [loadError, setLoadError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [visibleCount, setVisibleCount] = useState(24);
  const [customName, setCustomName] = useState('');
  const [pendingTemplate, setPendingTemplate] = useState<WorkoutTemplate | null>(null);
  const templateDialog = useRef<HTMLDialogElement>(null);
  const templateTrigger = useRef<HTMLButtonElement | null>(null);
  const [recentlyAddedId, setRecentlyAddedId] = useState('');
  const selectedCardRefs = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    if (!recentlyAddedId || !selectedExercises.some((exercise) => exercise.id === recentlyAddedId)) return;
    const card = selectedCardRefs.current.get(recentlyAddedId);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    setRecentlyAddedId('');
  }, [recentlyAddedId, selectedExercises]);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeExerciseCatalog((items) => {
      if (active) {
        setAvailableExercises(items);
        setLoading(false);
        setLoadError('');
      }
    });

    const load = catalogAttempt ? refreshAvailableExercises : fetchAvailableExercises;
    void load().then((result) => {
      if (!active) return;
      if (result.data) setAvailableExercises(result.data);
      if (result.accessDenied) setAvailableExercises([]);
      if (result.error) {
        setLoadError(result.data?.length
          ? 'Não foi possível atualizar o catálogo. Os exercícios da última consulta continuam disponíveis.'
          : 'Não foi possível carregar o catálogo agora. Você ainda pode adicionar exercícios manualmente.');
      } else {
        setLoadError('');
      }
      setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [catalogAttempt]);

  useEffect(() => {
    const dialog = templateDialog.current;
    if (pendingTemplate && dialog && !dialog.open) {
      dialog.returnValue = '';
      dialog.showModal();
    }
  }, [pendingTemplate]);

  const reloadCatalog = useCallback(() => {
    setLoadError('');
    setLoading(!getCachedExerciseCatalog());
    setCatalogAttempt((previous) => previous + 1);
  }, []);

  useEffect(() => {
    window.addEventListener('online', reloadCatalog);
    return () => window.removeEventListener('online', reloadCatalog);
  }, [reloadCatalog]);

  const categories = useMemo(
    () => [...new Set(availableExercises.map((exercise) => String(exercise.colecao || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [availableExercises]
  );

  const filteredExercises = useMemo(() => {
    const normalizedSearch = normalizeText(search);
    return availableExercises.filter((exercise) => {
      const name = String(exercise.nomeDoTreino || '');
      const exerciseCategory = String(exercise.colecao || '');
      const matchesCategory = category === 'all' || exerciseCategory === category;
      const matchesSearch = !normalizedSearch ||
        normalizeText(`${name} ${exerciseCategory}`).includes(normalizedSearch);
      return matchesCategory && matchesSearch;
    });
  }, [availableExercises, category, search]);

  useEffect(() => {
    setVisibleCount(24);
  }, [category, search]);

  const applyTemplate = (template: WorkoutTemplate) => {
    onApplyTemplate(template);
    setRecentlyAddedId(template.exercises[0]?.id || '');
  };

  const closeTemplateDialog = () => {
    setPendingTemplate(null);
    if (templateDialog.current?.returnValue !== 'apply') templateTrigger.current?.focus();
  };

  const addCatalogExercise = (exercise: Exercise) => {
    const name = String(exercise.nomeDoTreino || '').trim();
    if (!name || selectedExercises.some((item) =>
      item.id === exercise.id || normalizeText(item.name) === normalizeText(name)
    )) return;

    onExercisesChange([
      ...selectedExercises,
      {
        id: exercise.id,
        name,
        category: exercise.colecao || 'geral',
        photoUrl: getMHWorkoutPhoto(name, exercise.colecao || '', exercise.id),
        sets: String(exercise.seriesRep ?? '3'),
        reps: '10–12',
        load: String(exercise.carga ?? ''),
        interval: String(exercise.intervalo ?? '60'),
        videoUrl: exercise.videoUrl1080 || exercise.videoUrl720 || exercise.videoUrl || '',
      },
    ]);
    setRecentlyAddedId(exercise.id);
  };

  const addCustomExercise = () => {
    const name = customName.trim();
    if (!name || selectedExercises.some((item) => normalizeText(item.name) === normalizeText(name))) return;

    const id = `custom-${Date.now()}`;
    onExercisesChange([
      ...selectedExercises,
      {
        id,
        name,
        category: 'Personalizado',
        photoUrl: getMHWorkoutPhoto(name),
        sets: '3',
        reps: '10–12',
        load: '',
        interval: '60',
        videoUrl: '',
      },
    ]);
    setCustomName('');
    setRecentlyAddedId(id);
  };

  const removeExercise = (id: string) => {
    onExercisesChange(selectedExercises.filter((exercise) => exercise.id !== id));
  };

  return (
    <section className={styles.composer} aria-labelledby="workout-composer-title">
      {selectedExercises.length > 0 && (
        <div className={styles.selectedSection}>
          <div className={styles.selectedHeading}>
            <h4>Exercícios deste treino ({selectedExercises.length})</h4>
          </div>
          <div className={styles.selectedList}>
            {selectedExercises.map((exercise) => (
              <article
                className={styles.selectedExercise}
                key={exercise.id}
                tabIndex={-1}
                aria-label={exercise.name}
                ref={(node) => { if (node) selectedCardRefs.current.set(exercise.id, node); else selectedCardRefs.current.delete(exercise.id); }}
              >
                <div className={styles.selectedExerciseHeader}>
                  <img
                    src={exercise.photoUrl || getMHWorkoutPhoto(exercise.name, exercise.category, exercise.id)}
                    alt=""
                    loading="lazy"
                    onError={(event) => useFallbackPhoto(event, exercise.name, exercise.category)}
                  />
                  <div className={styles.selectedCopy}>
                    <strong>{exercise.name}</strong>
                    <span>{exercise.category || 'Exercício'}</span>
                  </div>
                  <button type="button" className={styles.remove} onClick={() => removeExercise(exercise.id)} aria-label={`Remover ${exercise.name}`}>
                    Remover
                  </button>
                </div>
                <div className={styles.selectedExerciseFields}>
                  <SeriesEditor exercise={exercise} onChange={(next) => onExercisesChange(selectedExercises.map((item) => item.id === exercise.id ? next : item))} />
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      <details className={styles.templates}>
        <summary>Usar um modelo de treino</summary>
        <div className={styles.templateGrid}>
          {workoutTemplates.map((template) => (
            <button
              key={template.id}
              type="button"
              className={`${styles.template} ${activeTemplateId === template.id ? styles.templateActive : ''}`}
              onClick={(event) => {
                if (!hasWorkoutDraft) {
                  applyTemplate(template);
                  return;
                }
                templateTrigger.current = event.currentTarget;
                setPendingTemplate(template);
              }}
              aria-pressed={activeTemplateId === template.id}
            >
              <img
                src={template.foto}
                alt=""
                loading="lazy"
                onError={(event) => useFallbackPhoto(event, template.nome)}
              />
              <span className={styles.templateContent}>
                <strong className={styles.templateTitle}>{template.title}</strong>
                <span className={styles.templateDescription}>{template.description}</span>
                <span className={styles.templateMeta}>
                  {template.dias.join(' · ')} · {template.exercises.length} exercícios
                </span>
              </span>
            </button>
          ))}
        </div>
      </details>

      <dialog ref={templateDialog} className={styles.templateDialog} onClose={closeTemplateDialog} aria-labelledby="workout-template-title">
        <h4 id="workout-template-title">Aplicar {pendingTemplate?.title}?</h4>
        <p>O modelo substitui o nome, o objetivo, a duração, os dias e os exercícios deste treino. O destino escolhido continua selecionado.</p>
        <div>
          <button type="button" className="button secondary" autoFocus onClick={() => templateDialog.current?.close()}>Manter treino</button>
          <button type="button" className="button primary" onClick={() => {
            if (!pendingTemplate) return;
            templateDialog.current?.close('apply');
            applyTemplate(pendingTemplate);
          }}>Aplicar modelo</button>
        </div>
      </dialog>

      <div id="biblioteca-do-treino" tabIndex={-1} className={styles.libraryHeader}>
        <div>
          <h4>Biblioteca de exercícios</h4>
          <p>Busque e adicione exercícios um por um.</p>
        </div>
        {(!loading && !loadError || availableExercises.length > 0) && <span>{availableExercises.length} no catálogo</span>}
      </div>

      <div className={styles.filters}>
        <label className={styles.search}>
          <span className={styles.visuallyHidden}>Buscar exercício</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar exercício ou grupo muscular"
          />
        </label>
        <label className={styles.categorySelect}>
          <span className={styles.visuallyHidden}>Filtrar por categoria</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">Todas as categorias</option>
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>

      <div className={styles.customExercise}>
        <label>
          <span className={styles.visuallyHidden}>Nome do exercício personalizado</span>
          <input
            value={customName}
            onChange={(event) => setCustomName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addCustomExercise();
              }
            }}
            placeholder="Ou digite um exercício que não está na lista"
          />
        </label>
        <button type="button" onClick={addCustomExercise} disabled={!customName.trim()}>
          Adicionar exercício
        </button>
      </div>

      <div className={styles.library} aria-live="polite" aria-busy={loading}>
        {loading && <p className={styles.message} role="status">Buscando exercícios…</p>}
        {loadError && (
          <div className={styles.catalogError}>
            <p className={styles.message} role="status">{loadError}</p>
            <button type="button" className="button secondary" onClick={reloadCatalog}>Tentar novamente</button>
          </div>
        )}
        {filteredExercises.length ? (
          filteredExercises.slice(0, visibleCount).map((exercise) => {
            const name = exercise.nomeDoTreino || 'Exercício';
            const alreadyAdded = selectedExercises.some((item) =>
              item.id === exercise.id || normalizeText(item.name) === normalizeText(name)
            );
            return (
              <article className={styles.exercise} key={exercise.id}>
                <img
                  src={getMHWorkoutPhoto(name, exercise.colecao || '', exercise.id)}
                  alt={`Imagem ilustrativa de ${name}`}
                  loading="lazy"
                  onError={(event) => useFallbackPhoto(event, name, exercise.colecao || '')}
                />
                <div className={styles.exerciseCopy}>
                  <strong>{name}</strong>
                  <span>{exercise.colecao || 'Geral'}</span>
                </div>
                <button type="button" onClick={() => addCatalogExercise(exercise)} disabled={alreadyAdded}>
                  {alreadyAdded ? 'Adicionado' : 'Adicionar'}
                </button>
              </article>
            );
          })
        ) : !loading && !loadError && (
          <p className={styles.message}>
            {availableExercises.length ? 'Nenhum exercício encontrado nessa busca.' : 'O catálogo está vazio. Adicione seus exercícios pelo campo acima.'}
          </p>
        )}
      </div>

      {filteredExercises.length > visibleCount && (
        <div className={styles.loadActions}>
          <button
            type="button"
            className={styles.loadMore}
            onClick={() => setVisibleCount((count) => Math.min(count + 24, filteredExercises.length))}
          >
            Carregar mais ({visibleCount} de {filteredExercises.length})
          </button>
          <button
            type="button"
            className={styles.loadMore}
            onClick={() => setVisibleCount(filteredExercises.length)}
          >
            Mostrar todos
          </button>
        </div>
      )}

    </section>
  );
}
