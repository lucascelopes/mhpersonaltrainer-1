import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDoc,
  getDocFromServer,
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
  runTransaction,
  serverTimestamp,
  setDoc,
  type DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from './firebase';
import { auth, firestoreEmulator } from '@/lib/firebaseClient';
import { readAssignedWorkoutExerciseIds, readAssignedWorkoutMedia, readAssignedWorkoutSets, readWorkoutSets, serializeNativeWorkoutExercises, serializeWorkoutSets, workoutExerciseLayout, type WorkoutExerciseOrder } from '@/lib/workoutSets';
import { clearExerciseCatalog, getCachedExerciseCatalog, rememberExerciseCatalog, shouldRefreshExerciseCatalog } from '@/lib/exerciseCatalogCache';
import { getCachedAerobicWorkouts, getCachedUserWorkouts, invalidateAerobicWorkouts, invalidateUserWorkouts, rejectAerobicWorkoutAccess, rejectUserWorkoutAccess, rememberAerobicWorkouts, rememberUserWorkouts, shouldRefreshUserWorkouts } from '@/lib/userWorkoutsCache';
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
  accessDenied?: boolean;
}

type WorkoutCreationResult<T> = QueryResult<T> & { differentSavedWorkout?: boolean };
const differentSavedWorkout = {
  data: null,
  error: 'Já existe uma versão salva deste treino. Suas alterações seguem no rascunho.',
  differentSavedWorkout: true,
};

let catalogRefresh: Promise<QueryResult<Exercise[]>> | null = null;
let catalogGeneration = 0;
const workoutRefreshes = new Map<string, Promise<QueryResult<UserWorkout[]>>>();
const workoutVersions = new Map<string, number>();
const aerobicRefreshes = new Map<string, Promise<QueryResult<AerobicWorkout[]>>>();
const aerobicVersions = new Map<string, number>();

const workoutCacheKey = (ownerUid: string, targetUid: string, archived: boolean) => JSON.stringify([ownerUid, targetUid, archived]);
const invalidateWorkoutLists = (targetUid: string, accessDenied = false) => {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return;
  for (const archived of [false, true]) {
    const key = workoutCacheKey(ownerUid, targetUid, archived);
    workoutVersions.set(key, (workoutVersions.get(key) || 0) + 1);
    workoutRefreshes.delete(key);
  }
  if (accessDenied) rejectUserWorkoutAccess(ownerUid, targetUid);
  else invalidateUserWorkouts(ownerUid, targetUid);
};
const invalidateAerobicLists = (targetUid: string, accessDenied = false) => {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return;
  const key = workoutCacheKey(ownerUid, targetUid, false);
  aerobicVersions.set(key, (aerobicVersions.get(key) || 0) + 1);
  aerobicRefreshes.delete(key);
  if (accessDenied) rejectAerobicWorkoutAccess(ownerUid, targetUid);
  else invalidateAerobicWorkouts(ownerUid, targetUid);
};

const isWorkoutAccessDenied = (code: unknown) => code === 'permission-denied' || code === 'unauthenticated';
const changedWorkoutSession = { data: null, error: 'Sua sessão mudou. Entre novamente para atualizar os treinos.', accessDenied: true };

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
  ...(Array.isArray(data.treino) ? { treino: normalizeWorkoutExerciseNames(data.treino) } : {}),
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

function firestoreDocumentFields(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, firestoreDocumentValue(value)]));
}

function firestoreDocumentValue(value: unknown): unknown {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (value instanceof Timestamp) return { timestampValue: value.toDate().toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreDocumentValue) } };
  if (value && typeof value === 'object') return { mapValue: { fields: firestoreDocumentFields(value as Record<string, unknown>) } };
  throw new Error('O treino contém um valor inválido.');
}

