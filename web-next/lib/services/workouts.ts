import {
  collection,
  doc,
  getDocs,
  getDoc,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { db } from './firebase';
import { auth } from '@/lib/firebaseClient';
import { readWorkoutSets, serializeWorkoutSets } from '@/lib/workoutSets';
import { clearExerciseCatalog, getCachedExerciseCatalog, rememberExerciseCatalog, shouldRefreshExerciseCatalog } from '@/lib/exerciseCatalogCache';
import { getCachedAerobicWorkouts, getCachedUserWorkouts, invalidateAerobicWorkouts, invalidateUserWorkouts, rememberAerobicWorkouts, rememberUserWorkouts, shouldRefreshUserWorkouts } from '@/lib/userWorkoutsCache';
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

let catalogRefresh: Promise<QueryResult<Exercise[]>> | null = null;
let catalogGeneration = 0;
const workoutRefreshes = new Map<string, Promise<QueryResult<UserWorkout[]>>>();
const workoutVersions = new Map<string, number>();
const aerobicRefreshes = new Map<string, Promise<QueryResult<AerobicWorkout[]>>>();
const aerobicVersions = new Map<string, number>();

const workoutCacheKey = (ownerUid: string, targetUid: string, archived: boolean) => JSON.stringify([ownerUid, targetUid, archived]);
const invalidateWorkoutLists = (targetUid: string) => {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return;
  invalidateUserWorkouts(ownerUid, targetUid);
  for (const archived of [false, true]) {
    const key = workoutCacheKey(ownerUid, targetUid, archived);
    workoutVersions.set(key, (workoutVersions.get(key) || 0) + 1);
    workoutRefreshes.delete(key);
  }
};
const invalidateAerobicLists = (targetUid: string) => {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return;
  invalidateAerobicWorkouts(ownerUid, targetUid);
  const key = workoutCacheKey(ownerUid, targetUid, false);
  aerobicVersions.set(key, (aerobicVersions.get(key) || 0) + 1);
  aerobicRefreshes.delete(key);
};

const invalidateExerciseCatalog = () => {
  catalogGeneration += 1;
  catalogRefresh = null;
  clearExerciseCatalog();
};

const coerceDate = (value: any): Date | undefined => {
  if (!value) return undefined;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const normalizeWorkoutExerciseNames = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return '';
    const exercise = item as Record<string, unknown>;
    const name = [exercise.nome, exercise.name, exercise.nomeDoExercicio, exercise.nomeDoTreino, exercise.exerciseName]
      .find((candidate) => typeof candidate === 'string' && candidate.trim());
    return typeof name === 'string' ? name.trim() : '';
  });
};

export type TreinorExercisePayload = {
  nomeDoTreino: string;
  treinosNoLIst?: string | null;
  colecao?: string;
  videoUrl?: string | null;
  videoUrl1080?: string | null;
  videoUrl720?: string | null;
  fotoDoTreino?: string | null;
  seriesRep?: number | string | null;
  carga?: number | string | null;
  intervalo?: number | string | null;
  Adicionados?: number;
};

const mapWorkout = (id: string, data: DocumentData): Workout => ({
  ...data,
  id,
  seriesValues: readWorkoutSets(data.seriesValues),
  createdAt: coerceDate(data.createdAt),
  updatedAt: coerceDate(data.updatedAt),
} as Workout);

