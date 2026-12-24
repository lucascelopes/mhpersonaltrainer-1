import { getEvaluationDate, hasEvaluationAnswer, resolveEvaluationStatus } from '@/lib/evaluationStatus';
import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDocFromServer,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  Timestamp,
  runTransaction,
  serverTimestamp,
  writeBatch,
  DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db, getFirebaseAuth } from './firebase';
import { forgetCollection, forgetPersistedCollection, getCachedCollection, getPersistedCollection } from '../firestoreSnapshotCache';
import {
  PhysicalEvaluation,
  OnlineEvaluation,
  PersonalizedEvaluation,
  PosturalEvaluation,
  PhysicalTestEvaluation,
  EvaluationType,
  EvaluationStatus,
  Circumferences,
  BodyComposition,
  SkinFolds,
  SkinfoldProtocolId,
  SkinfoldMaturacao,
  SkinfoldEtnia,
  EvaluationAnswer,
  EvaluationQuestion,
  PosturePhotos,
  PostureAnalysis,
  PhysicalTest,
  TestResult,
} from '../types/evaluation';

interface QueryResult<T> {
  data: T | null;
  error: string | null;
  code?: string;
}

const COLLECTION_MAP: Record<EvaluationType, string> = {
  online: 'avaliacaoOnline',
  personalizada: 'avaliacaoPersonalizada',
  postural: 'avaliacaoPostural',
  fisica: 'avaliacoesFisicas',
};

const LEGACY_COLLECTION_MAP: Record<EvaluationType, string> = {
  online: 'avaliacao_online',
  personalizada: 'avaliacao_personalizada',
  postural: 'avaliacao_postural',
  fisica: 'avaliacoes_fisicas',
};

const PERSONALIZED_QUESTIONS = 'perguntasDasAvaliacoesPersonalizadas';
const EVALUATION_TYPES: EvaluationType[] = ['online', 'personalizada', 'postural', 'fisica'];

export function getCachedEvaluationFromHistory(
  ownerUid: string, userId: string, evaluationId: string, type: EvaluationType
): PhysicalEvaluation | null {
  // The history snapshot does not contain the personalized question subcollection.
  if (type === 'personalizada') return null;
  const path = `users/${userId}/${COLLECTION_MAP[type]}`;
  const entries = getCachedCollection(ownerUid, collection(db, 'users', userId, COLLECTION_MAP[type])) ??
    getPersistedCollection(ownerUid, path);
  const match = entries?.find((item) => item.id === evaluationId);
  return match ? mapEvaluationDoc(type, evaluationId, match, userId) : null;
}

export function forgetEvaluationHistorySnapshot(ownerUid: string, userId: string, type: EvaluationType) {
  forgetCollection(ownerUid, collection(db, 'users', userId, COLLECTION_MAP[type]));
  forgetPersistedCollection(ownerUid, `users/${userId}/${COLLECTION_MAP[type]}`);
}

type SkinfoldKey = keyof SkinFolds;

export const SKINFOLD_PROTOCOL_OPTIONS: { id: SkinfoldProtocolId; label: string }[] = [
  { id: 'faulkner_1968_4', label: 'Faulkner 1968 - 4 dobras' },
  { id: 'pollock_1984_7', label: 'Pollock 1984 - 7 dobras' },
  { id: 'pollock_1984_3', label: 'Pollock 1984 - 3 dobras' },
  { id: 'siri_brozek_4', label: 'Siri e Brozek - 4 dobras' },
  { id: 'yuhasz_6', label: 'Yuhasz - 6 dobras' },
  { id: 'petroski_1995_4', label: 'Petroski 1995 - 4 dobras' },
  { id: 'guedes_1994_3', label: 'Guedes 1994 - 3 dobras' },
  { id: 'guedes_2_criancas', label: 'Guedes - 2 dobras (criancas/adolescentes)' },
  { id: 'penrose_cote_2', label: 'Penrose/Nelson/Fisher 1985 + Cote/Wilmore - 2 medidas' },
  { id: 'weltman_obesos_2', label: 'Weltman et al. - obesos - 2 medidas' },
];

const SKINFOLD_PROTOCOL_CONFIG: Record<
  SkinfoldProtocolId,
  {
    label: string;
    requiresAge?: boolean;
    requiresSex?: boolean;
    getDobras: (sexo?: 'masculino' | 'feminino') => SkinfoldKey[];
  }
> = {
  faulkner_1968_4: {
    label: 'Faulkner 1968 - 4 dobras',
    getDobras: () => ['triceps', 'subescapular', 'suprailiacas', 'abdominal'],
  },
  pollock_1984_7: {
    label: 'Pollock 1984 - 7 dobras',
    requiresAge: true,
    requiresSex: true,
    getDobras: () => [
      'triceps',
      'subescapular',
      'suprailiacas',
      'abdominal',
      'peitoral',
      'coxaMedial',
      'axilarMedia',
    ],
  },
  pollock_1984_3: {
    label: 'Pollock 1984 - 3 dobras',
    requiresAge: true,
    requiresSex: true,
    getDobras: (sexo) =>
      sexo === 'feminino'
        ? ['triceps', 'suprailiacas', 'coxaMedial']
        : ['peitoral', 'abdominal', 'coxaMedial'],
  },
  siri_brozek_4: {
    label: 'Siri e Brozek - 4 dobras',
    requiresAge: true,
    requiresSex: true,
    getDobras: () => ['triceps', 'biceps', 'subescapular', 'suprailiacas'],
  },
  yuhasz_6: {
    label: 'Yuhasz - 6 dobras',
    requiresSex: true,
    getDobras: () => ['triceps', 'peitoral', 'subescapular', 'suprailiacas', 'abdominal', 'coxaMedial'],
  },
  petroski_1995_4: {
    label: 'Petroski 1995 - 4 dobras',
    requiresAge: true,
    requiresSex: true,
    getDobras: (sexo) =>
      sexo === 'feminino'
        ? ['axilarMedia', 'suprailiacas', 'coxaMedial', 'panturrilhaMedial']
        : ['subescapular', 'triceps', 'suprailiacas', 'panturrilhaMedial'],
  },
  guedes_1994_3: {
    label: 'Guedes 1994 - 3 dobras',
    requiresSex: true,
    getDobras: (sexo) =>
      sexo === 'feminino'
        ? ['subescapular', 'suprailiacas', 'coxaMedial']
        : ['triceps', 'suprailiacas', 'abdominal'],
  },
  guedes_2_criancas: {
    label: 'Guedes - 2 dobras (criancas/adolescentes)',
    requiresSex: true,
    getDobras: () => ['triceps', 'subescapular'],
  },
  penrose_cote_2: {
    label: 'Penrose/Nelson/Fisher 1985 + Cote/Wilmore - 2 medidas',
    requiresSex: true,
    getDobras: () => [],
  },
  weltman_obesos_2: {
    label: 'Weltman et al. - obesos - 2 medidas',
    requiresSex: true,
    getDobras: () => [],
  },
};

export const getSkinfoldProtocolLabel = (id?: SkinfoldProtocolId | null): string => {
  if (!id) return 'Dobras cutaneas';
  return SKINFOLD_PROTOCOL_CONFIG[id]?.label || id;
};

export const getSkinfoldProtocolDobras = (
  id: SkinfoldProtocolId,
  sexo?: 'masculino' | 'feminino'
): SkinfoldKey[] => {
  return SKINFOLD_PROTOCOL_CONFIG[id]?.getDobras(sexo) || [];
};

const SKINFOLD_MATURACAO_VALUES = new Set(['prepuber', 'puber', 'pospuber']);
const SKINFOLD_ETNIA_VALUES = new Set(['branco', 'negro', 'outro']);

const isSkinfoldProtocolId = (value: unknown): value is SkinfoldProtocolId =>
  typeof value === 'string' && value in SKINFOLD_PROTOCOL_CONFIG;

const isSkinfoldMaturacao = (value: unknown): value is SkinfoldMaturacao =>
  typeof value === 'string' && SKINFOLD_MATURACAO_VALUES.has(value);

