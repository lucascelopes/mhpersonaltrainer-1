import type { Aluno, Avaliacao, DashboardStats, Treino } from '@/lib/services/firestoreService';

export type UpcomingEvaluationSummary = { id: string; nome: string; tipo: string; horario: string; photoUrl?: string; scheduledAt?: Date };
export type RecentWorkoutSummary = {
  id: string;
  workoutId: string;
  alunoId: string;
  alunoNome: string;
  treino: string;
  updatedAt?: Date;
};

export type DashboardSnapshot = {
  treinos: Treino[];
  alunos: Aluno[];
  avaliacoes: Avaliacao[];
  stats: DashboardStats;
  studentSections?: { workouts?: boolean; evaluations?: boolean };
  upcomingEvaluations?: UpcomingEvaluationSummary[];
  recentWorkouts?: RecentWorkoutSummary[];
};

const STORAGE_KEY = 'mhpersonal:dashboard:v1';
let cached: { uid: string; role: string; data: DashboardSnapshot } | null = null;

const dateOrUndefined = (value: unknown): Date | undefined => {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const reviveSnapshot = (data: DashboardSnapshot): DashboardSnapshot => ({
  treinos: data.treinos.map((item) => ({
    ...item,
    dataCriacao: dateOrUndefined(item.dataCriacao),
    lastCompletedAt: dateOrUndefined(item.lastCompletedAt),
    lastSessionAt: dateOrUndefined(item.lastSessionAt),
  })),
  alunos: data.alunos.map(({ ultimoTreino, ...item }: Aluno & { ultimoTreino?: unknown }) => ({
    ...item,
    ultimoAcesso: dateOrUndefined(item.ultimoAcesso ?? ultimoTreino),
    alunoDesde: dateOrUndefined(item.alunoDesde),
    personalVinculadoEm: dateOrUndefined(item.personalVinculadoEm),
  })),
  avaliacoes: data.avaliacoes.map((item) => ({ ...item, data: dateOrUndefined(item.data) || new Date(0) })),
  stats: data.stats,
  studentSections: data.studentSections,
  upcomingEvaluations: Array.isArray(data.upcomingEvaluations)
    ? data.upcomingEvaluations.map((item) => ({ ...item, scheduledAt: dateOrUndefined(item.scheduledAt) }))
    : [],
  recentWorkouts: Array.isArray(data.recentWorkouts)
    ? data.recentWorkouts.map((item) => ({ ...item, updatedAt: dateOrUndefined(item.updatedAt) }))
    : [],
});

export function getCachedDashboard(uid: string, role: string): DashboardSnapshot | null {
  if (cached?.uid === uid && cached.role === role) return cached.data;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('uid' in parsed) || parsed.uid !== uid || !('role' in parsed) || parsed.role !== role || !('data' in parsed)) return null;
    const data = parsed.data as DashboardSnapshot;
    if (!data || !Array.isArray(data.treinos) || !Array.isArray(data.alunos) || !Array.isArray(data.avaliacoes) || !data.stats) return null;
    cached = { uid, role, data: reviveSnapshot(data) };
    return cached.data;
  } catch {
    return null;
  }
}

export function rememberDashboard(uid: string, role: string, data: DashboardSnapshot): void {
  const previous = getCachedDashboard(uid, role);
  cached = { uid, role, data: {
    ...data,
    upcomingEvaluations: data.upcomingEvaluations ?? previous?.upcomingEvaluations,
    recentWorkouts: data.recentWorkouts ?? previous?.recentWorkouts,
  } };
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  } catch {
    // In-memory data remains available when session storage is full.
  }
}

export function clearDashboardCache(): void {
  cached = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in private browsing.
  }
}