export async function fetchWorkouts(userId: string): Promise<QueryResult<Workout[]>> {
  try {
    const workoutsRef = collection(db, 'treinos');
    const q = query(
      workoutsRef,
      where('uid', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const snapshot = await getDocs(q);
    
    const workouts: Workout[] = snapshot.docs.map((item) => mapWorkout(item.id, item.data()));
    
    return { data: workouts, error: null };
  } catch (error: any) {
    try {
      const workoutsRef = collection(db, 'treinos');
      const q = query(workoutsRef, where('uid', '==', userId));
      const snapshot = await getDocs(q);
      const workouts: Workout[] = snapshot.docs.map((item) => mapWorkout(item.id, item.data()));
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
    
    const workout = mapWorkout(snapshot.id, snapshot.data());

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
    const { seriesValues, ...fields } = workout;
    const docRef = await addDoc(workoutsRef, {
      ...fields,
      ...(seriesValues && { seriesValues: serializeWorkoutSets(seriesValues) }),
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
    const { seriesValues, ...fields } = updates;
    await updateDoc(docRef, {
      ...fields,
      ...(seriesValues && { seriesValues: serializeWorkoutSets(seriesValues) }),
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

export async function createExercise(
  exercise: TreinorExercisePayload
): Promise<QueryResult<{ id: string }>> {
  try {
    const exercisesRef = collection(db, 'treinors');
    const docRef = await addDoc(exercisesRef, {
      ...exercise,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    invalidateExerciseCatalog();
    return { data: { id: docRef.id }, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function deleteExercise(exerciseId: string): Promise<QueryResult<void>> {
  try {
    const docRef = doc(db, 'treinors', exerciseId);
    await deleteDoc(docRef);
    invalidateExerciseCatalog();
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

const BATCH_LIMIT = 400;

export async function moveExercisesToCollection(
  sourceCollection: string,
  targetCollection: string
): Promise<QueryResult<{ moved: number }>> {
  try {
    const source = sourceCollection.trim();
    const target = targetCollection.trim();

    if (!source) {
      return { data: null, error: 'Colecao de origem invalida.' };
    }

    if (!target) {
      return { data: null, error: 'Colecao de destino invalida.' };
    }

    if (source === target) {
      return { data: null, error: 'Escolha colecoes diferentes para mover os exercicios.' };
    }

    const exercisesRef = collection(db, 'treinors');
    const snapshot = await getDocs(exercisesRef);
    const docsToMove = snapshot.docs.filter((docSnap) => {
      const currentCollection = String(docSnap.data().colecao || 'geral').trim();
      return currentCollection === source;
    });

    if (!docsToMove.length) {
      return { data: { moved: 0 }, error: null };
    }

    const updatedAt = Timestamp.now();
    for (let i = 0; i < docsToMove.length; i += BATCH_LIMIT) {
      const chunk = docsToMove.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      chunk.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          colecao: target,
          updatedAt,
        });
      });
      await batch.commit();
    }

    invalidateExerciseCatalog();

    return { data: { moved: docsToMove.length }, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function deleteCollectionExercises(
  collectionName: string
): Promise<QueryResult<{ deleted: number }>> {
  try {
    const source = collectionName.trim();

    if (!source) {
      return { data: null, error: 'Colecao invalida.' };
    }

    const exercisesRef = collection(db, 'treinors');
    const snapshot = await getDocs(exercisesRef);
    const docsToDelete = snapshot.docs.filter((docSnap) => {
      const currentCollection = String(docSnap.data().colecao || 'geral').trim();
      return currentCollection === source;
    });

    if (!docsToDelete.length) {
      return { data: { deleted: 0 }, error: null };
    }

    for (let i = 0; i < docsToDelete.length; i += BATCH_LIMIT) {
      const chunk = docsToDelete.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      chunk.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }

    invalidateExerciseCatalog();

    return { data: { deleted: docsToDelete.length }, error: null };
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

export const refreshAvailableExercises = (): Promise<QueryResult<Exercise[]>> => {
  if (catalogRefresh) return catalogRefresh;
  const generation = catalogGeneration;
  const ownerUid = auth.currentUser?.uid;
  const request = (async (): Promise<QueryResult<Exercise[]>> => {
    try {
      const snapshot = await getDocs(collection(db, 'treinors'));
      const exercises = snapshot.docs.map((docSnap): Exercise => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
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
      });
      if (generation === catalogGeneration && auth.currentUser?.uid === ownerUid) rememberExerciseCatalog(exercises);
      return { data: exercises, error: null };
    } catch (error: any) {
      return { data: null, error: error.message };
    }
  })();
  catalogRefresh = request;
  void request.finally(() => {
    if (catalogRefresh === request) catalogRefresh = null;
  });
  return request;
};

export async function fetchAvailableExercises(category?: string): Promise<QueryResult<Exercise[]>> {
  const cached = getCachedExerciseCatalog();
  if (cached) {
    if (shouldRefreshExerciseCatalog(cached)) void refreshAvailableExercises();
    return {
      data: category ? cached.items.filter((exercise) => exercise.colecao === category) : cached.items,
      error: null,
    };
  }
  const result = await refreshAvailableExercises();
  if (!result.data || !category) return result;
  return { data: result.data.filter((exercise) => exercise.colecao === category), error: result.error };
}

type ExerciseDetail = Exercise & { nomeOriginal?: string; treinosNoLIst?: string };

export async function fetchExerciseById(exerciseId: string): Promise<QueryResult<ExerciseDetail>> {
  try {
    const ref = doc(db, 'treinors', exerciseId);
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) {
      return { data: null, error: 'Exercício não encontrado' };
    }
    const data = snapshot.data();
    const exercise: ExerciseDetail = {
      id: snapshot.id,
      nomeOriginal: typeof data.nomeDoTreino === 'string' ? data.nomeDoTreino : undefined,
      treinosNoLIst: typeof data.treinosNoLIst === 'string' ? data.treinosNoLIst : undefined,
      nomeDoTreino: data.treinosNoLIst || data.nomeDoTreino || 'Exercício',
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

async function fetchUserWorkoutsFromServer(
  userId: string,
  archived = false
): Promise<QueryResult<UserWorkout[]>> {
  try {
    const workoutsRef = collection(db, 'users', userId, 'createTreinos');
    const q = query(workoutsRef, orderBy('nomeDoTreino', 'desc'));
    const snapshot = await getDocs(q);
    const workouts: UserWorkout[] = snapshot.docs.map(doc => ({
      id: doc.id,
      nomeDoTreino: doc.data().nomeDoTreino || 'Treino',
      obsInstrucao: doc.data().obsInstrucao,
      duracao: doc.data().duracao,
      treino: normalizeWorkoutExerciseNames(doc.data().treino),
      seriesRep: doc.data().seriesRep || [],
      repeticoes: doc.data().repeticoes || [],
      carga: doc.data().carga || [],
      intervalo: doc.data().intervalo || [],
      seriesValues: readWorkoutSets(doc.data().seriesValues),
      videoUrls: doc.data().videoUrls || [],
      fotoUrls: doc.data().fotoUrls || [],
      arquivos: doc.data().arquivos === true || doc.data().arquivos === 'true',
      diasDaSemana: doc.data().diasDaSemana || [],
      data: coerceDate(doc.data().data),
      lastCompletedAt: doc.data().lastCompletedAt?.toDate?.() || (doc.data().lastCompletedAt ? new Date(doc.data().lastCompletedAt) : undefined),
      createdAt: doc.data().createdAt?.toDate(),
      updatedAt: doc.data().updatedAt?.toDate(),
    }));
    const filtered = workouts.filter((workout) =>
      archived ? workout.arquivos === true : workout.arquivos !== true
    );
    return { data: filtered, error: null };
  } catch (error: any) {
    try {
      const workoutsRef = collection(db, 'users', userId, 'createTreinos');
      const q = query(workoutsRef);
      const snapshot = await getDocs(q);
      const workouts: UserWorkout[] = snapshot.docs.map(doc => ({
        id: doc.id,
        nomeDoTreino: doc.data().nomeDoTreino || 'Treino',
        obsInstrucao: doc.data().obsInstrucao,
        duracao: doc.data().duracao,
        treino: normalizeWorkoutExerciseNames(doc.data().treino),
        seriesRep: doc.data().seriesRep || [],
        repeticoes: doc.data().repeticoes || [],
        carga: doc.data().carga || [],
        intervalo: doc.data().intervalo || [],
        seriesValues: readWorkoutSets(doc.data().seriesValues),
        videoUrls: doc.data().videoUrls || [],
        fotoUrls: doc.data().fotoUrls || [],
        arquivos: doc.data().arquivos === true || doc.data().arquivos === 'true',
        diasDaSemana: doc.data().diasDaSemana || [],
        data: coerceDate(doc.data().data),
        lastCompletedAt: doc.data().lastCompletedAt?.toDate?.() || (doc.data().lastCompletedAt ? new Date(doc.data().lastCompletedAt) : undefined),
        createdAt: doc.data().createdAt?.toDate(),
        updatedAt: doc.data().updatedAt?.toDate(),
      }));
      const filtered = workouts.filter((workout) =>
        archived ? workout.arquivos === true : workout.arquivos !== true
      );
      filtered.sort((a, b) => {
        const aName = (a.nomeDoTreino || '').toLowerCase();
        const bName = (b.nomeDoTreino || '').toLowerCase();
        return bName.localeCompare(aName);
      });
      return { data: filtered, error: null };
    } catch (fallbackError: any) {
      return { data: null, error: fallbackError.message || error.message };
    }
  }
}

const refreshUserWorkouts = (ownerUid: string, targetUid: string, archived: boolean): Promise<QueryResult<UserWorkout[]>> => {
  const key = workoutCacheKey(ownerUid, targetUid, archived);
  const pending = workoutRefreshes.get(key);
  if (pending) return pending;
  const version = workoutVersions.get(key) || 0;
  const request = fetchUserWorkoutsFromServer(targetUid, archived).then((result) => {
    if (result.data && auth.currentUser?.uid === ownerUid && version === (workoutVersions.get(key) || 0)) {
      rememberUserWorkouts(ownerUid, targetUid, archived, result.data);
    }
    return result;
  });
  workoutRefreshes.set(key, request);
  void request.finally(() => {
    if (workoutRefreshes.get(key) === request) workoutRefreshes.delete(key);
  });
  return request;
};

export async function fetchUserWorkouts(userId: string, archived = false): Promise<QueryResult<UserWorkout[]>> {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return fetchUserWorkoutsFromServer(userId, archived);
  const cached = getCachedUserWorkouts(ownerUid, userId, archived);
  if (cached) {
    if (shouldRefreshUserWorkouts(cached)) void refreshUserWorkouts(ownerUid, userId, archived);
    return { data: cached.items, error: null };
  }
  return refreshUserWorkouts(ownerUid, userId, archived);
}

// Pages that show another person's records can render the local list immediately,
// then use this request to recheck current access and reconcile online changes.
export function refreshUserWorkoutsNow(userId: string, archived = false): Promise<QueryResult<UserWorkout[]>> {
  const ownerUid = auth.currentUser?.uid;
  return ownerUid
    ? refreshUserWorkouts(ownerUid, userId, archived)
    : fetchUserWorkoutsFromServer(userId, archived);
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
    const data = snapshot.data();
    const workout: UserWorkout = {
      id: snapshot.id,
      nomeDoTreino: data.nomeDoTreino || 'Treino',
      obsInstrucao: data.obsInstrucao,
      duracao: data.duracao,
      treino: normalizeWorkoutExerciseNames(data.treino),
      seriesRep: data.seriesRep || [],
      repeticoes: data.repeticoes || [],
      carga: data.carga || [],
      intervalo: data.intervalo || [],
      seriesValues: readWorkoutSets(data.seriesValues),
      videoUrls: data.videoUrls || [],
      fotoUrls: data.fotoUrls || [],
      arquivos: data.arquivos === true || data.arquivos === 'true',
      diasDaSemana: data.diasDaSemana || [],
      data: coerceDate(data.data),
      lastCompletedAt: data.lastCompletedAt?.toDate?.() || (data.lastCompletedAt ? new Date(data.lastCompletedAt) : undefined),
      createdAt: data.createdAt?.toDate(),
      updatedAt: data.updatedAt?.toDate(),
    };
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
    const { seriesValues, ...fields } = workout;
    const docRef = await addDoc(workoutsRef, {
      ...fields,
      ...(seriesValues && { seriesValues: serializeWorkoutSets(seriesValues) }),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    invalidateWorkoutLists(userId);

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
    const { seriesValues, ...fields } = updates;
    await updateDoc(ref, {
      ...fields,
      ...(seriesValues && { seriesValues: serializeWorkoutSets(seriesValues) }),
      updatedAt: Timestamp.now(),
    });
    invalidateWorkoutLists(userId);
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function deleteUserWorkout(
  userId: string,
  workoutId: string
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'users', userId, 'createTreinos', workoutId);
    await deleteDoc(ref);
    invalidateWorkoutLists(userId);
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateExercise(
  exerciseId: string,
  updates: Partial<Exercise> & {
    treinosNoLIst?: string | null;
    seriesRep?: number | string | null;
    carga?: number | string | null;
    intervalo?: number | string | null;
    videoUrl?: string | null;
    videoUrl1080?: string | null;
    videoUrl720?: string | null;
  }
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'treinors', exerciseId);
    await updateDoc(ref, {
      ...updates,
      updatedAt: Timestamp.now(),
    });
    invalidateExerciseCatalog();
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function fetchExerciseByName(name: string): Promise<QueryResult<Exercise>> {
  try {
    const exercisesRef = collection(db, 'treinors');
    const runQuery = async (field: string) => {
      const q = query(exercisesRef, where(field, '==', name), limit(1));
      return getDocs(q);
    };

    let snapshot = await runQuery('treinosNoLIst');
    if (snapshot.empty) {
      snapshot = await runQuery('nomeDoTreino');
    }

    if (snapshot.empty) {
      return { data: null, error: 'Exercicio nao encontrado' };
    }

    const docSnap = snapshot.docs[0];
    const data = docSnap.data();
    const exercise: Exercise = {
      id: docSnap.id,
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

export async function archiveUserWorkout(
  userId: string,
  workoutId: string,
  archived: boolean
): Promise<QueryResult<void>> {
  return updateUserWorkout(userId, workoutId, { arquivos: archived });
}


const normalizeAerobicItems = (data: any): AerobicWorkoutItem[] => {
  const items = Array.isArray(data?.items) ? data.items : null;
  if (items) {
    const normalized = items
      .map((item: any) => {
        const activity: AerobicWorkoutItem = { nome: String(item?.nome || item?.treino || '').trim() };
        for (const key of ['duracaoMin', 'series', 'repeticoes', 'carga'] as const) {
          const value = item?.[key];
          if (value !== '' && value != null && Number.isFinite(Number(value))) activity[key] = Number(value);
        }
        if (typeof item?.intensidade === 'string' && item.intensidade.trim()) activity.intensidade = item.intensidade.trim();
        return activity;
      })
      .filter((item: AerobicWorkoutItem) => item.nome);
    if (normalized.length) return normalized;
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

function mapAerobicWorkout(id: string, data: Record<string, any>): AerobicWorkout {
  const items = normalizeAerobicItems(data);
  return {
    id,
    items,
    treinos: items.map((item) => item.nome),
    treino: typeof data.treino === 'string' ? data.treino : items[0]?.nome,
    aquecimento: data.aquecimento,
    voltaacalma: data.voltaacalma,
    observacoes: data.observacoes,
    createdAt: data.createdAt?.toDate?.(),
    updatedAt: data.updatedAt?.toDate?.(),
  };
}

async function fetchAerobicWorkoutsFromServer(
  userId: string
): Promise<QueryResult<AerobicWorkout[]>> {
  try {
    const ref = collection(db, 'users', userId, 'treinoaerobico');
    const snapshot = await getDocs(ref);
    const workouts = snapshot.docs.map((item) => mapAerobicWorkout(item.id, item.data()));
    return { data: workouts, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export function listenToAerobicWorkouts(
  ownerUid: string,
  targetUid: string,
  onError: (code: string) => void,
) {
  return onSnapshot(
    collection(db, 'users', targetUid, 'treinoaerobico'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (auth.currentUser?.uid !== ownerUid || snapshot.metadata.fromCache) return;
      rememberAerobicWorkouts(ownerUid, targetUid, snapshot.docs.map((item) => mapAerobicWorkout(item.id, item.data())));
    },
    (error) => onError(error.code),
  );
}

const refreshAerobicWorkouts = (ownerUid: string, targetUid: string): Promise<QueryResult<AerobicWorkout[]>> => {
  const key = workoutCacheKey(ownerUid, targetUid, false);
  const pending = aerobicRefreshes.get(key);
  if (pending) return pending;
  const version = aerobicVersions.get(key) || 0;
  const request = fetchAerobicWorkoutsFromServer(targetUid).then((result) => {
    if (result.data && auth.currentUser?.uid === ownerUid && (aerobicVersions.get(key) || 0) === version) {
      rememberAerobicWorkouts(ownerUid, targetUid, result.data);
    }
    return result;
  }).finally(() => {
    if (aerobicRefreshes.get(key) === request) aerobicRefreshes.delete(key);
  });
  aerobicRefreshes.set(key, request);
  return request;
};

export function refreshAerobicWorkoutsNow(userId: string): Promise<QueryResult<AerobicWorkout[]>> {
  const ownerUid = auth.currentUser?.uid;
  return ownerUid ? refreshAerobicWorkouts(ownerUid, userId) : fetchAerobicWorkoutsFromServer(userId);
}

export async function fetchAerobicWorkouts(userId: string): Promise<QueryResult<AerobicWorkout[]>> {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return fetchAerobicWorkoutsFromServer(userId);
  const cached = getCachedAerobicWorkouts(ownerUid, userId);
  if (cached) {
    if (shouldRefreshUserWorkouts(cached)) void refreshAerobicWorkouts(ownerUid, userId);
    return { data: cached.items, error: null };
  }
  return refreshAerobicWorkouts(ownerUid, userId);
}


export async function createAerobicWorkout(
  userId: string,
  workout: Omit<AerobicWorkout, 'id'>
): Promise<QueryResult<AerobicWorkout>> {
  try {
    const ref = collection(db, 'users', userId, 'treinoaerobico');
    const items = workout.items || (workout.treinos || []).map((nome) => ({ nome }));
    const treinos = items.map((item) => item.nome);
    const payload = {
      ...workout,
      items,
      treinos,
      treino: workout.treino || treinos[0] || '',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };
    const docRef = await addDoc(ref, payload);
    invalidateAerobicLists(userId);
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
      return { data: null, error: 'Treino aer?bico n?o encontrado.' };
    }
    return {
      data: mapAerobicWorkout(snapshot.id, snapshot.data()),
      error: null,
    };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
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
    await updateDoc(ref, {
      ...updates,
      ...(items.length ? { items, treinos, treino: updates.treino || treinos?.[0] || '' } : {}),
      updatedAt: Timestamp.now(),
    });
    invalidateAerobicLists(userId);
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}
