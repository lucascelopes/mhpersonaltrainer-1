import { 
  addDoc,
  collection,
  collectionGroup,
  doc, 
  getDoc,
  getDocFromServer,
  type DocumentData,
  getDocs, 
  getDocsFromServer,
  onSnapshot,
  query, 
  where, 
  orderBy, 
  limit,
  updateDoc,
  runTransaction,
  serverTimestamp,
  arrayRemove,
  deleteField,
  DocumentReference
} from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDb } from './firebase';
import { listPersonalStudents, setPersonalStudentStatus } from './personalInvite';
import { User } from '../types/user';
import type { UserWorkout } from '../types/workout';
import { fetchEvaluations } from './evaluations';
import type { OnlineEvaluation, PhysicalEvaluation, PhysicalTestEvaluation } from '@/lib/types/evaluation';
import { isPremiumUserRecord } from './aiAccess';
import { clearPersonalStudentsCache, getCachedPersonalStudents } from '../personalStudentsCache';
import { clearDashboardCache } from '../dashboardCache';
import { forgetDocument, rememberDocument } from '../firestoreSnapshotCache';
import { getAdminDirectoryRole } from '../adminDirectoryRole';
import { readDirectoryDate } from '../adminOverview';
import { readFirestorePages } from './firestorePages';

export interface Treino {
  id: string;
  nome: string;
  tipo: string;
  duracao?: string;
  exercicios?: number;
  concluido: boolean;
  categoria?: string;
  dataCriacao?: Date;
  diasDaSemana?: string[];
  lastCompletedAt?: Date;
  lastSessionAt?: Date;
  lastSessionStatus?: UserWorkout['lastSessionStatus'];
}

export interface Aluno {
  id: string;
  uid: string;
  nome: string;
  email: string;
  photoUrl?: string;
  personalPhotoUrl?: string;
  ultimoAcesso?: Date;
  status: 'ativo' | 'inativo' | 'pendente';
  treinosConcluidos: number;
  alunoDesde?: Date;
  codigoAcademia?: string | number;
  vinculadoPorAcademia?: boolean;
  personalVinculadoEm?: Date;
  vinculoDireto?: boolean;
  vinculoPorId?: boolean;
}

export interface Avaliacao {
  id: string;
  tipo: string;
  data: Date;
  peso?: number;
  altura?: number;
  gorduraCorporal?: number;
  imc?: number;
  observacoes?: string;
  status?: import('@/lib/types/evaluation').EvaluationStatus;
}

export interface PersonalAccount {
  id: string;
  codigoPersonal: string;
  especialidade?: string;
  biografia?: string;
  totalAlunos: number;
  alunosAtivos: number;
}

export interface DashboardStats {
  totalTreinos: number;
  treinosConcluidos: number;
  sequenciaAtual: number;
  taxaConclusao: number;
  totalAlunos?: number;
  alunosAtivos?: number;
}

export interface PersonalProfile {
  id: string;
  uid: string;
  displayName: string;
  photoUrl?: string;
  bio?: string;
  especializacao?: string;
  codigoPersonal?: number;
  codigoAcademia?: string | number;
  phoneNumber?: string;
  cref?: string;
  instagram?: string;
  linkedin?: string;
  cidade?: string;
  estado?: string;
  location?: {
    latitude: number;
    longitude: number;
  };
  servicos?: Array<{
    servicos: string;
    descricao?: string;
    valor?: number;
  }>;
  horarioAtendimento?: {
    inicioSegSex?: Date;
    terminioSegSex?: Date;
    inicioSab?: Date;
    terminioSab?: Date;
    inicioDom?: Date;
    terminioDom?: Date;
  };
}

export const FREE_PERSONAL_STUDENTS_LIMIT = 4;

export interface PersonalStudentCapacity {
  allowed: boolean;
  premium: boolean;
  limit: number | null;
  currentStudents: number;
  remainingSlots: number | null;
  personalId: string | null;
  personalName: string;
  reason?: 'personal_not_found' | 'free_plan_limit_reached';
}

interface UpdateStudentStatusOptions {
  actorRole?: 'personal' | 'admin';
  personalId?: string;
  personalName?: string;
}

const toBool = (value: any) => value === true || value === 'true' || value === 1;

const normalizePersonalCode = (code?: string | number | null) => {
  if (code === null || code === undefined) {
    return { numeric: null as number | null, string: null as string | null };
  }
  const raw = String(code).trim();
  const numeric = raw.length ? Number(raw) : NaN;
  return {
    numeric: Number.isNaN(numeric) ? null : numeric,
    string: raw.length ? raw : null,
  };
};

const normalizeServicos = (value: any) => {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({
      servicos: item?.servicos || item?.nome || '',
      descricao: item?.descricao,
      valor: typeof item?.valor === 'number' ? item.valor : item?.preco,
    }))
    .filter((item) => item.servicos);
};