export async function createWorkout(
  workout: Omit<Workout, 'id' | 'createdAt' | 'updatedAt'> &
    Partial<Pick<UserWorkout, 'duracao' | 'diasDaSemana' | 'treino' | 'seriesRep' |
      'repeticoes' | 'carga' | 'intervalo' | 'videoUrls' | 'fotoUrls'>> & { objetivo?: string },
  workoutId?: string,
): Promise<WorkoutCreationResult<Workout>> {
  try {
    const workoutsRef = collection(db, 'treinos');
    const { seriesValues, ...fields } = workout;
    const content = {
      ...fields,
      ...(seriesValues && { seriesValues: serializeWorkoutSets(seriesValues) }),
    };
    const timestamp = Timestamp.now();
    const payload = { ...content, createdAt: timestamp, updatedAt: timestamp };
    const docRef = workoutId ? doc(workoutsRef, workoutId) : doc(workoutsRef);

    if (workoutId) {
      const currentUser = auth.currentUser;
      const projectId = db.app.options.projectId;
      if (!currentUser || !projectId) throw new Error('Entre novamente para salvar o treino.');

      // The create endpoint accepts an ID and rejects an existing document atomically.
      const baseUrl = firestoreEmulator
        ? `http://${firestoreEmulator.host}:${firestoreEmulator.port}`
        : 'https://firestore.googleapis.com';
      const endpoint = new URL(`/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/treinos`, baseUrl);
      endpoint.searchParams.set('documentId', workoutId);
      const token = await currentUser.getIdToken();
      if (auth.currentUser !== currentUser) throw new Error('Sua sessão mudou. Entre novamente para salvar o treino.');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: firestoreDocumentFields(payload) }),
        signal: AbortSignal.timeout?.(20000),
      });
      if (auth.currentUser !== currentUser) throw new Error('Sua sessão mudou. Entre novamente para salvar o treino.');
      if (response.status === 409) {
        const saved = await getDocFromServer(docRef);
        if (auth.currentUser !== currentUser || !saved.exists()) {
          throw new Error('Não foi possível confirmar a versão salva. Tente novamente.');
        }
        return sameWorkoutContent(content, saved.data())
          ? { data: mapWorkout(saved.id, saved.data()), error: null }
          : differentSavedWorkout;
      }
      if (!response.ok) throw new Error('Não foi possível confirmar o salvamento. Tente novamente com o rascunho.');
    } else {
      await setDoc(docRef, payload);
    }
    
    const newWorkout: Workout = {
      id: docRef.id,
      ...workout,
      createdAt: timestamp.toDate(),
      updatedAt: timestamp.toDate(),
    };
    
    return { data: newWorkout, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateWorkout(
  workoutId: string,
  updates: Partial<Workout>,
  order?: WorkoutExerciseOrder
): Promise<QueryResult<void>> {
  try {
    const docRef = doc(db, 'treinos', workoutId);
    const { seriesValues, ...fields } = updates;
    const payload = {
      ...fields,
      ...(seriesValues && { seriesValues: serializeWorkoutSets(seriesValues) }),
      updatedAt: Timestamp.now(),
    };
    if (order) {
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(docRef);
        const data = snapshot.data();
        if (!data) throw new Error('Treino não encontrado.');
        assertWorkoutExerciseOrder(workoutExerciseLayout({
          ...data, treino: normalizeWorkoutExerciseNames(data.treino), seriesValues: readWorkoutSets(data.seriesValues),
        }), order);
        transaction.update(docRef, payload);
      });
    } else {
      await updateDoc(docRef, payload);
    }
    
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export const WORKOUT_ORDER_CHANGED = 'A lista de exercícios mudou. Reabra o treino para editar a versão atual.';

function assertWorkoutExerciseOrder(layout: string, order: WorkoutExerciseOrder) {
  if (layout !== order.originalLayout) {
    throw new Error(WORKOUT_ORDER_CHANGED);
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

export const newExerciseId = () => doc(collection(db, 'treinors')).id;

export async function createExercise(
  exercise: TreinorExercisePayload,
  exerciseId: string = newExerciseId()
): Promise<QueryResult<{ id: string }>> {
  try {
    const docRef = doc(db, 'treinors', exerciseId);
    await setDoc(docRef, {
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
      const snapshot = await getDocsFromServer(collection(db, 'treinors'));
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
      if (auth.currentUser?.uid !== ownerUid) return changedWorkoutSession;
      if (isWorkoutAccessDenied(error?.code)) {
        if (generation === catalogGeneration) invalidateExerciseCatalog();
        return { data: null, error: 'O catálogo está indisponível para esta conta.', accessDenied: true };
      }
      return {
        data: getCachedExerciseCatalog()?.items ?? null,
        error: 'Não foi possível atualizar o catálogo de exercícios.',
      };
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

export function mapExerciseDetail(id: string, data: DocumentData): ExerciseDetail {
  return {
    id,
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
}

export async function fetchExerciseById(exerciseId: string): Promise<QueryResult<ExerciseDetail>> {
  try {
    const ref = doc(db, 'treinors', exerciseId);
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) {
      return { data: null, error: 'Exercício não encontrado' };
    }
    return { data: mapExerciseDetail(snapshot.id, snapshot.data()), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export function mapAssignedWorkout(id: string, data: DocumentData): UserWorkout {
  const storedExercises = Array.isArray(data.treino) ? data.treino : data.exercicios;
  const exerciseConfigs = data.exerciseConfigs ?? data.exercicios;
  const name = [data.nomeDoTreino, data.nomeDotreino, data.nome]
    .find((value): value is string => typeof value === 'string' && Boolean(value.trim()));
  const workout: UserWorkout = {
    id,
    nomeDoTreino: name || 'Treino',
    obsInstrucao: data.obsInstrucao,
    duracao: data.duracao,
    treino: normalizeWorkoutExerciseNames(storedExercises),
    seriesRep: data.seriesRep || [],
    repeticoes: data.repeticoes || [],
    carga: data.carga || [],
    intervalo: data.intervalo || [],
    videoUrls: data.videoUrls || [],
    fotoUrls: data.fotoUrls || [],
    arquivos: data.arquivos === true || data.arquivos === 'true',
    tipoTreino: typeof data.tipoTreino === 'string' ? data.tipoTreino : undefined,
    categoria: typeof data.categoria === 'string' ? data.categoria : undefined,
    concluido: data.concluido === true || data.concluido === 'true',
    diasDaSemana: Array.isArray(data.diasDaSemana)
      ? data.diasDaSemana.filter((day: unknown) => typeof day === 'string')
      : typeof data.diasDaSemana === 'string' ? data.diasDaSemana.split(/[,;]/).map((day: string) => day.trim()).filter(Boolean) : [],
    data: coerceDate(data.data),
    lastCompletedAt: coerceDate(data.lastCompletedAt),
    lastSessionAt: coerceDate(data.lastSessionAt),
    lastSessionStatus: data.lastSessionStatus,
    createdAt: coerceDate(data.createdAt) || coerceDate(data.dataCriacao),
    updatedAt: coerceDate(data.updatedAt),
  };
  workout.seriesValues = readAssignedWorkoutSets(workout, data.seriesValues, exerciseConfigs);
  Object.assign(workout, readAssignedWorkoutMedia(workout, exerciseConfigs));
  return workout;
}

function assignedWorkoutsFromSnapshot(snapshot: QuerySnapshot, archived: boolean): UserWorkout[] {
  return snapshot.docs
    .map((item) => mapAssignedWorkout(item.id, item.data()))
    .filter((workout) => Boolean(workout.arquivos) === archived)
    .sort((left, right) => right.nomeDoTreino.toLowerCase().localeCompare(left.nomeDoTreino.toLowerCase(), 'pt-BR'));
}

export function listenToUserWorkouts(
  ownerUid: string,
  targetUid: string,
  archived: boolean,
  onError: (accessDenied: boolean) => void,
) {
  return onSnapshot(
    collection(db, 'users', targetUid, 'createTreinos'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (auth.currentUser?.uid !== ownerUid || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      const key = workoutCacheKey(ownerUid, targetUid, archived);
      workoutVersions.set(key, (workoutVersions.get(key) || 0) + 1);
      rememberUserWorkouts(ownerUid, targetUid, archived, assignedWorkoutsFromSnapshot(snapshot, archived));
    },
    (error) => {
      if (auth.currentUser?.uid !== ownerUid) return;
      const accessDenied = isWorkoutAccessDenied(error.code);
      if (accessDenied) invalidateWorkoutLists(targetUid, true);
      onError(accessDenied);
    },
  );
}

async function fetchUserWorkoutsFromServer(
  userId: string,
  archived = false
): Promise<QueryResult<UserWorkout[]>> {
  try {
    const workoutsRef = collection(db, 'users', userId, 'createTreinos');
    // Firestore orderBy omits older documents that do not have nomeDoTreino.
    const snapshot = await getDocsFromServer(workoutsRef);
    return { data: assignedWorkoutsFromSnapshot(snapshot, archived), error: null };
  } catch (error: any) {
    return { data: null, error: error.message, accessDenied: isWorkoutAccessDenied(error.code) };
  }
}

const refreshUserWorkouts = (ownerUid: string, targetUid: string, archived: boolean): Promise<QueryResult<UserWorkout[]>> => {
  const key = workoutCacheKey(ownerUid, targetUid, archived);
  const pending = workoutRefreshes.get(key);
  if (pending) return pending;
  const version = workoutVersions.get(key) || 0;
  const request = fetchUserWorkoutsFromServer(targetUid, archived).then((result) => {
    if (auth.currentUser?.uid !== ownerUid) return changedWorkoutSession;
    if (version !== (workoutVersions.get(key) || 0)) {
      const current = getCachedUserWorkouts(ownerUid, targetUid, archived);
      return current ? { data: current.items, error: null } : refreshUserWorkouts(ownerUid, targetUid, archived);
    }
    if (result.accessDenied) invalidateWorkoutLists(targetUid, true);
    else if (result.data) rememberUserWorkouts(ownerUid, targetUid, archived, result.data);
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
    const workout = mapAssignedWorkout(snapshot.id, snapshot.data());
    return { data: workout, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

function sameWorkoutField(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length &&
      left.every((item, index) => sameWorkoutField(item, right[index]));
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(right)) return false;
  const expected = left as Record<string, unknown>;
  const saved = right as Record<string, unknown>;
  const keys = Object.keys(expected);
  return keys.length === Object.keys(saved).length && keys.every((key) =>
    Object.hasOwn(saved, key) && sameWorkoutField(expected[key], saved[key])
  );
}

function sameWorkoutContent(expected: Record<string, unknown>, saved: DocumentData): boolean {
  return Object.entries(expected).every(([key, value]) => sameWorkoutField(value, saved[key]));
}

export async function createUserWorkout(
  userId: string,
  workout: Omit<UserWorkout, 'id'>,
  workoutId?: string
): Promise<WorkoutCreationResult<UserWorkout>> {
  try {
    const workoutsRef = collection(db, 'users', userId, 'createTreinos');
    const { seriesValues, ...fields } = workout;
    const docRef = workoutId ? doc(workoutsRef, workoutId) : doc(workoutsRef);
    const timestamp = Timestamp.now();
    const content = {
      ...fields,
      ...(seriesValues && {
        seriesValues: serializeWorkoutSets(seriesValues),
        exerciseConfigs: serializeNativeWorkoutExercises(docRef.id, workout, seriesValues),
      }),
    };
    const payload = { ...content, createdAt: timestamp, updatedAt: timestamp };
    const newWorkout: UserWorkout = { id: docRef.id, ...workout, createdAt: timestamp.toDate(), updatedAt: timestamp.toDate() };
    let savedWorkout: UserWorkout | null = newWorkout;
    if (workoutId) {
      // A previous attempt may have committed before its confirmation reached the form.
      savedWorkout = await runTransaction(db, async (transaction) => {
        const existing = await transaction.get(docRef);
        if (existing.exists()) {
          const saved = existing.data();
          if (!sameWorkoutContent(content, saved)) {
            return null;
          }
          return mapAssignedWorkout(existing.id, saved);
        }
        transaction.set(docRef, payload);
        return newWorkout;
      });
    } else {
      await setDoc(docRef, payload);
    }
    invalidateWorkoutLists(userId);

    if (!savedWorkout) {
      return differentSavedWorkout;
    }
    return { data: savedWorkout, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateUserWorkout(
  userId: string,
  workoutId: string,
  updates: Partial<UserWorkout>,
  order?: WorkoutExerciseOrder
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'users', userId, 'createTreinos', workoutId);
    const { seriesValues, ...fields } = updates;
    const payload = { ...fields, updatedAt: Timestamp.now() };
    if (seriesValues) {
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const data = snapshot.data();
        if (!data) throw new Error('Treino não encontrado.');
        const current = mapAssignedWorkout(snapshot.id, data);
        if (order) assertWorkoutExerciseOrder(workoutExerciseLayout(current), order);
        transaction.update(ref, {
          ...payload,
          seriesValues: serializeWorkoutSets(seriesValues),
          exerciseConfigs: serializeNativeWorkoutExercises(workoutId, { ...current, ...fields }, seriesValues, data.exerciseConfigs, order),
        });
      });
    } else {
      await updateDoc(ref, payload);
    }
    invalidateWorkoutLists(userId);
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function recordAssignedWorkoutSession(
  userId: string,
  workoutId: string,
  execution?: { layout: string; completedExercises: number[] },
): Promise<QueryResult<void>> {
  try {
    const ref = doc(db, 'users', userId, 'createTreinos', workoutId);
    const error = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const data = snapshot.data();
      if (!data) return 'Este treino não está mais disponível.';
      const workout = mapAssignedWorkout(snapshot.id, data);
      if (workout.arquivos) return 'Este treino não está mais disponível.';
      if (execution && execution.layout !== workoutExerciseLayout(workout)) {
        return 'Os exercícios foram atualizados. Confira o treino antes de registrar a execução.';
      }
      const completed = new Set(execution?.completedExercises);
      const skipped = execution
        ? readAssignedWorkoutExerciseIds(workout, data.exerciseConfigs).filter((_, index) => !completed.has(index))
        : [];
      const sessionAt = serverTimestamp();
      transaction.update(ref, {
        lastSessionAt: sessionAt,
        lastSessionStatus: skipped.length ? 'partial' : 'completed',
        lastSessionRemainingExercises: skipped.length,
        lastSessionSkippedExercisesCount: skipped.length,
        lastSessionSkippedExerciseIds: skipped,
        ...(skipped.length ? {} : { lastCompletedAt: sessionAt }),
        updatedAt: sessionAt,
      });
      return null;
    });
    if (error) return { data: null, error };
    invalidateWorkoutLists(userId);
    return { data: undefined, error: null };
  } catch {
    return { data: null, error: 'Não foi possível registrar a execução. Seu progresso continua nesta tela.' };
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
    const snapshot = await getDocsFromServer(ref);
    const workouts = snapshot.docs.map((item) => mapAerobicWorkout(item.id, item.data()));
    return { data: workouts, error: null };
  } catch (error: any) {
    return { data: null, error: error.message, accessDenied: isWorkoutAccessDenied(error.code) };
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
      if (auth.currentUser?.uid !== ownerUid || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      const key = workoutCacheKey(ownerUid, targetUid, false);
      aerobicVersions.set(key, (aerobicVersions.get(key) || 0) + 1);
      rememberAerobicWorkouts(ownerUid, targetUid, snapshot.docs.map((item) => mapAerobicWorkout(item.id, item.data())));
    },
    (error) => {
      if (auth.currentUser?.uid !== ownerUid) return;
      if (isWorkoutAccessDenied(error.code)) invalidateAerobicLists(targetUid, true);
      onError(error.code);
    },
  );
}

const refreshAerobicWorkouts = (ownerUid: string, targetUid: string): Promise<QueryResult<AerobicWorkout[]>> => {
  const key = workoutCacheKey(ownerUid, targetUid, false);
  const pending = aerobicRefreshes.get(key);
  if (pending) return pending;
  const version = aerobicVersions.get(key) || 0;
  const request = fetchAerobicWorkoutsFromServer(targetUid).then((result) => {
    if (auth.currentUser?.uid !== ownerUid) return changedWorkoutSession;
    if (version !== (aerobicVersions.get(key) || 0)) {
      const current = getCachedAerobicWorkouts(ownerUid, targetUid);
      return current ? { data: current.items, error: null } : refreshAerobicWorkouts(ownerUid, targetUid);
    }
    if (result.accessDenied) invalidateAerobicLists(targetUid, true);
    else if (result.data) rememberAerobicWorkouts(ownerUid, targetUid, result.data);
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