const isSkinfoldEtnia = (value: unknown): value is SkinfoldEtnia =>
  typeof value === 'string' && SKINFOLD_ETNIA_VALUES.has(value);

const toNumber = (value: any): number | undefined => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const normalized = value.replace(',', '.');
    const parsed = Number(normalized);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
};

const coerceDate = (value: any): Date | null => {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const resolveStoredDate = (data: DocumentData): Date | null =>
  coerceDate(data.data) ||
  coerceDate(data.dataDaAvaliacao) ||
  coerceDate(data.date) ||
  coerceDate(data.createdAt) ||
  coerceDate(data.dateForAvaliacaoPostural) ||
  coerceDate(data.dataAvaliacao);

const resolveDate = (data: DocumentData) => resolveStoredDate(data) || new Date();

const resolveUserId = (data: DocumentData, fallback?: string): string =>
  String(data.uid || data.userId || fallback || '');

const resolvePersonalId = (data: DocumentData): string | undefined => {
  const candidate = data.personalId || data.professorId || data.personal || data.uidPersonal;
  return candidate ? String(candidate) : undefined;
};

const mapOnlineData = (
  base: PhysicalEvaluation,
  data: DocumentData
): OnlineEvaluation => {
  const peso = toNumber(data.peso);
  const altura = toNumber(data.estatura) ?? toNumber(data.altura);
  const alturaCm = altura !== undefined && altura < 3 ? altura * 100 : altura;
  const imc = toNumber(data.imc) ?? (peso && alturaCm ? calculateIMC(peso, alturaCm) : undefined);

  const circunferencias: Circumferences = {
    pescoco: toNumber(data.pescoco),
    ombro: toNumber(data.ombro),
    torax: toNumber(data.torax) ?? toNumber(data.peitoral),
    cintura: toNumber(data.cintura),
    quadril: toNumber(data.quadril),
    bracoDireito: toNumber(data.bracoDireito),
    bracoEsquerdo: toNumber(data.bracoEsquerdo),
    antebracoDireito: toNumber(data.antebracoDireito),
    antebracoEsquerdo: toNumber(data.antebracoEsquerdo),
    punhoDireito: toNumber(data.punhoDireito),
    punhoEsquerdo: toNumber(data.punhoEsquerdo),
    coxaDireita: toNumber(data.coxaDireita ?? data.coxaMedial),
    coxaEsquerda: toNumber(data.coxaEsquerda),
    panturrilhaDireita: toNumber(data.panturrilhaDireita),
    panturrilhaEsquerda: toNumber(data.panturrilhaEsquerda),
  };

  const fotos = {
    frente: data.fotoDeFrente || data.fotoFrente,
    costas: data.fotoDeCostas,
    ladoDireito: data.fotoDeLado || data.fotoLateral,
    ladoEsquerdo: data.fotoDeLadoEsquerdo,
  };

  return {
    ...(base as OnlineEvaluation),
    peso,
    altura: alturaCm,
    imc,
    circunferencias,
    fotos,
    observacoes: data.observacoes || data.obsInstrucao || data.obs || undefined,
    resultado: data.resultado || undefined,
  };
};

const mapPosturalData = (
  base: PhysicalEvaluation,
  data: DocumentData
): PosturalEvaluation => {
  const fotosPostura: PosturePhotos = {
    anterior: data.fotoFrontal,
    posterior: data.fotoPosterior,
    lateralDireita: data.fotoLateral,
    lateralEsquerda: data.fotoLateralEsquerda,
  };

  const observacoes = [
    data.observacoes,
    data.obsFotoFrontal,
    data.obsFotoPosterior,
    data.obsFotoLateral,
  ]
    .filter(Boolean)
    .join('\n');

  const analise: PostureAnalysis | undefined = observacoes
    ? { observacoes }
    : undefined;

  return {
    ...(base as PosturalEvaluation),
    fotosPostura,
    analise,
    recomendacoes: Array.isArray(data.recomendacoes) ? data.recomendacoes : [],
  };
};

const mapPersonalizedData = (
  base: PhysicalEvaluation,
  data: DocumentData,
  perguntas: EvaluationQuestion[] = [],
  respostas: EvaluationAnswer[] = []
): PersonalizedEvaluation => {
  return {
    ...(base as PersonalizedEvaluation),
    perguntas,
    respostas,
    prazoResposta: coerceDate(data.prazoResposta) || coerceDate(data.dataLimite) || null,
    respondidoEm: coerceDate(data.respondidoEm) || undefined,
    respondeu: Boolean(data.respondidoEm) || data.terminou === true,
    confirmadoEm: coerceDate(data.confirmadoEm) || undefined,
    devolutivaPersonal: typeof data.devolutivaPersonal === 'string' ? data.devolutivaPersonal : undefined,
    feedbackEnviado: data.feedbackEnviado === true,
    resultado: data.resultado || data.observacao || data.observacoes || '',
    recomendacoes: Array.isArray(data.recomendacoes) ? data.recomendacoes : [],
  };
};

const mapPhysicalData = (
  base: PhysicalEvaluation,
  data: DocumentData
): PhysicalTestEvaluation => {
  const composition = data.composicaoCorporal && typeof data.composicaoCorporal === 'object'
    ? data.composicaoCorporal
    : {};
  const peso = toNumber(data.peso) ?? toNumber(composition.peso) ?? 0;
  const altura = toNumber(data.estatura) ?? toNumber(data.altura) ?? toNumber(composition.altura) ?? 0;
  const imc = toNumber(data.imc) ?? toNumber(composition.imc) ?? (peso && altura ? calculateIMC(peso, altura) : 0);
  const percentualGordura =
    toNumber(data.porcentualDeGordura) ??
    toNumber(data.percentualDeGordura) ??
    toNumber(data.percentualGordura) ??
    toNumber(composition.percentualGordura) ??
    toNumber(data.percentualGorduraSiri ?? composition.percentualGorduraSiri) ??
    toNumber(data.percentualGorduraBrozek ?? composition.percentualGorduraBrozek);
  const storedFolds = composition.dobrasCutaneas || {};
  const dobrasCutaneas: SkinFolds = {
    triceps: toNumber(data.tricipital ?? storedFolds.triceps),
    biceps: toNumber(data.bicipital ?? data.biceps ?? storedFolds.biceps),
    subescapular: toNumber(data.subescapular ?? storedFolds.subescapular),
    suprailiacas: toNumber(data.supraIlaca ?? storedFolds.suprailiacas),
    abdominal: toNumber(data.abdominalAntropometria ?? storedFolds.abdominal),
    peitoral: toNumber(data.peitoralAntropometria ?? storedFolds.peitoral),
    coxaMedial: toNumber(data.coxaAntropometria ?? storedFolds.coxaMedial),
    axilarMedia: toNumber(data.axilarMdia ?? storedFolds.axilarMedia),
    panturrilhaMedial: toNumber(
      data.panturrilhaMedial ?? data.panturrilhaMedialAntropometria ?? data.panturrilhaAntropometria ?? storedFolds.panturrilhaMedial
    ),
  };
  const hasDobras = Object.values(dobrasCutaneas).some((value) => typeof value === 'number' && value > 0);
  const circSource = data.circunferencias || composition.circunferencias || {};
  const circunferencias: Circumferences = {
    pescoco: toNumber(circSource.pescoco ?? data.pescoco),
    ombro: toNumber(circSource.ombro ?? data.ombro),
    torax: toNumber(circSource.torax ?? data.torax ?? data.peitoral),
    cintura: toNumber(circSource.cintura ?? data.cintura),
    quadril: toNumber(circSource.quadril ?? data.quadril),
    bracoDireito: toNumber(circSource.bracoDireito ?? data.bracoDireito),
    bracoEsquerdo: toNumber(circSource.bracoEsquerdo ?? data.bracoEsquerdo),
    antebracoDireito: toNumber(circSource.antebracoDireito ?? data.antebracoDireito),
    antebracoEsquerdo: toNumber(circSource.antebracoEsquerdo ?? data.antebracoEsquerdo),
    coxaDireita: toNumber(circSource.coxaDireita ?? data.coxaDireita ?? data.coxaMedial),
    coxaEsquerda: toNumber(circSource.coxaEsquerda ?? data.coxaEsquerda),
    panturrilhaDireita: toNumber(circSource.panturrilhaDireita ?? data.panturrilhaDireita),
    panturrilhaEsquerda: toNumber(circSource.panturrilhaEsquerda ?? data.panturrilhaEsquerda),
    punhoDireito: toNumber(circSource.punhoDireito ?? data.punhoDireito),
    punhoEsquerdo: toNumber(circSource.punhoEsquerdo ?? data.punhoEsquerdo),
  };
  const hasCircunferencias = Object.values(circunferencias).some(
    (value) => typeof value === 'number' && value > 0
  );
  const massaGorda = toNumber(data.massaGorda) ?? toNumber(composition.massaGorda) ??
    (typeof percentualGordura === 'number' && percentualGordura > 0 && peso > 0
      ? Number(((peso * percentualGordura) / 100).toFixed(2))
      : undefined);
  const massaMagra = toNumber(data.massaMagra) ?? toNumber(composition.massaMagra) ??
    (peso > 0 && typeof massaGorda === 'number'
      ? Number((peso - massaGorda).toFixed(2))
      : undefined);
  const taxaMetabolicaBasal = toNumber(data.taxaMetabolicaBasal ?? composition.taxaMetabolicaBasal);
  const densidadeCorporal = toNumber(data.densidadeCorporal ?? composition.densidadeCorporal);
  const percentualGorduraSiri = toNumber(data.percentualGorduraSiri ?? composition.percentualGorduraSiri);
  const percentualGorduraBrozek = toNumber(data.percentualGorduraBrozek ?? composition.percentualGorduraBrozek);
  const protocol = data.protocoloDobras ?? composition.protocoloDobras;
  const protocoloDobras = isSkinfoldProtocolId(protocol)
    ? protocol
    : undefined;
  const dobrasMaturacao = isSkinfoldMaturacao(data.dobrasMaturacao)
    ? data.dobrasMaturacao
    : undefined;
  const dobrasEtnia = isSkinfoldEtnia(data.dobrasEtnia) ? data.dobrasEtnia : undefined;
  const idade = toNumber(data.idade);
  const sexoRaw = typeof data.sexo === 'string' ? data.sexo.toLowerCase() : '';
  const sexo =
    sexoRaw.includes('fem')
      ? 'feminino'
      : sexoRaw.includes('masc') || sexoRaw.includes('homem')
      ? 'masculino'
      : undefined;

  const composicaoCorporal: BodyComposition | undefined = peso || altura || hasDobras || hasCircunferencias ||
    typeof percentualGordura === 'number' || typeof massaMagra === 'number'
    ? {
        peso,
        altura,
        imc,
        percentualGordura: typeof percentualGordura === 'number' ? percentualGordura : undefined,
        massaMagra: typeof massaMagra === 'number' && massaMagra > 0 ? massaMagra : undefined,
        massaGorda: typeof massaGorda === 'number' && massaGorda > 0 ? massaGorda : undefined,
        taxaMetabolicaBasal: typeof taxaMetabolicaBasal === 'number' && taxaMetabolicaBasal > 0 ? taxaMetabolicaBasal : undefined,
        dobrasCutaneas: hasDobras ? dobrasCutaneas : undefined,
        densidadeCorporal: typeof densidadeCorporal === 'number' && densidadeCorporal > 0 ? densidadeCorporal : undefined,
        percentualGorduraSiri:
          typeof percentualGorduraSiri === 'number' && percentualGorduraSiri > 0 ? percentualGorduraSiri : undefined,
        percentualGorduraBrozek:
          typeof percentualGorduraBrozek === 'number' && percentualGorduraBrozek > 0 ? percentualGorduraBrozek : undefined,
        protocoloDobras,
        dobrasMaturacao,
        dobrasEtnia,
        circunferencias: hasCircunferencias ? circunferencias : undefined,
      }
    : undefined;

  return {
    ...(base as PhysicalTestEvaluation),
    dataRegistrada: resolveStoredDate(data),
    composicaoCorporal,
    testes: Array.isArray(data.testes) ? data.testes : [],
    resultados: Array.isArray(data.resultados) ? data.resultados : [],
    resultado: typeof data.resultado === 'string' ? data.resultado.trim()
      : typeof data.observacoes === 'string' ? data.observacoes.trim() : undefined,
    recomendacoes: Array.isArray(data.recomendacoes)
      ? data.recomendacoes.filter((item: unknown): item is string => typeof item === 'string' && Boolean(item.trim()))
      : [],
    sexo,
    idade: typeof idade === 'number' && idade > 0 ? idade : undefined,
  };
};

export function readPhysicalEvaluation(id: string, data: DocumentData, owner: string) {
  return mapEvaluationDoc('fisica', id, data, owner) as PhysicalTestEvaluation;
}

const mapEvaluationDoc = (
  type: EvaluationType,
  id: string,
  data: DocumentData,
  fallbackUserId?: string,
  perguntas?: EvaluationQuestion[],
  respostas?: EvaluationAnswer[]
): PhysicalEvaluation => {
  const base: PhysicalEvaluation = {
    id,
    type,
    userId: resolveUserId(data, fallbackUserId),
    personalId: resolvePersonalId(data),
    date: resolveDate(data),
    status: resolveEvaluationStatus(type, { ...data, respostas: respostas ?? data.respostas }),
    createdAt: resolveDate(data),
    updatedAt: coerceDate(data.updatedAt) || undefined,
  };

  switch (type) {
    case 'online':
      return mapOnlineData(base, data);
    case 'postural':
      return mapPosturalData(base, data);
    case 'personalizada':
      return mapPersonalizedData(base, data, perguntas, respostas);
    case 'fisica':
      return mapPhysicalData(base, data);
    default:
      return base;
  }
};

const buildInlinePersonalizedQuestions = (
  evaluationId: string,
  data: DocumentData
): { perguntas: EvaluationQuestion[]; respostas: EvaluationAnswer[] } => {
  const rawQuestions = Array.isArray(data.perguntas)
    ? data.perguntas
    : Array.isArray(data.questions)
    ? data.questions
    : [];
  const perguntas: EvaluationQuestion[] = rawQuestions.map((item: any, index: number) => {
    const tipoValue = String(item?.tipo || item?.type || 'texto');
    const tipo =
      tipoValue === 'multipla_escolha' ||
      tipoValue === 'escala' ||
      tipoValue === 'sim_nao' ||
      tipoValue === 'texto'
        ? (tipoValue as EvaluationQuestion['tipo'])
        : 'texto';
    return {
      id: String(item?.id || item?.questionId || `${evaluationId}-${index}`),
      pergunta: String(item?.pergunta || item?.question || 'Pergunta'),
      tipo,
      opcoes: Array.isArray(item?.opcoes || item?.options) ? (item.opcoes || item.options) : [],
      obrigatoria: Boolean(item?.obrigatoria ?? item?.required),
    };
  });

  const rawAnswers = Array.isArray(data.respostas) ? data.respostas : [];
  const respostas: EvaluationAnswer[] = rawAnswers
    .map((item: any) => {
      if (!item) return null;
      const questionId = item.questionId || item.id;
      if (!questionId) return null;
      return {
        questionId: String(questionId),
        resposta: item.resposta,
      } as EvaluationAnswer;
    })
    .filter(Boolean) as EvaluationAnswer[];

  return { perguntas, respostas };
};

function mergePersonalizedQuestions(
  evaluationId: string,
  parent: DocumentData,
  nested: { id: string; data: DocumentData }[],
) {
  const inline = buildInlinePersonalizedQuestions(evaluationId, parent);
  const answers = new Map(inline.respostas.map((item) => [item.questionId, item]));
  if (!nested.length) return { perguntas: inline.perguntas, respostas: [...answers.values()] };
  const usedInline = new Set<string>();
  const perguntas: EvaluationQuestion[] = [...nested]
    .sort((a, b) => (a.data.ordem ?? Infinity) - (b.data.ordem ?? Infinity) || a.id.localeCompare(b.id))
    .map(({ id, data }) => {
      const tipo = data.multiplaEscolha
        ? 'multipla_escolha'
        : data.sim || data.nao
        ? 'sim_nao'
        : data.numero
        ? 'escala'
        : 'texto';

      const metadata = inline.perguntas.find((question) => question.id === id)
        || inline.perguntas.find((question) => !usedInline.has(question.id)
          && question.pergunta === data.pergunta && question.tipo === tipo);
      if (metadata) usedInline.add(metadata.id);
      const resposta = data.respostaAluno ?? answers.get(id)?.resposta ?? (metadata ? answers.get(metadata.id)?.resposta : undefined);
      if (metadata && metadata.id !== id) answers.delete(metadata.id);
      if (hasEvaluationAnswer(resposta)) answers.set(id, { questionId: id, resposta });
      return {
        id,
        pergunta: data.pergunta || 'Pergunta',
        tipo,
        opcoes: Array.isArray(data.respostasMultiplas) ? data.respostasMultiplas : metadata?.opcoes || [],
        obrigatoria: data.obrigatoria === true || metadata?.obrigatoria === true,
      } satisfies EvaluationQuestion;
    });
  perguntas.push(...inline.perguntas.filter((item) => !usedInline.has(item.id)));
  return { perguntas, respostas: [...answers.values()] };
}

async function fetchPersonalizedQuestions(userId: string, evaluationId: string, data: DocumentData, fromServer = false) {
  const ref = collection(db, 'users', userId, COLLECTION_MAP.personalizada, evaluationId, PERSONALIZED_QUESTIONS);
  const snapshot = await (fromServer ? getDocsFromServer(ref) : getDocs(ref));
  return mergePersonalizedQuestions(evaluationId, data, snapshot.docs.map((item) => ({ id: item.id, data: item.data() })));
}

async function readEvaluationSnapshot(
  userId: string,
  type: EvaluationType,
  snapshot: QuerySnapshot,
): Promise<PhysicalEvaluation[]> {
  const evaluations: PhysicalEvaluation[] = [];

  for (const docItem of snapshot.docs) {
    if (type === 'personalizada') {
      const { perguntas, respostas } = await fetchPersonalizedQuestions(userId, docItem.id, docItem.data());
      evaluations.push(
        mapEvaluationDoc(
          type,
          docItem.id,
          docItem.data(),
          userId,
          perguntas,
          respostas
        )
      );
    } else {
      evaluations.push(mapEvaluationDoc(type, docItem.id, docItem.data(), userId));
    }
  }

  return evaluations;
}

async function fetchCollectionByUser(userId: string, type: EvaluationType, fromServer = false) {
  const ref = collection(db, 'users', userId, COLLECTION_MAP[type]);
  const snapshot = await (fromServer ? getDocsFromServer(ref) : getDocs(ref));
  return readEvaluationSnapshot(userId, type, snapshot);
}

async function fetchLegacyCollectionByUser(
  userId: string,
  type: EvaluationType,
  fromServer = false
): Promise<PhysicalEvaluation[]> {
  const legacyName = LEGACY_COLLECTION_MAP[type];
  const ref = collection(db, legacyName);
  const read = fromServer ? getDocsFromServer : getDocs;

  const snapshots = await Promise.all([
    read(query(ref, where('userId', '==', userId))),
    read(query(ref, where('uid', '==', userId))),
  ]);

  const evaluations: PhysicalEvaluation[] = [];
  for (const snap of snapshots) {
    for (const docItem of snap.docs) {
      evaluations.push(mapEvaluationDoc(type, docItem.id, docItem.data(), userId));
    }
  }
  return evaluations;
}

export async function fetchEvaluations(
  userId: string,
  type?: EvaluationType,
  options?: { fromServer?: boolean }
): Promise<QueryResult<PhysicalEvaluation[]>> {
  try {
    const typesToFetch = type
      ? [type]
      : EVALUATION_TYPES;

    const groups = await Promise.all(typesToFetch.map(async (evalType) => {
      const current = await fetchCollectionByUser(userId, evalType, options?.fromServer);

      // Legacy root collections are optional. A denied legacy query must not
      // hide evaluations stored in the user's current subcollections.
      try {
        const legacy = await fetchLegacyCollectionByUser(userId, evalType, options?.fromServer);
        return [...current, ...legacy];
      } catch (error: any) {
        if (error?.code !== 'permission-denied') throw error;
        return current;
      }
    }));
    const evaluations = groups.flat();

    const unique = new Map<string, PhysicalEvaluation>();
    evaluations.forEach((item) => {
      unique.set(`${item.type}-${item.id}`, item);
    });

    const merged = Array.from(unique.values());
    merged.sort((a, b) => b.date.getTime() - a.date.getTime());

    return { data: merged, error: null };
  } catch (error: any) {
    return { data: null, error: error.message, code: error.code };
  }
}

export function listenToEvaluationHistory(
  userId: string,
  onRows: (evaluations: PhysicalEvaluation[]) => void,
  onError: (error: unknown) => void,
) {
  let active = true;
  let legacyRows: PhysicalEvaluation[] | null = null;
  const currentRows = new Map<EvaluationType, PhysicalEvaluation[]>();
  const publish = () => {
    if (!active || !legacyRows || currentRows.size !== EVALUATION_TYPES.length) return;
    const entries = new Map<string, PhysicalEvaluation>();
    for (const item of [...legacyRows, ...Array.from(currentRows.values()).flat()]) {
      entries.set(`${item.type}-${item.id}`, item);
    }
    onRows([...entries.values()].sort((a, b) => b.date.getTime() - a.date.getTime()));
  };

  const reportError = (error: unknown) => {
    if (!active) return;
    active = false;
    onError(error);
  };
  const stop = EVALUATION_TYPES.map((type) => {
    let revision = 0;
    return onSnapshot(collection(db, 'users', userId, COLLECTION_MAP[type]), { includeMetadataChanges: true },
      (snapshot) => {
        if (!active || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const observedRevision = ++revision;
        void readEvaluationSnapshot(userId, type, snapshot).then((rows) => {
          if (!active || revision !== observedRevision) return;
          currentRows.set(type, rows);
          publish();
        }, (error) => {
          if (revision === observedRevision) reportError(error);
        });
      },
      reportError,
    );
  });
  void Promise.all(EVALUATION_TYPES.map(async (type) => {
    try {
      return await fetchLegacyCollectionByUser(userId, type, true);
    } catch (error) {
      if ((error as { code?: string })?.code === 'permission-denied') return [];
      throw error;
    }
  })).then((groups) => {
    legacyRows = groups.flat();
    publish();
  }, reportError);

  return () => {
    active = false;
    stop.forEach((unsubscribe) => unsubscribe());
  };
}

export async function fetchEvaluationsForStudents(
  studentIds: string[],
  type?: EvaluationType
): Promise<QueryResult<PhysicalEvaluation[]>> {
  try {
    if (!studentIds.length) return { data: [], error: null };
    const results = await Promise.all(studentIds.map((id) => fetchEvaluations(id, type)));
    const evaluations = results.flatMap((result) => result.data || []);
    evaluations.sort((a, b) => b.date.getTime() - a.date.getTime());
    return { data: evaluations, error: results.find((result) => result.error)?.error || null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function fetchEvaluationById(
  evaluationId: string,
  type: EvaluationType,
  userId?: string,
  options?: { allowLegacyLookup?: boolean }
): Promise<QueryResult<PhysicalEvaluation>> {
  try {
    const collectionName = COLLECTION_MAP[type];

    if (userId) {
      const docRef = doc(db, 'users', userId, collectionName, evaluationId);
      const snapshot = await getDocFromServer(docRef);
      if (snapshot.exists()) {
        if (type === 'personalizada') {
          const { perguntas, respostas } = await fetchPersonalizedQuestions(userId, snapshot.id, snapshot.data(), true);
          return {
            data: mapEvaluationDoc(
              type,
              snapshot.id,
              snapshot.data(),
              userId,
              perguntas,
              respostas
            ),
            error: null,
          };
        }
        return {
          data: mapEvaluationDoc(type, snapshot.id, snapshot.data(), userId),
          error: null,
        };
      }
    }

    if (options?.allowLegacyLookup === false) {
      return { data: null, error: 'Avaliação não encontrada', code: 'not-found' };
    }

    const legacyName = LEGACY_COLLECTION_MAP[type];
    const docRef = doc(db, legacyName, evaluationId);
    const legacySnapshot = await getDocFromServer(docRef);
    if (!legacySnapshot.exists()) {
      return { data: null, error: 'Avaliação não encontrada', code: 'not-found' };
    }

    return {
      data: mapEvaluationDoc(type, legacySnapshot.id, legacySnapshot.data(), userId),
      error: null,
    };
  } catch (error: any) {
    return { data: null, error: error.message, code: error.code };
  }
}

export async function createOnlineEvaluation(
  evaluation: Omit<OnlineEvaluation, 'id' | 'createdAt' | 'updatedAt'>
): Promise<QueryResult<OnlineEvaluation>> {
  try {
    const collectionName = COLLECTION_MAP.online;
    if (!evaluation.userId) {
      return { data: null, error: 'Usuário não identificado' };
    }

    const evalRef = collection(db, 'users', evaluation.userId, collectionName);
    const docRef = await addDoc(evalRef, {
      uid: evaluation.userId,
      status: evaluation.status,
      ...(evaluation.personalId ? { personalId: evaluation.personalId } : {}),
      peso: evaluation.peso ?? null,
      estatura: evaluation.altura ?? null,
      fotoDeFrente: evaluation.fotos?.frente || null,
      fotoDeCostas: evaluation.fotos?.costas || null,
      fotoDeLado: evaluation.fotos?.ladoDireito || evaluation.fotos?.ladoEsquerdo || null,
      cintura: evaluation.circunferencias?.cintura || null,
      quadril: evaluation.circunferencias?.quadril || null,
      peitoral: evaluation.circunferencias?.torax || null,
      data: Timestamp.fromDate(evaluation.date || new Date()),
      avalicaoOnline: true,
      avaliacaoPresencial: false,
      nomeDaAvaliacao: 'Avaliacao Online',
      observacoes: evaluation.observacoes || null,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const newEvaluation: OnlineEvaluation = {
      ...evaluation,
      id: docRef.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    return { data: newEvaluation, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createPersonalizedEvaluation(
  evaluation: Omit<PersonalizedEvaluation, 'id' | 'createdAt' | 'updatedAt'>
): Promise<QueryResult<PersonalizedEvaluation>> {
  try {
    const collectionName = COLLECTION_MAP.personalizada;
    if (!evaluation.userId) {
      return { data: null, error: 'Usuário não identificado' };
    }

    const docRef = doc(collection(db, 'users', evaluation.userId, collectionName));
    const questionsRef = collection(docRef, PERSONALIZED_QUESTIONS);
    const questions = evaluation.perguntas.map((question) => ({
      ref: doc(questionsRef),
      question: { pergunta: question.pergunta, tipo: question.tipo, opcoes: question.opcoes || [], obrigatoria: question.obrigatoria },
    }));
    const inlineQuestions = questions.map(({ ref, question }) => ({ id: ref.id, ...question }));
    const batch = writeBatch(db);
    batch.set(docRef, {
      uid: evaluation.userId,
      nomeDaAvaliacao: 'Avaliacao personalizada',
      ...(evaluation.personalId ? { personalId: evaluation.personalId } : {}),
      observacao: evaluation.resultado || '',
      categoriaDaAvaliacao: 'Personalizada',
      dataDaAvaliacao: Timestamp.fromDate(evaluation.date || new Date()),
      status: evaluation.status,
      terminou: false,
      perguntas: inlineQuestions,
      respostas: [],
      prazoResposta: evaluation.prazoResposta ? Timestamp.fromDate(evaluation.prazoResposta) : null,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    questions.forEach(({ ref, question }, ordem) => {
      batch.set(ref, {
        pergunta: question.pergunta,
        uidDaAvaliacao: docRef.id,
        ordem,
        texto: question.tipo === 'texto',
        multiplaEscolha: question.tipo === 'multipla_escolha',
        numero: question.tipo === 'escala',
        sim: question.tipo === 'sim_nao',
        nao: false,
        respostasMultiplas: question.opcoes,
        obrigatoria: question.obrigatoria,
      });
    });
    await batch.commit();

    const newEvaluation: PersonalizedEvaluation = {
      ...evaluation,
      id: docRef.id,
      perguntas: inlineQuestions,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    return { data: newEvaluation, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createPosturalEvaluation(
  evaluation: Omit<PosturalEvaluation, 'id' | 'createdAt' | 'updatedAt'>
): Promise<QueryResult<PosturalEvaluation>> {
  try {
    const collectionName = COLLECTION_MAP.postural;
    if (!evaluation.userId) {
      return { data: null, error: 'Usuário não identificado' };
    }

    const evalRef = collection(db, 'users', evaluation.userId, collectionName);
    const observacoes = evaluation.analise?.observacoes || null;
    const hasLateral = Boolean(
      evaluation.fotosPostura?.lateralDireita || evaluation.fotosPostura?.lateralEsquerda
    );
    const hasPosterior = Boolean(evaluation.fotosPostura?.posterior);
    const hasFrontal = Boolean(evaluation.fotosPostura?.anterior);
    const docRef = await addDoc(evalRef, {
      uid: evaluation.userId,
      dateForAvaliacaoPostural: Timestamp.fromDate(evaluation.date || new Date()),
      ...(evaluation.personalId ? { personalId: evaluation.personalId } : {}),
      status: evaluation.status,
      ...(evaluation.recomendacoes?.length ? { recomendacoes: evaluation.recomendacoes } : {}),
      observacoes: !hasFrontal && !hasPosterior && !hasLateral ? observacoes : null,
      fotoFrontal: evaluation.fotosPostura?.anterior || null,
      fotoPosterior: evaluation.fotosPostura?.posterior || null,
      fotoLateral: evaluation.fotosPostura?.lateralDireita || evaluation.fotosPostura?.lateralEsquerda || null,
      obsFotoFrontal: hasFrontal ? observacoes : null,
      obsFotoPosterior: hasPosterior ? observacoes : null,
      obsFotoLateral: hasLateral ? observacoes : null,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const newEvaluation: PosturalEvaluation = {
      ...evaluation,
      id: docRef.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    return { data: newEvaluation, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createPhysicalTestEvaluation(
  evaluation: Omit<PhysicalTestEvaluation, 'id' | 'createdAt' | 'updatedAt'>
): Promise<QueryResult<PhysicalTestEvaluation>> {
  try {
    const collectionName = COLLECTION_MAP.fisica;
    if (!evaluation.userId) {
      return { data: null, error: 'Usuário não identificado' };
    }

    const evalRef = collection(db, 'users', evaluation.userId, collectionName);
    const docRef = await addDoc(evalRef, {
      uid: evaluation.userId,
      status: evaluation.status,
      ...(evaluation.personalId ? { personalId: evaluation.personalId } : {}),
      peso: evaluation.composicaoCorporal?.peso || null,
      estatura: evaluation.composicaoCorporal?.altura || null,
      imc: evaluation.composicaoCorporal?.imc ?? null,
      porcentualDeGordura: evaluation.composicaoCorporal?.percentualGordura || null,
      massaMagra: evaluation.composicaoCorporal?.massaMagra || null,
      massaGorda: evaluation.composicaoCorporal?.massaGorda || null,
      taxaMetabolicaBasal: evaluation.composicaoCorporal?.taxaMetabolicaBasal || null,
      densidadeCorporal: evaluation.composicaoCorporal?.densidadeCorporal || null,
      percentualGorduraSiri: evaluation.composicaoCorporal?.percentualGorduraSiri || null,
      percentualGorduraBrozek: evaluation.composicaoCorporal?.percentualGorduraBrozek || null,
      protocoloDobras: evaluation.composicaoCorporal?.protocoloDobras || null,
      dobrasMaturacao: evaluation.composicaoCorporal?.dobrasMaturacao || null,
      dobrasEtnia: evaluation.composicaoCorporal?.dobrasEtnia || null,
      circunferencias: evaluation.composicaoCorporal?.circunferencias || null,
      tricipital: evaluation.composicaoCorporal?.dobrasCutaneas?.triceps || null,
      bicipital: evaluation.composicaoCorporal?.dobrasCutaneas?.biceps || null,
      subescapular: evaluation.composicaoCorporal?.dobrasCutaneas?.subescapular || null,
      supraIlaca: evaluation.composicaoCorporal?.dobrasCutaneas?.suprailiacas || null,
      abdominalAntropometria: evaluation.composicaoCorporal?.dobrasCutaneas?.abdominal || null,
      peitoralAntropometria: evaluation.composicaoCorporal?.dobrasCutaneas?.peitoral || null,
      coxaAntropometria: evaluation.composicaoCorporal?.dobrasCutaneas?.coxaMedial || null,
      axilarMdia: evaluation.composicaoCorporal?.dobrasCutaneas?.axilarMedia || null,
      panturrilhaMedial: evaluation.composicaoCorporal?.dobrasCutaneas?.panturrilhaMedial || null,
      sexo: evaluation.sexo || null,
      idade: evaluation.idade || null,
      dataDaAvaliacao: Timestamp.fromDate(evaluation.date || new Date()),
      observacoes: evaluation.resultado || (evaluation.composicaoCorporal ? 'Avaliacao fisica registrada.' : null),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const newEvaluation: PhysicalTestEvaluation = {
      ...evaluation,
      id: docRef.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    return { data: newEvaluation, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function submitPersonalizedAnswers(params: {
  evaluationId: string;
  userId: string;
  answers: EvaluationAnswer[];
}): Promise<QueryResult<void>> {
  try {
    if (!params.userId || params.userId !== getFirebaseAuth().currentUser?.uid) {
      return { data: null, error: 'Sua sessão não está disponível. Entre novamente para responder.' };
    }
    const evalRef = doc(db, 'users', params.userId, COLLECTION_MAP.personalizada, params.evaluationId);
    const questions = await getDocsFromServer(collection(evalRef, PERSONALIZED_QUESTIONS));
    await runTransaction(db, async (transaction) => {
      const evaluation = await transaction.get(evalRef);
      const record = evaluation.data();
      if (!record) throw new Error('Avaliação não encontrada.');
      const deadline = getEvaluationDate(record.prazoResposta) ?? getEvaluationDate(record.dataLimite);
      if (deadline && deadline.getTime() <= Date.now()) throw new Error('O prazo para responder foi encerrado.');
      const status = resolveEvaluationStatus('personalizada', record);
      if (record.respondidoEm || record.terminou === true || ['concluida', 'cancelada', 'nao_realizada'].includes(status)) {
        throw new Error('Esta avaliação já foi respondida ou encerrada.');
      }
      const existingQuestions = await Promise.all(questions.docs.map((item) => transaction.get(item.ref)));
      const nested = existingQuestions.flatMap((item) => item.exists() ? [{ id: item.id, data: item.data() }] : []);
      const { perguntas } = mergePersonalizedQuestions(evaluation.id, record, nested);
      if (!perguntas.length) throw new Error('O personal ainda não adicionou perguntas.');
      const values = new Map(params.answers.map((answer) => [answer.questionId, answer.resposta]));
      const answers: EvaluationAnswer[] = [];
      for (const question of perguntas) {
        const value = values.get(question.id);
        if (value === undefined || !hasEvaluationAnswer(value)) {
          if (question.obrigatoria) throw new Error('Responda às perguntas obrigatórias.');
          continue;
        }
        const isValid = question.tipo === 'texto' ? typeof value === 'string'
          : question.tipo === 'escala' ? typeof value === 'number'
          : question.tipo === 'sim_nao' ? typeof value === 'boolean'
          : typeof value === 'string' && question.opcoes?.includes(value);
        if (!isValid) throw new Error('Confira suas respostas e tente novamente.');
        answers.push({ questionId: question.id, resposta: typeof value === 'string' ? value.trim() : value });
      }
      if (!answers.length) throw new Error('Preencha pelo menos uma resposta.');
      const byId = new Map(existingQuestions.filter((item) => item.exists()).map((item) => [item.id, item.ref]));
      for (const answer of answers) {
        const ref = byId.get(answer.questionId);
        if (ref) transaction.update(ref, { respostaAluno: answer.resposta, respondidoEm: serverTimestamp() });
      }
      transaction.update(evalRef, {
        status: 'em_andamento',
        terminou: true,
        respostas: answers,
        respondidoEm: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return { data: undefined, error: null };
  } catch (error: any) {
    const message = error instanceof Error && !('code' in error) ? error.message
      : 'Não foi possível enviar agora. Suas respostas continuam nesta tela.';
    return { data: null, error: message };
  }
}

export async function confirmPersonalizedEvaluation(params: {
  evaluationId: string;
  userId: string;
  feedback: string;
}): Promise<QueryResult<void>> {
  try {
    const reviewerId = getFirebaseAuth().currentUser?.uid;
    if (!reviewerId || !params.userId || reviewerId === params.userId) {
      return { data: null, error: 'A devolutiva deve ser registrada pelo responsável pela avaliação.' };
    }
    const feedback = params.feedback.trim();
    if (!feedback) return { data: null, error: 'Escreva a devolutiva para concluir a avaliação.' };
    const evalRef = doc(db, 'users', params.userId, COLLECTION_MAP.personalizada, params.evaluationId);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(evalRef);
      const data = snapshot.data();
      if (!data) throw new Error('Avaliação não encontrada.');
      const status = resolveEvaluationStatus('personalizada', data);
      if (data.confirmadoEm || data.devolutivaPersonal || ['concluida', 'cancelada', 'nao_realizada'].includes(status)) {
        throw new Error('Esta avaliação já foi concluída ou encerrada. Atualize a página para ver o estado atual.');
      }
      const hasAnswers = buildInlinePersonalizedQuestions(snapshot.id, data).respostas.some((item) => hasEvaluationAnswer(item.resposta));
      if (!data.respondidoEm && data.terminou !== true && !hasAnswers) {
        throw new Error('A conclusão fica disponível após o envio das respostas pelo aluno.');
      }
      transaction.update(evalRef, {
        status: 'concluida',
        terminou: true,
        devolutivaPersonal: feedback,
        revisadoPor: reviewerId,
        confirmadoEm: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return { data: undefined, error: null };
  } catch (error: any) {
    const message = error instanceof Error && !('code' in error) ? error.message
      : 'Não foi possível concluir a avaliação. Sua devolutiva continua nesta tela.';
    return { data: null, error: message };
  }
}

export async function markPersonalizedEvaluationExpired(params: {
  evaluationId: string;
  userId: string;
}): Promise<QueryResult<void>> {
  try {
    const collectionName = COLLECTION_MAP.personalizada;
    if (!params.userId) {
      return { data: null, error: 'Usuario nao identificado' };
    }
    const evalRef = doc(db, 'users', params.userId, collectionName, params.evaluationId);
    await updateDoc(evalRef, {
      status: 'nao_realizada',
      naoRealizada: true,
      naoRealizadaEm: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function updateEvaluation(
  evaluationId: string,
  type: EvaluationType,
  updates: Partial<PhysicalEvaluation>,
  userId?: string
): Promise<QueryResult<void>> {
  try {
    const collectionName = COLLECTION_MAP[type];
    if (userId) {
      const docRef = doc(db, 'users', userId, collectionName, evaluationId);
      await updateDoc(docRef, {
        ...updates,
        updatedAt: Timestamp.now(),
      });
      return { data: undefined, error: null };
    }

    const legacyName = LEGACY_COLLECTION_MAP[type];
    const legacyRef = doc(db, legacyName, evaluationId);
    await updateDoc(legacyRef, {
      ...updates,
      updatedAt: Timestamp.now(),
    });

    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function deleteEvaluation(
  evaluationId: string,
  type: EvaluationType,
  userId?: string
): Promise<QueryResult<void>> {
  try {
    const collectionName = COLLECTION_MAP[type];
    if (userId) {
      const docRef = doc(db, 'users', userId, collectionName, evaluationId);
      await deleteDoc(docRef);
      return { data: undefined, error: null };
    }

    const legacyName = LEGACY_COLLECTION_MAP[type];
    const docRef = doc(db, legacyName, evaluationId);
    await deleteDoc(docRef);
    return { data: undefined, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export function calculateIMC(peso: number, altura: number): number {
  if (!peso || !altura) return 0;
  const alturaMetros = altura / 100;
  return Number((peso / (alturaMetros * alturaMetros)).toFixed(2));
}

export function getIMCClassification(imc: number): { classification: string; color: string } {
  if (imc < 18.5) return { classification: 'Abaixo do peso', color: '#f0ad4e' };
  if (imc < 25) return { classification: 'Peso normal', color: '#5cb85c' };
  if (imc < 30) return { classification: 'Sobrepeso', color: '#f0ad4e' };
  if (imc < 35) return { classification: 'Obesidade Grau I', color: '#d9534f' };
  if (imc < 40) return { classification: 'Obesidade Grau II', color: '#d9534f' };
  return { classification: 'Obesidade Grau III', color: '#d9534f' };
}

export function calculateBodyComposition(
  peso: number,
  altura: number,
  idade: number,
  sexo: 'masculino' | 'feminino',
  circunferencias?: Circumferences
): BodyComposition {
  const imc = calculateIMC(peso, altura);

  let percentualGordura = 0;
  if (sexo === 'masculino') {
    percentualGordura = (1.20 * imc) + (0.23 * idade) - 16.2;
  } else {
    percentualGordura = (1.20 * imc) + (0.23 * idade) - 5.4;
  }
  percentualGordura = Math.max(0, Math.min(percentualGordura, 60));

  const massaGorda = (peso * percentualGordura) / 100;
  const massaMagra = peso - massaGorda;

  let taxaMetabolicaBasal = 0;
  if (sexo === 'masculino') {
    taxaMetabolicaBasal = 88.362 + (13.397 * peso) + (4.799 * altura) - (5.677 * idade);
  } else {
    taxaMetabolicaBasal = 447.593 + (9.247 * peso) + (3.098 * altura) - (4.330 * idade);
  }

  return {
    peso,
    altura,
    imc,
    percentualGordura: Number(percentualGordura.toFixed(2)),
    massaMagra: Number(massaMagra.toFixed(2)),
    massaGorda: Number(massaGorda.toFixed(2)),
    taxaMetabolicaBasal: Math.round(taxaMetabolicaBasal),
  };
}

const clampPercent = (value: number) => Math.max(0, Math.min(value, 60));

const roundValue = (value: number, digits: number) =>
  Number(value.toFixed(digits));

const sumDobras = (dobras: SkinFolds, keys: SkinfoldKey[]) => {
  const values = keys.map((key) => dobras[key]);
  if (values.some((value) => typeof value !== 'number' || value <= 0)) return null;
  return values.reduce<number>((acc, value) => acc + (value ?? 0), 0);
};

const calculateSiriPercent = (densidade: number, sexo: 'masculino' | 'feminino') => {
  if (!densidade || densidade <= 0) return null;
  const constants = sexo === 'feminino' ? { a: 5.01, b: 4.57 } : { a: 4.95, b: 4.5 };
  const percentual = (constants.a / densidade - constants.b) * 100;
  return clampPercent(percentual);
};

const calculateBrozekPercent = (densidade: number) => {
  if (!densidade || densidade <= 0) return null;
  const percentual = (457 / densidade) - 414.2;
  return clampPercent(percentual);
};

export interface SkinfoldProtocolResult {
  protocolo: SkinfoldProtocolId;
  totalDobras?: number;
  densidadeCorporal?: number;
  percentualGordura?: number;
  percentualGorduraSiri?: number;
  percentualGorduraBrozek?: number;
}

export function calculateSkinfoldProtocol(params: {
  protocolo: SkinfoldProtocolId;
  dobras: SkinFolds;
  sexo?: 'masculino' | 'feminino';
  idade?: number;
  peso?: number;
  altura?: number;
  circunferencias?: Circumferences;
  maturacao?: SkinfoldMaturacao;
  etnia?: SkinfoldEtnia;
}): SkinfoldProtocolResult | null {
  const {
    protocolo,
    dobras,
    sexo,
    idade,
    peso,
    altura,
    circunferencias,
    maturacao,
    etnia,
  } = params;
  const config = SKINFOLD_PROTOCOL_CONFIG[protocolo];
  if (!config) return null;
  if (config.requiresSex && !sexo) return null;
  if (config.requiresAge && (!idade || idade <= 0)) return null;

  const dobrasKeys = getSkinfoldProtocolDobras(protocolo, sexo);
  const soma = dobrasKeys.length ? sumDobras(dobras, dobrasKeys) : null;
  const totalDobras = soma !== null ? roundValue(soma, 1) : undefined;

  switch (protocolo) {
    case 'faulkner_1968_4': {
      if (soma === null) return null;
      const percentual = clampPercent(0.153 * soma + 5.783);
      return {
        protocolo,
        totalDobras,
        percentualGordura: roundValue(percentual, 2),
      };
    }
    case 'pollock_1984_7': {
      if (!sexo || soma === null || !idade) return null;
      const soma2 = soma * soma;
      const densidade =
        sexo === 'masculino'
          ? 1.112 - 0.00043499 * soma + 0.00000055 * soma2 - 0.00028826 * idade
          : 1.097 - 0.00046971 * soma + 0.00000056 * soma2 - 0.00012828 * idade;
      const siri = calculateSiriPercent(densidade, sexo);
      if (!siri) return null;
      return {
        protocolo,
        totalDobras,
        densidadeCorporal: roundValue(densidade, 4),
        percentualGordura: roundValue(siri, 2),
        percentualGorduraSiri: roundValue(siri, 2),
      };
    }
    case 'pollock_1984_3': {
      if (!sexo || soma === null || !idade) return null;
      const soma2 = soma * soma;
      const densidade =
        sexo === 'masculino'
          ? 1.10938 - 0.0008267 * soma + 0.0000016 * soma2 - 0.0002574 * idade
          : 1.0994921 - 0.0009929 * soma + 0.0000023 * soma2 - 0.0001392 * idade;
      const siri = calculateSiriPercent(densidade, sexo);
      if (!siri) return null;
      return {
        protocolo,
        totalDobras,
        densidadeCorporal: roundValue(densidade, 4),
        percentualGordura: roundValue(siri, 2),
        percentualGorduraSiri: roundValue(siri, 2),
      };
    }
    case 'siri_brozek_4': {
      if (!sexo || soma === null || !idade) return null;
      const densidade =
        sexo === 'masculino'
          ? 1.1631 - 0.0632 * Math.log10(soma) + 0.000321 * idade
          : 1.1987 - 0.0747 * Math.log10(soma) + 0.000566 * idade;
      const siri = calculateSiriPercent(densidade, sexo);
      const brozek = calculateBrozekPercent(densidade);
      if (!siri || !brozek) return null;
      return {
        protocolo,
        totalDobras,
        densidadeCorporal: roundValue(densidade, 4),
        percentualGordura: roundValue(siri, 2),
        percentualGorduraSiri: roundValue(siri, 2),
        percentualGorduraBrozek: roundValue(brozek, 2),
      };
    }
    case 'yuhasz_6': {
      if (!sexo || soma === null) return null;
      const percentual =
        sexo === 'feminino'
          ? 4.56 + 0.143 * soma
          : 3.64 + 0.097 * soma;
      return {
        protocolo,
        totalDobras,
        percentualGordura: roundValue(clampPercent(percentual), 2),
      };
    }
    case 'petroski_1995_4': {
      if (!sexo || soma === null || !idade) return null;
      const densidade =
        sexo === 'feminino'
          ? 1.1954713 - 0.07513507 * Math.log10(soma) - 0.00041072 * idade
          : 1.10726863 - 0.00081201 * soma + 0.00000212 * soma * soma - 0.00041761 * idade;
      const siri = calculateSiriPercent(densidade, sexo);
      if (!siri) return null;
      return {
        protocolo,
        totalDobras,
        densidadeCorporal: roundValue(densidade, 4),
        percentualGordura: roundValue(siri, 2),
        percentualGorduraSiri: roundValue(siri, 2),
      };
    }
    case 'guedes_1994_3': {
      if (!sexo || soma === null) return null;
      const densidade =
        sexo === 'feminino'
          ? 1.16650 - 0.07063 * Math.log10(soma)
          : 1.17136 - 0.06706 * Math.log10(soma);
      const siri = calculateSiriPercent(densidade, sexo);
      if (!siri) return null;
      return {
        protocolo,
        totalDobras,
        densidadeCorporal: roundValue(densidade, 4),
        percentualGordura: roundValue(siri, 2),
        percentualGorduraSiri: roundValue(siri, 2),
      };
    }
    case 'guedes_2_criancas': {
      if (!sexo || soma === null) return null;
      let percentual: number | null = null;
      if (sexo === 'feminino') {
        percentual =
          soma <= 35
            ? 1.33 * soma - 0.013 * soma * soma - 2.4
            : 0.546 * soma + 9.7;
      } else if (soma > 35) {
        percentual = 0.783 * soma + 1.6;
      } else {
        if (!maturacao || !etnia) return null;
        const isNegro = etnia === 'negro';
        const constants: Record<SkinfoldMaturacao, number> = {
          prepuber: isNegro ? 3.2 : 1.7,
          puber: isNegro ? 5.2 : 3.4,
          pospuber: isNegro ? 6.8 : 5.5,
        };
        const c = constants[maturacao];
        percentual = 1.21 * soma - 0.008 * soma * soma - c;
      }
      if (percentual === null) return null;
      return {
        protocolo,
        totalDobras,
        percentualGordura: roundValue(clampPercent(percentual), 2),
      };
    }
    case 'penrose_cote_2': {
      if (sexo !== 'masculino') return null;
      if (!peso || peso <= 0) return null;
      const cintura = circunferencias?.cintura;
      const punho = circunferencias?.punhoDireito || circunferencias?.punhoEsquerdo;
      if (!cintura || !punho) return null;
      const massaMagra = 41.955 + 1.038786 * peso - 0.82816 * (cintura - punho);
      if (!massaMagra || massaMagra <= 0) return null;
      const percentual = clampPercent((1 - massaMagra / peso) * 100);
      return {
        protocolo,
        percentualGordura: roundValue(percentual, 2),
      };
    }
    case 'weltman_obesos_2': {
      if (!sexo) return null;
      if (!peso || peso <= 0) return null;
      const cintura = circunferencias?.cintura;
      if (!cintura || cintura <= 0) return null;
      if (sexo === 'feminino') {
        if (!altura || altura <= 0) return null;
        const percentual =
          0.11077 * cintura - 0.17666 * altura + 0.14354 * peso + 51.03301;
        return {
          protocolo,
          percentualGordura: roundValue(clampPercent(percentual), 2),
        };
      }
      const percentual = 0.31457 * cintura - 0.10969 * peso + 10.8336;
      return {
        protocolo,
        percentualGordura: roundValue(clampPercent(percentual), 2),
      };
    }
    default:
      return null;
  }
}

export function calculateSkinfoldBodyFat(
  dobras: SkinFolds,
  idade: number,
  sexo: 'masculino' | 'feminino'
): { totalDobras: number; densidadeCorporal: number; percentualGordura: number } | null {
  const result = calculateSkinfoldProtocol({
    protocolo: 'pollock_1984_7',
    dobras,
    idade,
    sexo,
  });
  if (!result?.densidadeCorporal || !result?.percentualGordura) return null;
  return {
    totalDobras: result.totalDobras || 0,
    densidadeCorporal: result.densidadeCorporal,
    percentualGordura: result.percentualGordura,
  };
}

export function calculateBodyCompositionFromSkinfolds(
  peso: number,
  altura: number,
  idade: number,
  sexo: 'masculino' | 'feminino',
  dobras: SkinFolds,
  options?: {
    protocolo?: SkinfoldProtocolId;
    circunferencias?: Circumferences;
    maturacao?: SkinfoldMaturacao;
    etnia?: SkinfoldEtnia;
  }
): BodyComposition | null {
  const protocolo = options?.protocolo ?? 'pollock_1984_7';
  const skinfold = calculateSkinfoldProtocol({
    protocolo,
    dobras,
    sexo,
    idade,
    peso,
    altura,
    circunferencias: options?.circunferencias,
    maturacao: options?.maturacao,
    etnia: options?.etnia,
  });
  if (!skinfold?.percentualGordura) return null;
  const imc = calculateIMC(peso, altura);
  const massaGorda = (peso * skinfold.percentualGordura) / 100;
  const massaMagra = peso - massaGorda;
  const taxaMetabolicaBasal =
    idade && idade > 0
      ? sexo === 'masculino'
        ? 88.362 + (13.397 * peso) + (4.799 * altura) - (5.677 * idade)
        : 447.593 + (9.247 * peso) + (3.098 * altura) - (4.330 * idade)
      : undefined;
  const siri = skinfold.percentualGorduraSiri ?? skinfold.percentualGordura;
  const brozek = skinfold.percentualGorduraBrozek;
  const hasDobras = Object.values(dobras).some(
    (value) => typeof value === 'number' && value > 0
  );

  return {
    peso,
    altura,
    imc,
    percentualGordura: roundValue(skinfold.percentualGordura, 2),
    percentualGorduraSiri: siri ? roundValue(siri, 2) : undefined,
    percentualGorduraBrozek: brozek ? roundValue(brozek, 2) : undefined,
    densidadeCorporal: skinfold.densidadeCorporal,
    massaMagra: Number(massaMagra.toFixed(2)),
    massaGorda: Number(massaGorda.toFixed(2)),
    taxaMetabolicaBasal: taxaMetabolicaBasal ? Math.round(taxaMetabolicaBasal) : undefined,
    dobrasCutaneas: hasDobras ? dobras : undefined,
    protocoloDobras: protocolo,
    dobrasMaturacao: options?.maturacao,
    dobrasEtnia: options?.etnia,
    circunferencias: options?.circunferencias,
  };
}

export function getEvaluationTypeLabel(type: EvaluationType): string {
  const labels: Record<EvaluationType, string> = {
    online: 'Online',
    personalizada: 'Personalizada',
    postural: 'Postural',
    fisica: 'Física',
  };
  return labels[type] || type;
}

export function getEvaluationStatusLabel(status: EvaluationStatus): string {
  const labels: Record<EvaluationStatus, string> = {
    pendente: 'Pendente',
    agendada: 'Agendada',
    em_andamento: 'Em andamento',
    concluida: 'Concluída',
    cancelada: 'Cancelada',
    nao_realizada: 'Não realizada',
  };
  return labels[status] || status;
}

export function getEvaluationStatusColor(status: EvaluationStatus): string {
  const colors: Record<EvaluationStatus, string> = {
    pendente: '#6c757d',
    agendada: '#5bc0de',
    em_andamento: '#4361ee',
    concluida: '#5cb85c',
    cancelada: '#d9534f',
    nao_realizada: '#f0ad4e',
  };
  return colors[status] || '#6c757d';
}