const normalizeHorario = (value: any) => {
  if (!value) return undefined;
  const toDate = (input: any) => {
    if (!input) return undefined;
    if (input.toDate) return input.toDate();
    if (input instanceof Date) return input;
    const parsed = new Date(input);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  };
  const horario = {
    inicioSegSex: toDate(value.inicioSegSex),
    terminioSegSex: toDate(value.terminioSegSex),
    inicioSab: toDate(value.inicioSab),
    terminioSab: toDate(value.terminioSab),
    inicioDom: toDate(value.inicioDom),
    terminioDom: toDate(value.terminioDom),
  };
  const hasAny = Object.values(horario).some(Boolean);
  return hasAny ? horario : undefined;
};

async function getUserDocument(uid: string): Promise<User | null> {
  try {
    const db = getFirebaseDb();
    const userDoc = await getDoc(doc(db, 'users', uid));
    
    if (!userDoc.exists()) {
      return null;
    }
    
    const data = userDoc.data();
    return {
      uid,
      email: data.email || '',
      displayName: data.displayName || data.display_name || '',
      photoUrl: data.photo_url,
      phoneNumber: data.phone_number || data.phoneNumber,
      birthday: data.birthday,
      genero: data.genero,
      createdTime: readDirectoryDate(data.created_time) || readDirectoryDate(data.createdTime) || new Date(),
      lastActiveTime: readDirectoryDate(data.last_active_time) || readDirectoryDate(data.lastActiveTime),
      professorAccount: getAdminDirectoryRole(data) === 'personal',
      admin: toBool(data.admin),
      academyAccount: toBool(data.academyAccount),
      assinatura: toBool(data.assinatura),
      tipoDeAssinatura: data.tipoDeAssinatura,
      planoChatGPT: toBool(data.planoChatGPT),
      acessoSuspenso: toBool(data.acessoSuspenso),
      codigoPersonal: data.codigoPersonal,
      personalAccountId: data.personalAccountId || data.personalAccount?.id,
      nameDoSeuPersonal: data.nameDoSeuPersonal,
      objetivoNoApp: data.objetivoNoApp,
      experiencia: data.expericencia,
      equipamento: data.equipamento,
      tempoPorSessao: data.tempoPorSessao,
      diasDeTreino: data.diasDeTreino,
      limitacao: data.limitacao,
      peso: data.peso,
      altura: data.altura,
      nivelDeAtividade: data.nivelDeAtividade,
      alunoDesde: readDirectoryDate(data.alunoDesde),
      metodoDePagamento: data.metodoDePagamento,
      chavePixDoPersonal: data.chavePixDoPersonal,
      cpfCnpj: data.cpfCnpj,
      customer: data.customer,
      subscribeId: data.subscribeId,
      stripeAtivo: data.stripeAtivo,
      stripeAccountId: data.stripeAccountId,
      bio: data.bio,
      cref: data.cref,
      instagram: data.instagram,
      linkedin: data.linkedin,
      cidade: data.cidade || data.city || data.cidadeAtual,
      estado: data.estado || data.uf || data.state,
      location: data.location || (data.latitude && data.longitude ? { latitude: data.latitude, longitude: data.longitude } : undefined),
      especializacao: data.especializacao,
      servicos: normalizeServicos(data.servicos).map((service) => ({
        nome: service.servicos,
        descricao: service.descricao,
        preco: service.valor,
      })),
      horarioAtendimento: normalizeHorario(data.horarioAtendimento),
      alunos: data.alunos?.map((ref: DocumentReference) => ref.id) || [],
      treinos: data.treinos || [],
      rotinaDeTreino: data.rotinaDeTreino || [],
    };
  } catch (error) {
    console.error('Error fetching user document:', error);
    return null;
  }
}

export function mapUserWorkoutToTreino(workout: UserWorkout): Treino {
  return {
    id: workout.id,
    nome: workout.nomeDoTreino,
    tipo: workout.tipoTreino || workout.categoria || 'Treino',
    categoria: workout.categoria,
    duracao: typeof workout.duracao === 'string' ? workout.duracao.trim() || undefined : undefined,
    exercicios: workout.treino.length,
    concluido: Boolean(workout.lastCompletedAt || workout.concluido),
    dataCriacao: workout.createdAt || workout.data,
    diasDaSemana: workout.diasDaSemana || [],
    lastCompletedAt: workout.lastCompletedAt,
    lastSessionAt: workout.lastSessionAt,
    lastSessionStatus: workout.lastSessionStatus,
  };
}

async function getTreinosDoAluno(uid: string): Promise<Treino[]> {
  const { refreshUserWorkoutsNow } = await import('./workouts');
  const result = await refreshUserWorkoutsNow(uid);
  if (!result.data) throw new Error(result.error || 'Não foi possível consultar os treinos.');
  return result.data.map(mapUserWorkoutToTreino)
    .sort((a, b) => (b.dataCriacao?.getTime() || 0) - (a.dataCriacao?.getTime() || 0))
    .slice(0, 10);
}

