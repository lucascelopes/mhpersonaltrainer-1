import {
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  query,
  where,
  orderBy,
  Timestamp,
  type DocumentData,
} from 'firebase/firestore';
import { db } from './firebase';
import { parseDateString } from '../utils/date';
import { changePrescribedWorkoutLoad } from '../utils/workoutMetrics';
import {
  AerobicWorkout,
  AerobicWorkoutItem,
  Exercise,
  UserWorkout,
  Workout,
  WorkoutExercise,
  WorkoutProgress,
  ExerciseProgress,
} from '../types/workout';

interface QueryResult<T> {
  data: T | null;
  error: string | null;
}

const coerceDate = (value: any): Date | undefined => {
  if (!value) return undefined;
  if (value instanceof Date) return value;
  if (value.toDate) return value.toDate();
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    const parsedString = parseDateString(value);
    if (parsedString) return parsedString;
    return undefined;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const coerceTimestamp = (value?: Date): Timestamp | undefined =>
  value ? Timestamp.fromDate(value) : undefined;

export async function fetchWorkouts(userId: string): Promise<QueryResult<Workout[]>> {
  try {
    const workoutsRef = collection(db, 'treinos');
    const q = query(
      workoutsRef,
      where('uid', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const snapshot = await getDocs(q);
    
    const workouts: Workout[] = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      createdAt: doc.data().createdAt?.toDate(),
      updatedAt: doc.data().updatedAt?.toDate(),
    })) as Workout[];
    
    return { data: workouts, error: null };
  } catch (error: any) {
    try {
      const workoutsRef = collection(db, 'treinos');
      const q = query(workoutsRef, where('uid', '==', userId));
      const snapshot = await getDocs(q);
      const workouts: Workout[] = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        createdAt: doc.data().createdAt?.toDate(),
        updatedAt: doc.data().updatedAt?.toDate(),
      })) as Workout[];
      workouts.sort((a, b) => {
        const aTime = a.createdAt?.getTime?.() || 0;
        const bTime = b.createdAt?.getTime?.() || 0;
        return bTime - aTime;
      });
      return { data: workouts, error: null };
    } catch (fallbackError: any) {
      return { data: null, error: fallbackError.message || error.message };
    }
  }
}

