'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Barbell } from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import PageShell from '@/components/PageShell';
import { getCachedExerciseCatalog, getExerciseLibraryFilters, rememberExerciseLibraryFilters, subscribeExerciseCatalog } from '@/lib/exerciseCatalogCache';
import { refreshAvailableExercises } from '@/lib/services/workouts';
import type { Exercise } from '@/lib/types/workout';
import styles from './page.module.css';

const pageSize = 24;
const searchKey = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR').trim();

export default function WorkoutCategoriesPage() {
  const { role, user } = useAuth();
  const uid = user?.uid || '';
  const canUseTemplates = role === 'personal' || role === 'professor' || role === 'admin';
  const [snapshot, setSnapshot] = useState(getCachedExerciseCatalog);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [previousFilters] = useState(() => getExerciseLibraryFilters(uid));
  const [search, setSearch] = useState(previousFilters?.search || '');
  const [category, setCategory] = useState(previousFilters?.category || '');
  const [visible, setVisible] = useState(previousFilters?.visible || pageSize);
  const retry = useCallback(() => {
    setError(false);
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => rememberExerciseLibraryFilters(uid, { search, category, visible }), [uid, search, category, visible]);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeExerciseCatalog((items) => {
      if (active) {
        setSnapshot({ items, savedAt: Date.now() });
        setError(false);
      }
    });
    void refreshAvailableExercises().then(({ data, error, accessDenied }) => {
      if (!active) return;
      if (data && !error) setSnapshot(getCachedExerciseCatalog());
      if (accessDenied) setSnapshot(null);
      setError(Boolean(error));
    });
    window.addEventListener('online', retry);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', retry);
    };
  }, [attempt, retry]);

  const results = useMemo(() => (snapshot?.items || []).map((item) => ({
    item,
    group: String(item.colecao || '').trim() || 'Geral',
    search: searchKey(`${item.nomeDoTreino} ${item.colecao}`),
  })).sort((a, b) => a.item.nomeDoTreino.localeCompare(b.item.nomeDoTreino, 'pt-BR')), [snapshot]);
  const groups = [...new Set(results.map(({ group }) => group))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const activeCategory = groups.includes(category) ? category : '';
  const query = searchKey(search);
  const filtered = results.filter((row) => (!activeCategory || activeCategory === row.group) && row.search.includes(query));

  return (
    <PageShell
      title="Biblioteca de exercícios"
      description="Encontre exercícios por nome ou grupo muscular e consulte os vídeos disponíveis."
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      <section className={styles.catalog} aria-label="Catálogo de exercícios">
        {canUseTemplates && <Link href="/workout/templates" className={`button secondary ${styles.more}`}>Modelos de treino</Link>}
        <div className={`card ${styles.filters}`}>
          <label>Buscar exercício
            <input type="search" placeholder="Ex. supino" value={search} onChange={(event) => {
              setSearch(event.target.value);
              setVisible(pageSize);
            }} />
          </label>
          <label>Coleção
            <select value={activeCategory} onChange={(event) => {
              setCategory(event.target.value);
              setVisible(pageSize);
            }}>
              <option value="">Todas as coleções</option>
              {groups.map((group) => <option key={group}>{group}</option>)}
            </select>
          </label>
        </div>

        {error && (
          <div className={`card ${styles.state}`}>
            <p role="alert">{snapshot?.items.length
              ? 'Não foi possível atualizar a biblioteca. Exibindo os exercícios da última consulta.'
              : 'Não foi possível carregar a biblioteca.'}</p>
            <button type="button" className="button secondary" onClick={retry}>Tentar novamente</button>
          </div>
        )}
        {!snapshot && !error && <p className="subtle" role="status">Buscando exercícios…</p>}
        {snapshot && filtered.length === 0 && !error && (
          <div className={`card ${styles.state}`}>
            <p>{results.length ? 'Nenhum exercício corresponde aos filtros.' : 'A biblioteca ainda não tem exercícios cadastrados.'}</p>
            {results.length > 0 && (
              <button type="button" className="button secondary" onClick={() => {
                setSearch('');
                setCategory('');
                setVisible(pageSize);
              }}>Limpar filtros</button>
            )}
          </div>
        )}
        {filtered.length > 0 && (
          <>
            <p className="subtle" role="status">{filtered.length} {filtered.length === 1 ? 'exercício' : 'exercícios'}</p>
            <ul className={styles.results}>
              {filtered.slice(0, visible).map(({ item, group }) => <ExerciseCard key={item.id} exercise={item} group={group} />)}
            </ul>
            {filtered.length > visible && (
              <button type="button" className={`button secondary ${styles.more}`} onClick={() => setVisible((count) => count + pageSize)}>Mostrar mais exercícios</button>
            )}
          </>
        )}
      </section>
    </PageShell>
  );
}

function ExerciseCard({ exercise, group }: { exercise: Exercise; group: string }) {
  const image = exercise.fotoDoTreino || (/^[A-Za-z0-9]{20}$/.test(exercise.id) ? `/workout-photos/exercises/${exercise.id}.jpg` : null);

  return (
    <li>
      <Link className={`card ${styles.exercise}`} href={`/workout/exercise/${encodeURIComponent(exercise.id)}`}>
        <span className={styles.thumb}>
          <Barbell size={24} aria-hidden="true" />
          {image && <img src={image} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} />}
        </span>
        <span className={styles.exerciseInfo}>
          <strong>{exercise.nomeDoTreino}</strong>
          <small>{group}</small>
        </span>
      </Link>
    </li>
  );
}