const isValidPersonalCode = (value?: string | number | null) => {
  if (value === null || value === undefined) return false;
  const raw = String(value).trim();
  if (!raw || raw === '0') return false;
  const numeric = Number(raw);
  return Number.isNaN(numeric) ? true : numeric > 0;
};

async function getCodigoPersonal(uid: string): Promise<string | null> {
  try {
    const db = getFirebaseDb();

    const personalAccountRef = collection(db, 'users', uid, 'personalAccount');
    const personalSnapshot = await getDocs(personalAccountRef);
    if (!personalSnapshot.empty) {
      const code = personalSnapshot.docs[0].data().codigoPersonal;
      if (isValidPersonalCode(code)) {
        return String(code);
      }
    }

    const professorAccountRef = collection(db, 'professorAccount');
    const professorSnapshot = await getDocs(
      query(professorAccountRef, where('uid', '==', uid), limit(1))
    );
    if (!professorSnapshot.empty) {
      const code = professorSnapshot.docs[0].data().codigoPersonal;
      if (isValidPersonalCode(code)) {
        return String(code);
      }
    }

    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      const data = userSnap.data();
      if (isValidPersonalCode(data.codigoPersonal)) {
        return String(data.codigoPersonal);
      }
    }

    return null;
  } catch (error) {
    console.error('Error fetching codigo personal:', error);
    return null;
  }
}

function hasDirectPersonalLink(data: DocumentData, uid: string) {
  const reference = data.personalAccount;
  return data.personalAccountId === uid ||
    (typeof reference?.path === 'string' ? reference.path === `users/${uid}` : reference?.id === uid);
}

export async function confirmLinkedStudent(personalId: string, studentId: string) {
  if (!personalId || !studentId || studentId.includes('/') || personalId === studentId) return null;
  const student = await getDocFromServer(doc(getFirebaseDb(), 'users', studentId));
  const data = student.data();
  if (!data || student.metadata.hasPendingWrites || !hasDirectPersonalLink(data, personalId)) return null;
  return { id: student.id, nome: data.display_name || data.displayName || 'Aluno' };
}

function mapRosterStudent(docSnap: { id: string; data: () => DocumentData }, uid: string): Aluno {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    uid: docSnap.id,
    nome: data.display_name || 'Aluno',
    email: data.email || '',
    photoUrl: data.photo_url,
    personalPhotoUrl: data.personal_photo_url || data.personalPhotoUrl,
    ultimoAcesso: readDirectoryDate(data.last_active_time) || readDirectoryDate(data.lastActiveTime),
    status: toBool(data.acessoSuspenso) ? 'inativo' : 'ativo',
    treinosConcluidos: data.treinosConcluidos || 0,
    alunoDesde: readDirectoryDate(data.alunoDesde),
    codigoAcademia: data.codigoAcademia,
    vinculadoPorAcademia: toBool(data.vinculadoPorAcademia),
    personalVinculadoEm: readDirectoryDate(data.personalVinculadoEm),
    vinculoDireto: hasDirectPersonalLink(data, uid),
    vinculoPorId: data.personalAccountId === uid,
  };
}