export async function fetchWorkoutById(workoutId: string): Promise<QueryResult<Workout>> {
  try {
    const docRef = doc(db, 'treinos', workoutId);
    const snapshot = await getDoc(docRef);
    
    if (!snapshot.exists()) {
      return { data: null, error: 'Workout not found' };
    }
    
    const workout: Workout = {
      id: snapshot.id,
      ...snapshot.data(),
      createdAt: snapshot.data().createdAt?.toDate(),
      updatedAt: snapshot.data().updatedAt?.toDate(),
    } as Workout;
    
    return { data: workout, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createWorkout(
  workout: Omit<Workout, 'id' | 'createdAt' | 'updatedAt'>
): Promise<QueryResult<Workout>> {
  try {
    const workoutsRef = collection(db, 'treinos');
    const docRef = await addDoc(workoutsRef, {
      ...workout,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    
    const newWorkout: Workout = {
      id: docRef.id,
      ...workout,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    return { data: newWorkout, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateWorkout(
  workoutId: string,
  updates: Partial<Workout>
): Promise<QueryResult<void>> {
  try {
    const docRef = doc(db, 'treinos', workoutId);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: Timestamp.now(),
    });
    
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function deleteWorkout(workoutId: string): Promise<QueryResult<void>> {
  try {
    const docRef = doc(db, 'treinos', workoutId);
    await deleteDoc(docRef);
    
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function fetchWorkoutExercises(workoutId: string): Promise<QueryResult<WorkoutExercise[]>> {
  try {
    const exercisesRef = collection(db, 'treinos', workoutId, 'exercicios');
    const snapshot = await getDocs(exercisesRef);
    
    const exercises: WorkoutExercise[] = snapshot.docs.map(doc => ({
      exerciseId: doc.id,
      ...doc.data(),
    })) as WorkoutExercise[];
    
    return { data: exercises, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function addExerciseToWorkout(
  workoutId: string,
  exercise: WorkoutExercise
): Promise<QueryResult<WorkoutExercise>> {
  try {
    const exercisesRef = collection(db, 'treinos', workoutId, 'exercicios');
    const docRef = await addDoc(exercisesRef, exercise);
    
    return { 
      data: { ...exercise, exerciseId: docRef.id }, 
      error: null 
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function removeExerciseFromWorkout(
  workoutId: string,
  exerciseId: string
): Promise<QueryResult<void>> {
  try {
    const docRef = doc(db, 'treinos', workoutId, 'exercicios', exerciseId);
    await deleteDoc(docRef);
    
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function saveWorkoutProgress(
  progress: Omit<WorkoutProgress, 'id'>
): Promise<QueryResult<WorkoutProgress>> {
  try {
    const progressRef = collection(db, 'workout_logs');
    const docRef = await addDoc(progressRef, {
      ...progress,
      date: Timestamp.fromDate(progress.date),
    });
    
    return { 
      data: { id: docRef.id, ...progress }, 
      error: null 
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function fetchWorkoutProgress(
  userId: string,
  workoutId?: string
): Promise<QueryResult<WorkoutProgress[]>> {
  try {
    const progressRef = collection(db, 'workout_logs');
    let q = query(progressRef, where('userId', '==', userId), orderBy('date', 'desc'));
    
    if (workoutId) {
      q = query(
        progressRef,
        where('userId', '==', userId),
        where('workoutId', '==', workoutId),
        orderBy('date', 'desc')
      );
    }
    
    const snapshot = await getDocs(q);
    
    const progress: WorkoutProgress[] = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      date: doc.data().date?.toDate(),
    })) as WorkoutProgress[];
    
    return { data: progress, error: null };
  } catch (error: any) {
    try {
      const progressRef = collection(db, 'workout_logs');
      let q = query(progressRef, where('userId', '==', userId));

      if (workoutId) {
        q = query(progressRef, where('userId', '==', userId), where('workoutId', '==', workoutId));
      }

      const snapshot = await getDocs(q);
      const progress: WorkoutProgress[] = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        date: doc.data().date?.toDate(),
      })) as WorkoutProgress[];
      progress.sort((a, b) => {
        const aTime = a.date?.getTime?.() || 0;
        const bTime = b.date?.getTime?.() || 0;
        return bTime - aTime;
      });
      return { data: progress, error: null };
    } catch (fallbackError: any) {
      return { data: null, error: fallbackError.message || error.message };
    }
  }
}

export async function fetchAvailableExercises(category?: string): Promise<QueryResult<any[]>> {
  try {
    const exercisesRef = collection(db, 'treinors');
    let q = query(exercisesRef);
    
    if (category) {
      q = query(exercisesRef, where('colecao', '==', category));
    }
    
    const snapshot = await getDocs(q);
    
    const exercises = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        nomeDoTreino: data.treinosNoLIst || data.nomeDoTreino || 'Exercicio',
        colecao: data.colecao || 'geral',
        videoUrl: data.videoUrl,
        videoUrl1080: data.videoUrl1080,
        videoUrl720: data.videoUrl720,
        fotoDoTreino: data.fotoDoTreino,
        seriesRep: data.seriesRep,
        carga: data.carga,
        intervalo: data.intervalo,
        adicionados: data.Adicionados,
      } as Exercise;
    });

    return { data: exercises, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function fetchExerciseById(exerciseId: string): Promise<QueryResult<Exercise>> {
  try {
    const ref = doc(db, 'treinors', exerciseId);
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) {
      return { data: null, error: 'Exercício não encontrado' };
    }
    const data = snapshot.data();
    const exercise: Exercise = {
      id: snapshot.id,
      nomeDoTreino: data.treinosNoLIst || data.nomeDoTreino || 'Exercicio',
      colecao: data.colecao || 'geral',
      videoUrl: data.videoUrl,
      videoUrl1080: data.videoUrl1080,
      videoUrl720: data.videoUrl720,
      fotoDoTreino: data.fotoDoTreino,
      seriesRep: data.seriesRep,
      carga: data.carga,
      intervalo: data.intervalo,
      adicionados: data.Adicionados,
    };
    return { data: exercise, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

const asMetric = (value: unknown, fallback: number | string) =>
  typeof value === 'number' || typeof value === 'string' ? value : fallback;

function exerciseConfigsForWorkout(workout: UserWorkout, data: DocumentData): WorkoutExercise[] | undefined {
  const native = Array.isArray(data.exerciseConfigs) ? data.exerciseConfigs : [];
  const web = Array.isArray(data.seriesValues) ? data.seriesValues : [];
  if (!native.length && !web.length) return undefined;
  return workout.treino.map((nome, index) => {
    const saved = native[index];
    const config = saved && typeof saved === 'object' && saved.nome === nome ? saved : undefined;
    const webRow = web[index];
    const webSets = Array.isArray(webRow) ? webRow : webRow?.sets;
    const summaryMatches = !config || [
      [workout.seriesRep?.[index], config.series],
      [workout.repeticoes?.[index], config.repeticoes],
      [workout.carga?.[index], config.carga],
      [workout.intervalo?.[index], config.intervalo],
    ].every(([metric, configMetric]) => metric == null || configMetric == null || String(metric).trim() === String(configMetric).trim());
    const activeConfig = summaryMatches ? config : undefined;
    const nativeSets = Array.isArray(activeConfig?.seriesDetalhes) ? activeConfig.seriesDetalhes : [];
    return {
      ...config,
      exerciseId: config?.exerciseId || `${workout.id}-${index}`,
      nome,
      series: asMetric(activeConfig?.series ?? workout.seriesRep?.[index], 3),
      repeticoes: asMetric(activeConfig?.repeticoes ?? workout.repeticoes?.[index], 12),
      carga: asMetric(activeConfig?.carga ?? workout.carga?.[index], 0),
      intervalo: asMetric(activeConfig?.intervalo ?? workout.intervalo?.[index], 60),
      videoUrl: config?.videoUrl || workout.videoUrls?.[index] || '',
      seriesDetalhes: nativeSets.length ? nativeSets : Array.isArray(webSets)
        ? webSets.map((entry) => ({
            repeticoes: asMetric(entry?.reps, ''),
            carga: asMetric(entry?.load, ''),
            intervalo: asMetric(entry?.interval, ''),
          }))
        : [],
    };
  });
}

function mapAssignedWorkout(id: string, data: DocumentData): UserWorkout {
  const workout: UserWorkout = {
    id,
    nomeDoTreino: data.nomeDoTreino || data.nomeDotreino || data.nome || 'Treino',
    obsInstrucao: data.obsInstrucao,
    duracao: data.duracao,
    treino: data.treino || [],
    seriesRep: data.seriesRep || [],
    repeticoes: data.repeticoes || [],
    carga: data.carga || [],
    intervalo: data.intervalo || [],
    videoUrls: data.videoUrls || [],
    arquivos: data.arquivos === true || data.arquivos === 'true',
    diasDaSemana: data.diasDaSemana || [],
    lastCompletedAt: coerceDate(data.lastCompletedAt),
    lastSessionAt: coerceDate(data.lastSessionAt),
    lastSessionStatus: data.lastSessionStatus,
    lastSessionRemainingExercises: data.lastSessionRemainingExercises,
    data: coerceDate(data.data),
    createdAt: coerceDate(data.createdAt),
    updatedAt: coerceDate(data.updatedAt),
  };
  workout.exerciseConfigs = exerciseConfigsForWorkout(workout, data);
  return workout;
}

const omitUndefined = (record: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));

function workoutUpdates(updates: Partial<UserWorkout>) {
  const { data, exerciseConfigs, ...fields } = updates;
  return {
    ...omitUndefined(fields),
    ...(data && { data: coerceTimestamp(data) }),
    ...(exerciseConfigs && Array.isArray(fields.treino) && {
      seriesValues: exerciseConfigs.map((exercise) => ({
        sets: (exercise.seriesDetalhes || []).map((set) => ({
          reps: String(set.repeticoes ?? exercise.repeticoes ?? '').trim(),
          load: String(set.carga ?? exercise.carga ?? '').trim(),
          interval: String(set.intervalo ?? exercise.intervalo ?? '').trim(),
        })),
      })),
    }),
    ...(exerciseConfigs && {
      exerciseConfigs: exerciseConfigs.map(({ seriesDetalhes, extraFields, ...exercise }) => ({
        ...omitUndefined(exercise),
        ...(seriesDetalhes && { seriesDetalhes: seriesDetalhes.map((set) => omitUndefined({ ...set })) }),
        ...(extraFields && { extraFields: extraFields.map((field) => omitUndefined({ ...field })) }),
      })),
    }),
    updatedAt: Timestamp.now(),
  };
}

function assignedWorkoutRows(
  documents: ReadonlyArray<{ id: string; data: () => DocumentData }>,
  archived: boolean,
): UserWorkout[] {
  return documents
    .map((item) => mapAssignedWorkout(item.id, item.data()))
    .filter((workout) => Boolean(workout.arquivos) === archived)
    .sort((a, b) => b.nomeDoTreino.localeCompare(a.nomeDoTreino, 'pt-BR', { sensitivity: 'base' }));
}

export async function fetchUserWorkouts(
  userId: string,
  archived = false,
): Promise<QueryResult<UserWorkout[]>> {
  try {
    const snapshot = await getDocs(collection(db, 'users', userId, 'createTreinos'));
    return { data: assignedWorkoutRows(snapshot.docs, archived), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export function listenToActiveUserWorkouts(
  userId: string,
  onRows: (workouts: UserWorkout[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    collection(db, 'users', userId, 'createTreinos'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
        onRows(assignedWorkoutRows(snapshot.docs, false));
      }
    },
    onError,
  );
}

export async function fetchUserWorkoutById(
  userId: string,
  workoutId: string
): Promise<QueryResult<UserWorkout>> {
  try {
    const ref = doc(db, 'users', userId, 'createTreinos', workoutId);
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) {
      return { data: null, error: 'Treino não encontrado' };
    }
    const workout = mapAssignedWorkout(snapshot.id, snapshot.data());
    return { data: workout, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createUserWorkout(
  userId: string,
  workout: Omit<UserWorkout, 'id'>
): Promise<QueryResult<UserWorkout>> {
  try {
    const workoutsRef = collection(db, 'users', userId, 'createTreinos');
    const payload = { ...workoutUpdates(workout), createdAt: Timestamp.now() };
    const docRef = await addDoc(workoutsRef, payload);

    return {
      data: { id: docRef.id, ...workout, createdAt: new Date(), updatedAt: new Date() },
      error: null,
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateUserWorkout(
  userId: string,
  workoutId: string,
  updates: Partial<UserWorkout>
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'users', userId, 'createTreinos', workoutId);
    await updateDoc(ref, workoutUpdates(updates));
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateUserWorkoutSetLoad(
  userId: string,
  workoutId: string,
  exercise: Pick<WorkoutExercise, 'exerciseId' | 'nome'>,
  setIndex: number,
  weight: number,
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'users', userId, 'createTreinos', workoutId);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('Treino não encontrado');
      const current = mapAssignedWorkout(workoutId, snapshot.data());
      const exercises = current.exerciseConfigs;
      const index = current.treino.findIndex((name, i) =>
        name === exercise.nome && (exercises?.[i]?.exerciseId || workoutId + '-' + i) === exercise.exerciseId
      );
      if (index < 0) throw new Error('O exercício foi alterado. Reabra o treino para ajustar a carga.');
      if (!exercises) {
        const carga = current.treino.map((_, i) => (i === index ? weight : current.carga?.[i] ?? ''));
        transaction.update(ref, workoutUpdates({ carga }));
        return;
      }
      const updated = changePrescribedWorkoutLoad(exercises[index], setIndex, weight);
      if (!updated) throw new Error('A série foi alterada. Reabra o treino para ajustar a carga.');
      transaction.update(ref, workoutUpdates({
        treino: current.treino,
        carga: current.treino.map((_, i) => (i === index ? updated.carga ?? '' : current.carga?.[i] ?? '')),
        exerciseConfigs: exercises.map((entry, i) => i === index ? updated : entry),
      }));
    });
    return { data: undefined, error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : 'Não foi possível salvar a carga.' };
  }
}

export async function archiveUserWorkout(
  userId: string,
  workoutId: string,
  archived: boolean
): Promise<QueryResult<void>> {
  return updateUserWorkout(userId, workoutId, { arquivos: archived });
}


const normalizeAerobicItems = (data: any): AerobicWorkoutItem[] => {
  if (Array.isArray(data?.items)) {
    const items = data.items.flatMap((item: any) => {
      const nome = String(item?.nome || item?.treino || '').trim();
      if (!nome) return [];
      const activity: AerobicWorkoutItem = { nome };
      for (const key of ['duracaoMin', 'series', 'repeticoes', 'carga'] as const) {
        const value = item?.[key];
        if ((typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
            Number.isFinite(Number(value))) activity[key] = Number(value);
      }
      if (typeof item.intensidade === 'string' && item.intensidade.trim()) {
        activity.intensidade = item.intensidade.trim();
      }
      return [activity];
    });
    if (items.length) return items;
  }
  const treinos = Array.isArray(data?.treinos)
    ? data.treinos
    : Array.isArray(data?.treino)
    ? data.treino
    : data?.treino
    ? String(data.treino)
        .split('\n')
        .map((item: string) => item.trim())
        .filter(Boolean)
    : [];
  return treinos.map((item: unknown) => String(item ?? '').trim()).filter(Boolean).map((nome: string) => ({ nome }));
};


export async function fetchAerobicWorkouts(userId: string): Promise<QueryResult<AerobicWorkout[]>> {
  try {
    const snapshot = await getDocs(collection(db, 'users', userId, 'treinoaerobico'));
    return { data: snapshot.docs.map((entry) => mapAerobicWorkout(entry.id, entry.data())), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export function listenToAerobicWorkouts(
  userId: string,
  onWorkouts: (workouts: AerobicWorkout[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    collection(db, 'users', userId, 'treinoaerobico'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
        onWorkouts(snapshot.docs.map((entry) => mapAerobicWorkout(entry.id, entry.data())));
      }
    },
    onError,
  );
}

export async function createAerobicWorkout(
  userId: string,
  workout: Omit<AerobicWorkout, 'id'>
): Promise<QueryResult<AerobicWorkout>> {
  try {
    const ref = collection(db, 'users', userId, 'treinoaerobico');
    const items = workout.items || (workout.treinos || []).map((nome) => ({ nome }));
    const treinos = items.map((item) => item.nome);
    const payload: any = {
      ...workout,
      items,
      treinos,
      treino: workout.treino || treinos[0] || '',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };
    if (workout.data) {
      payload.data = coerceTimestamp(workout.data);
    }
    const docRef = await addDoc(ref, payload);
    return {
      data: {
        id: docRef.id,
        ...workout,
        items,
        treinos,
        treino: payload.treino,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      error: null,
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}


export async function fetchAerobicWorkoutById(
  userId: string,
  workoutId: string
): Promise<QueryResult<AerobicWorkout>> {
  try {
    const ref = doc(db, 'users', userId, 'treinoaerobico', workoutId);
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) {
      return { data: null, error: 'Treino aeróbico não encontrado.' };
    }
    return { data: mapAerobicWorkout(snapshot.id, snapshot.data()), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

function mapAerobicWorkout(id: string, data: DocumentData): AerobicWorkout {
  const items = normalizeAerobicItems(data);
  const treinos = items.map((item) => item.nome);
  return {
    id,
    items,
    treinos,
    treino: typeof data.treino === 'string' ? data.treino : treinos[0] || '',
    aquecimento: data.aquecimento,
    voltaacalma: data.voltaacalma,
    observacoes: data.observacoes,
    data: coerceDate(data.data),
    createdAt: data.createdAt?.toDate?.(),
    updatedAt: data.updatedAt?.toDate?.(),
  };
}

export function listenToAerobicWorkout(
  userId: string,
  workoutId: string,
  onWorkout: (workout: AerobicWorkout | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(db, 'users', userId, 'treinoaerobico', workoutId),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
        onWorkout(snapshot.exists() ? mapAerobicWorkout(snapshot.id, snapshot.data()) : null);
      }
    },
    onError,
  );
}


export async function updateAerobicWorkout(
  userId: string,
  workoutId: string,
  updates: Partial<AerobicWorkout>
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'users', userId, 'treinoaerobico', workoutId);
    const items = updates.items || (updates.treinos || []).map((nome) => ({ nome }));
    const treinos = items.length ? items.map((item) => item.nome) : updates.treinos;
    const payload: any = {
      ...updates,
      ...(items.length ? { items, treinos, treino: updates.treino || treinos?.[0] || '' } : {}),
      updatedAt: Timestamp.now(),
    };
    if (updates.data) {
      payload.data = coerceTimestamp(updates.data);
    }
    await updateDoc(ref, payload);
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}