async function getAlunosDoPersonal(uid: string, options?: {
  throwOnError?: boolean;
  linkedStudents?: Aluno[];
}): Promise<Aluno[]> {
  try {
    const db = getFirebaseDb();
    const usersRef = collection(db, 'users');
    const alunosMap = new Map((options?.linkedStudents ?? []).map((student) => [student.id, student]));
    const addAluno = (docSnap: { id: string; data: () => DocumentData }) => {
      if (docSnap.id !== uid) alunosMap.set(docSnap.id, mapRosterStudent(docSnap, uid));
    };

    const personalAccountRef = collection(db, 'users', uid, 'personalAccount');
    const professorAccountRef = collection(db, 'professorAccount');
    const [, legacyStudents, userDoc, personalSnapshot, professorSnapshot] = await Promise.all([
      options?.linkedStudents ? Promise.resolve() : readFirestorePages(query(usersRef, where('personalAccountId', '==', uid)), 200, {
        onPage: (page) => {
          if (page.metadata.hasPendingWrites) {
            throw Object.assign(new Error('Lista de alunos ainda não sincronizada.'), { code: 'unavailable' });
          }
          page.forEach(addAluno);
        },
      }),
      listPersonalStudents().catch((error) => {
        console.warn('Falha ao carregar vínculos antigos de alunos:', error);
        return [];
      }),
      getDoc(doc(db, 'users', uid)),
      getDocs(personalAccountRef),
      getDocs(query(professorAccountRef, where('uid', '==', uid), limit(1))),
    ]);
    legacyStudents.forEach((student: any) => {
      if (student?.id && student.id !== uid && !alunosMap.has(student.id)) {
        alunosMap.set(student.id, { ...student, uid: student.id, vinculoDireto: student.personalId === uid });
      }
    });
    const refIds: string[] = [];
    const appendRefs = (refs: any[]) => {
      refs.forEach((ref) => {
        if (!ref) return;
        if (typeof ref === 'string') {
          refIds.push(ref);
        } else if (typeof ref.id === 'string') {
          refIds.push(ref.id);
        }
      });
    };
    if (userDoc.exists()) {
      const data = userDoc.data();
      if (Array.isArray(data.alunos)) {
        appendRefs(data.alunos);
      }
    }

    personalSnapshot.forEach((docItem) => {
      const data = docItem.data();
      if (Array.isArray(data.userList)) {
        appendRefs(data.userList);
      }
    });

    professorSnapshot.forEach((docItem) => {
      const data = docItem.data();
      if (Array.isArray(data.userList)) {
        appendRefs(data.userList);
      }
    });

    if (refIds.length > 0) {
      const uniqueRefs = Array.from(new Set(refIds));
      const refDocs = await Promise.allSettled(
        uniqueRefs.map((refId) => getDoc(doc(db, 'users', refId)))
      );
      refDocs.forEach((result) => {
        if (result.status === 'fulfilled' && result.value.exists()) {
          addAluno(result.value);
        }
      });
    }

    const alunos = Array.from(alunosMap.values());
    const usingFirestoreCache = [userDoc, personalSnapshot, professorSnapshot]
      .some((snapshot) => snapshot.metadata.fromCache);
    if (usingFirestoreCache) {
      if (options?.linkedStudents) {
        throw Object.assign(new Error('Lista de alunos ainda não sincronizada.'), { code: 'unavailable' });
      }
      const cached = getCachedPersonalStudents(uid);
      if (cached) return cached;
      if (!alunos.length && options?.throwOnError) {
        throw Object.assign(new Error('Lista de alunos ainda não sincronizada.'), { code: 'unavailable' });
      }
    }
    return alunos;
  } catch (error: any) {
    console.error('Error fetching alunos:', error);
    if (error?.code === 'permission-denied') {
      clearPersonalStudentsCache();
      clearDashboardCache();
    }
    if (options?.throwOnError) throw error;
    if (error?.code === 'permission-denied') return [];
    return getCachedPersonalStudents(uid) || [];
  }
}

async function listenToAlunosDoPersonal(
  uid: string,
  callback: (alunos: Aluno[]) => void,
  onError?: (error: unknown) => void,
  onLinkedStudents?: (students: Aluno[]) => void,
): Promise<() => void> {
  const db = getFirebaseDb();

  let active = true;
  let isReloading = false;
  let needsReload = false;
  let linkedStudents: Aluno[] | undefined;

  const handleError = (error: unknown) => {
    if (!active) return;
    console.warn('Aviso ao escutar alunos:', error);
    if ((error as { code?: string })?.code === 'permission-denied') {
      clearPersonalStudentsCache();
      clearDashboardCache();
    }
    onError?.(error);
  };

  const reload = async () => {
    if (!active || !linkedStudents) return;
    if (isReloading) {
      needsReload = true;
      return;
    }
    isReloading = true;
    try {
      const alunos = await getAlunosDoPersonal(uid, {
        throwOnError: true,
        linkedStudents,
      });
      if (active && !needsReload) callback(alunos);
    } catch (error) {
      handleError(error);
    } finally {
      isReloading = false;
      if (needsReload) {
        needsReload = false;
        void reload();
      }
    }
  };

  const triggerReload = () => {
    void reload();
  };

  const unsubscribers: Array<() => void> = [];
  const usersRef = collection(db, 'users');

  unsubscribers.push(
    onSnapshot(
      query(usersRef, where('personalAccountId', '==', uid)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!active || getFirebaseAuth().currentUser?.uid !== uid || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const linkedIds = new Set(snapshot.docs.map((entry) => entry.id));
        linkedStudents?.forEach((student) => {
          if (!linkedIds.has(student.id)) forgetDocument(uid, `users/${student.id}`);
        });
        linkedStudents = snapshot.docs.filter((entry) => entry.id !== uid).map((entry) => {
          rememberDocument(uid, `users/${entry.id}`, { ...entry.data(), id: entry.id });
          return mapRosterStudent(entry, uid);
        });
        onLinkedStudents?.(linkedStudents);
        triggerReload();
      },
      handleError
    )
  );

  try {
    unsubscribers.push(
      onSnapshot(doc(db, 'users', uid), triggerReload, (err) => {
        console.warn('Aviso: listener de doc user:', err);
      })
    );
  } catch (e) {
    console.warn('Falha ao registrar listener do user:', e);
  }

  try {
    unsubscribers.push(
      onSnapshot(collection(db, 'users', uid, 'personalAccount'), triggerReload, (err) => {
        console.warn('Aviso: listener de personalAccount:', err);
      })
    );
  } catch (e) {
    console.warn('Falha ao registrar listener personalAccount:', e);
  }

  try {
    unsubscribers.push(
      onSnapshot(
        query(collection(db, 'professorAccount'), where('uid', '==', uid), limit(1)),
        triggerReload,
        (err) => {
          console.warn('Aviso: listener de professorAccount:', err);
        }
      )
    );
  } catch (e) {
    console.warn('Falha ao registrar listener professorAccount:', e);
  }

  return () => {
    active = false;
    unsubscribers.forEach((unsubscribe) => unsubscribe());
  };
}

export function mapEvaluationToAvaliacao(evaluation: PhysicalEvaluation): Avaliacao {
  const online = evaluation.type === 'online' ? evaluation as OnlineEvaluation : undefined;
  const composition = evaluation.type === 'fisica' ? (evaluation as PhysicalTestEvaluation).composicaoCorporal : undefined;
  const numeric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  return {
    id: evaluation.id,
    tipo: evaluation.type,
    data: evaluation.date,
    status: evaluation.status,
    peso: numeric(online?.peso ?? composition?.peso),
    altura: numeric(online?.altura ?? composition?.altura),
    gorduraCorporal: numeric(composition?.percentualGordura),
    imc: numeric(online?.imc ?? composition?.imc),
    observacoes: typeof online?.observacoes === 'string' ? online.observacoes : undefined,
  };
}

async function getAvaliacoesDoAluno(uid: string): Promise<Avaliacao[]> {
  try {
    const result = await fetchEvaluations(uid, undefined, { fromServer: true });
    if (result.error || !result.data) {
      throw new Error(result.error || 'Avaliações indisponíveis.');
    }
    return result.data.slice(0, 5).map(mapEvaluationToAvaliacao);
  } catch (error) {
    console.error('Error fetching avaliacoes:', error);
    throw error;
  }
}
async function getPersonalAccount(uid: string): Promise<PersonalAccount | null> {
  try {
    const db = getFirebaseDb();
    
    const personalAccountRef = collection(db, 'users', uid, 'personalAccount');
    const personalSnapshot = await getDocs(personalAccountRef);
    if (!personalSnapshot.empty) {
      const doc = personalSnapshot.docs[0];
      const data = doc.data();
      return {
        id: doc.id,
        codigoPersonal: data.codigoPersonal || '',
        especialidade: data.especialidade,
        biografia: data.biografia,
        totalAlunos: data.totalAlunos || 0,
        alunosAtivos: data.alunosAtivos || 0,
      };
    }

    const professorAccountRef = collection(db, 'professorAccount');
    const professorSnapshot = await getDocs(
      query(professorAccountRef, where('uid', '==', uid), limit(1))
    );
    if (!professorSnapshot.empty) {
      const doc = professorSnapshot.docs[0];
      const data = doc.data();
      return {
        id: doc.id,
        codigoPersonal: data.codigoPersonal || '',
        especialidade: data.especialidade,
        biografia: data.bio || data.biografia,
        totalAlunos: data.totalAlunos || 0,
        alunosAtivos: data.alunosAtivos || 0,
      };
    }

    return null;
  } catch (error) {
    console.error('Error fetching personal account:', error);
    return null;
  }
}

function mapPersonalProfile(uid: string, data: Record<string, any>): PersonalProfile {
  return {
    id: uid,
    uid,
    displayName: data.display_name || data.displayName || 'Personal',
    photoUrl: data.photo_url || data.photoUrl,
    bio: data.bio || data.biografia,
    especializacao: data.especializacao,
    codigoPersonal: data.codigoPersonal,
    phoneNumber: data.phone_number,
    cref: data.cref,
    instagram: data.instagram,
    linkedin: data.linkedin,
    cidade: data.cidade || data.city || data.cidadeAtual,
    estado: data.estado || data.uf || data.state,
    location: data.location || (data.latitude && data.longitude ? { latitude: data.latitude, longitude: data.longitude } : undefined),
    servicos: normalizeServicos(data.servicos),
    horarioAtendimento: normalizeHorario(data.horarioAtendimento),
  };
}

async function getPersonalProfileById(uid: string): Promise<PersonalProfile | null> {
  const snapshot = await getDoc(doc(getFirebaseDb(), 'users', uid));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  if (
    (!toBool(data.professorAccount) && data.accountType !== 'personal') ||
    data.accountType === 'aluno' || data.personalAccountId || data.personalAccount || data.nameDoSeuPersonal
  ) return null;
  return mapPersonalProfile(snapshot.id, data);
}

async function getPersonalProfileByCode(code: number | string): Promise<PersonalProfile | null> {
  try {
    const db = getFirebaseDb();
    const { numeric, string } = normalizePersonalCode(code);
    if ((numeric === null || numeric <= 0) && (!string || string === '0')) return null;
    const codeVariants = new Set<number | string>();
    if (numeric !== null) codeVariants.add(numeric);
    if (string) codeVariants.add(string);

    const usersRef = collection(db, 'users');
    for (const value of codeVariants) {
      const usersSnapshot = await getDocs(
        query(usersRef, where('codigoPersonal', '==', value), limit(10))
      );

      for (const docSnap of usersSnapshot.docs) {
        const data = docSnap.data();
        if (!toBool(data.professorAccount)) continue;
        return mapPersonalProfile(docSnap.id, data);
      }
    }

    const professorRef = collection(db, 'professorAccount');
    for (const value of codeVariants) {
      const professorSnapshot = await getDocs(
        query(professorRef, where('codigoPersonal', '==', value), limit(1))
      );
      if (!professorSnapshot.empty) {
        const profDoc = professorSnapshot.docs[0];
        const profData = profDoc.data();
        const uid = profData.uid || profDoc.id;
        const userDoc = uid ? await getDoc(doc(db, 'users', uid)) : null;
        if (userDoc?.exists()) {
          const data = userDoc.data();
            return {
              id: userDoc.id,
              uid: userDoc.id,
              displayName: data.display_name || 'Personal',
              photoUrl: data.photo_url,
              bio: data.bio || profData.bio,
              especializacao: data.especializacao || profData.especializacao,
              codigoPersonal: profData.codigoPersonal || data.codigoPersonal,
            phoneNumber: data.phone_number || profData.phone_number,
            cref: data.cref || profData.cref,
            instagram: data.instagram || profData.instagram,
            linkedin: data.linkedin || profData.linkedin,
            cidade: data.cidade || data.city || data.cidadeAtual || profData.cidade || profData.city,
            estado: data.estado || data.uf || data.state || profData.estado || profData.uf,
            location: data.location || (data.latitude && data.longitude ? { latitude: data.latitude, longitude: data.longitude } : undefined),
            servicos: normalizeServicos(data.servicos || profData.servicos),
            horarioAtendimento: normalizeHorario(data.horarioAtendimento || profData.horarioAtendimento),
          };
          }
          return {
            id: uid,
            uid,
            displayName: profData.display_name || 'Personal',
            photoUrl: profData.photo_url,
            bio: profData.bio,
            especializacao: profData.especializacao,
            codigoPersonal: profData.codigoPersonal,
          phoneNumber: profData.phone_number,
          cref: profData.cref,
          instagram: profData.instagram,
          linkedin: profData.linkedin,
          cidade: profData.cidade || profData.city,
          estado: profData.estado || profData.uf,
          location: profData.location || (profData.latitude && profData.longitude ? { latitude: profData.latitude, longitude: profData.longitude } : undefined),
          servicos: normalizeServicos(profData.servicos),
          horarioAtendimento: normalizeHorario(profData.horarioAtendimento),
        };
      }
      }

    const personalGroup = collectionGroup(db, 'personalAccount');
    for (const value of codeVariants) {
      const personalSnapshot = await getDocs(
        query(personalGroup, where('codigoPersonal', '==', value), limit(1))
      );
      if (!personalSnapshot.empty) {
        const accountDoc = personalSnapshot.docs[0];
        const data = accountDoc.data();
        const parent = accountDoc.ref.parent.parent;
        const uid = parent?.id || data.uid || accountDoc.id;
        return {
          id: uid,
          uid,
          displayName: data.display_name || 'Personal',
          photoUrl: data.photo_url,
          bio: data.bio || data.biografia,
          especializacao: data.especializacao,
          codigoPersonal: data.codigoPersonal,
          phoneNumber: data.phone_number,
          cref: data.cref,
          instagram: data.instagram,
          linkedin: data.linkedin,
          cidade: data.cidade || data.city,
          estado: data.estado || data.uf,
          location: data.location || (data.latitude && data.longitude ? { latitude: data.latitude, longitude: data.longitude } : undefined),
          horarioAtendimento: normalizeHorario(data.horarioAtendimento),
        };
      }
    }

    return null;
  } catch (error) {
    console.error('Error fetching personal profile:', error);
    return null;
  }
}

async function getPersonalStudentCapacityByCode(
  code: number | string,
  options?: { excludeUserId?: string }
): Promise<PersonalStudentCapacity> {
  try {
    const db = getFirebaseDb();
    const profile = await getPersonalProfileByCode(code);
    if (!profile?.uid) {
      return {
        allowed: false,
        premium: false,
        limit: FREE_PERSONAL_STUDENTS_LIMIT,
        currentStudents: 0,
        remainingSlots: 0,
        personalId: null,
        personalName: 'Personal',
        reason: 'personal_not_found',
      };
    }

    const personalDoc = await getDoc(doc(db, 'users', profile.uid));
    const personalData = personalDoc.exists() ? personalDoc.data() : {};
    const premium = isPremiumUserRecord((personalData || {}) as Record<string, any>);

    const { numeric, string } = normalizePersonalCode(code);
    const codeVariants = new Set<number | string>();
    if (numeric !== null) codeVariants.add(numeric);
    if (string) codeVariants.add(string);

    const usersRef = collection(db, 'users');
    const students = new Set<string>();
    const queries = Array.from(codeVariants).map((value) =>
      getDocs(query(usersRef, where('codigoPersonal', '==', value), limit(200)))
    );
    const snapshots = await Promise.all(queries);
    snapshots.forEach((snapshot) => {
      snapshot.forEach((docSnap) => {
        const id = docSnap.id;
        if (id === profile.uid) return;
        if (options?.excludeUserId && id === options.excludeUserId) return;
        students.add(id);
      });
    });

    const currentStudents = students.size;
    if (premium) {
      return {
        allowed: true,
        premium: true,
        limit: null,
        currentStudents,
        remainingSlots: null,
        personalId: profile.uid,
        personalName: profile.displayName || 'Personal',
      };
    }

    const remainingSlots = Math.max(0, FREE_PERSONAL_STUDENTS_LIMIT - currentStudents);
    const allowed = currentStudents < FREE_PERSONAL_STUDENTS_LIMIT;
    return {
      allowed,
      premium: false,
      limit: FREE_PERSONAL_STUDENTS_LIMIT,
      currentStudents,
      remainingSlots,
      personalId: profile.uid,
      personalName: profile.displayName || 'Personal',
      reason: allowed ? undefined : 'free_plan_limit_reached',
    };
  } catch (error) {
    console.error('Error checking personal student capacity:', error);
    return {
      allowed: false,
      premium: false,
      limit: FREE_PERSONAL_STUDENTS_LIMIT,
      currentStudents: 0,
      remainingSlots: 0,
      personalId: null,
      personalName: 'Personal',
      reason: 'personal_not_found',
    };
  }
}

async function fetchPersonals(
  limitCount = 50,
  options?: { throwOnError?: boolean }
): Promise<PersonalProfile[]> {
  try {
    const db = getFirebaseDb();
    const usersRef = collection(db, 'users');
    const snapshots = await Promise.all([
      (options?.throwOnError ? getDocsFromServer : getDocs)(query(usersRef, where('professorAccount', '==', true), limit(limitCount))),
      (options?.throwOnError ? getDocsFromServer : getDocs)(query(usersRef, where('professorAccount', '==', 'true'), limit(limitCount))),
    ]);

    const merged = new Map<string, PersonalProfile>();
    snapshots.forEach((snap) => {
      snap.docs.forEach((docItem) => {
        const data = docItem.data();
        merged.set(docItem.id, {
          id: docItem.id,
          uid: docItem.id,
          displayName: data.display_name || 'Personal',
          photoUrl: data.photo_url,
          bio: data.bio,
          especializacao: data.especializacao,
          codigoPersonal: data.codigoPersonal,
          codigoAcademia: data.codigoAcademia,
          phoneNumber: data.phone_number,
          cref: data.cref,
          instagram: data.instagram,
          linkedin: data.linkedin,
          cidade: data.cidade || data.city || data.cidadeAtual,
          estado: data.estado || data.uf || data.state,
          location: data.location || (data.latitude && data.longitude ? { latitude: data.latitude, longitude: data.longitude } : undefined),
          servicos: normalizeServicos(data.servicos),
          horarioAtendimento: normalizeHorario(data.horarioAtendimento),
        });
      });
    });

    return Array.from(merged.values());
  } catch (error) {
    console.error('Error fetching personals:', error);
    if (options?.throwOnError) throw error;
    return [];
  }
}

async function getDashboardStatsForAluno(uid: string, treinos: Treino[]): Promise<DashboardStats> {
  const concluidos = treinos.filter(t => t.concluido).length;
  const taxa = treinos.length > 0 ? Math.round((concluidos / treinos.length) * 100) : 0;
  
  let sequenciaAtual = 0;
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  
  const treinosOrdenados = [...treinos].sort((a, b) => {
    const dateA = a.dataCriacao?.getTime() || 0;
    const dateB = b.dataCriacao?.getTime() || 0;
    return dateB - dateA;
  });
  
  for (const treino of treinosOrdenados) {
    if (treino.concluido) {
      sequenciaAtual++;
    } else {
      break;
    }
  }
  
  return {
    totalTreinos: treinos.length,
    treinosConcluidos: concluidos,
    sequenciaAtual,
    taxaConclusao: taxa,
  };
}

function getDashboardStatsForPersonal(alunos: Aluno[]): DashboardStats {
  const alunosAtivos = alunos.filter(a => a.status === 'ativo').length;

  return {
    totalTreinos: 0,
    treinosConcluidos: 0,
    sequenciaAtual: 0,
    taxaConclusao: 0,
    totalAlunos: alunos.length,
    alunosAtivos,
  };
}

async function updateLastActiveTime(uid: string): Promise<void> {
  try {
    const db = getFirebaseDb();
    await updateDoc(doc(db, 'users', uid), {
      last_active_time: serverTimestamp(),
    });
  } catch (error) {
    console.error('Error updating last active time:', error);
  }
}

async function notifyStudentUnlinkedFromPersonal(uid: string, personalName?: string): Promise<void> {
  const db = getFirebaseDb();
  const cleanPersonalName = personalName?.trim();
  await addDoc(collection(db, 'notificacao'), {
    titulo: 'Vinculo com personal removido',
    descricao: cleanPersonalName
      ? `${cleanPersonalName} desativou sua vinculacao. Seu perfil agora esta sem personal.`
      : 'Seu personal desativou sua vinculacao. Seu perfil agora esta sem personal.',
    tipo: 'Sistema',
    para: uid,
    paraTodos: false,
    data: serverTimestamp(),
  });
}

async function updateStudentStatus(
  uid: string,
  active: boolean,
  options?: UpdateStudentStatusOptions
): Promise<void> {
  try {
    if (options?.actorRole === 'personal') {
      await setPersonalStudentStatus(uid, active);
      return;
    }
    const db = getFirebaseDb();
    await updateDoc(doc(db, 'users', uid), {
      acessoSuspenso: !active,
    });
  } catch (error) {
    console.error('Error updating student status:', error);
    throw error;
  }
}

async function removeStudentFromPersonal(personalId: string, studentId: string): Promise<void> {
  if (!personalId || !studentId || studentId.includes('/') || personalId === studentId ||
      getFirebaseAuth().currentUser?.uid !== personalId) {
    throw new Error('Não foi possível identificar este vínculo.');
  }

  const db = getFirebaseDb();
  const personalRef = doc(db, 'users', personalId);
  const studentRef = doc(db, 'users', studentId);
  const [nested, legacy] = await Promise.all([
    getDocsFromServer(collection(personalRef, 'personalAccount')),
    getDocsFromServer(query(collection(db, 'professorAccount'), where('uid', '==', personalId))),
  ]);
  const rosterRefs = [...nested.docs, ...legacy.docs].map((snapshot) => snapshot.ref);
  const rosterEntries = (list: unknown) => Array.isArray(list) ? list.filter((entry) =>
    entry === studentId ||
    (typeof entry?.path === 'string' ? entry.path === studentRef.path : entry?.id === studentId),
  ) : [];

  await runTransaction(db, async (transaction) => {
    const [personal, student, ...rosters] = await Promise.all([
      transaction.get(personalRef),
      transaction.get(studentRef),
      ...rosterRefs.map((reference) => transaction.get(reference)),
    ]);
    const data = student.data();
    const linkedId = data?.personalAccountId;
    const reference = data?.personalAccount;
    const matchesReference = reference?.path ? reference.path === personalRef.path
      : !reference?.id || reference.id === personalId;
    if (!personal.exists() || !data || !hasDirectPersonalLink(data, personalId) ||
        (linkedId && linkedId !== personalId) || !matchesReference) {
      throw new Error('O vínculo deste aluno mudou. Atualize a ficha antes de tentar novamente.');
    }

    transaction.update(studentRef, {
      personalAccountId: deleteField(),
      personalAccount: deleteField(),
      codigoPersonal: deleteField(),
      personalVinculadoEm: deleteField(),
      nameDoSeuPersonal: deleteField(),
      vinculadoPorAcademia: deleteField(),
    });
    const personalEntries = rosterEntries(personal.data()?.alunos);
    if (personalEntries.length) {
      transaction.update(personalRef, { alunos: arrayRemove(...personalEntries) });
    }
    for (const roster of rosters) {
      const entries = rosterEntries(roster.data()?.userList);
      if (entries.length) transaction.update(roster.ref, { userList: arrayRemove(...entries) });
    }
  });
  clearPersonalStudentsCache();
  clearDashboardCache();
}

export const firestoreService = {
  getUserDocument,
  getTreinosDoAluno,
  getAlunosDoPersonal,
  listenToAlunosDoPersonal,
  getAvaliacoesDoAluno,
  getPersonalAccount,
  getPersonalProfileByCode,
  getPersonalProfileById,
  fetchPersonals,
  getDashboardStatsForAluno,
  getDashboardStatsForPersonal,
  getCodigoPersonal,
  getPersonalStudentCapacityByCode,
  updateLastActiveTime,
  updateStudentStatus,
  removeStudentFromPersonal,
};
