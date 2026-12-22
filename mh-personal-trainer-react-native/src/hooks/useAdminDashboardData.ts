import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { firestoreService, type AdminOverview } from '../services/firestoreService';
import { useAuthStore } from '../store/authStore';

const CACHE_MAX_AGE_MS = 60000;
const SYNC_TIMEOUT_MS = 12000;
type DashboardState = {
  uid: string;
  overview: AdminOverview | null;
  confirmedAt: number;
  loading: boolean;
  error: string | null;
};

const emptyState: DashboardState = { uid: '', overview: null, confirmedAt: 0, loading: false, error: null };
let state = emptyState;
let pending: { uid: string; promise: Promise<void> } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getSnapshot = () => state;
const getEmptySnapshot = () => emptyState;
const publish = (next: DashboardState) => {
  state = next;
  listeners.forEach((listener) => listener());
};

useAuthStore.subscribe((current, previous) => {
  if (current.role !== previous.role || current.user?.uid !== previous.user?.uid) {
    pending = null;
    publish(emptyState);
  }
});

function refreshOverview(uid: string): Promise<void> {
  if (pending?.uid === uid) return pending.promise;
  const previous = state.uid === uid ? state : emptyState;
  let cancelTimeout: (() => void) | undefined;
  const request: Promise<void> = Promise.race([
    firestoreService.getAdminOverview(),
    new Promise<never>((_, reject) => {
      const timeout = setTimeout(() => reject(new Error('A consulta demorou.')), SYNC_TIMEOUT_MS);
      cancelTimeout = () => clearTimeout(timeout);
    }),
  ]).then((overview) => {
    if (pending?.promise !== request) return;
    publish({ uid, overview, confirmedAt: Date.now(), loading: false, error: null });
  }).catch((error: unknown) => {
    if (pending?.promise !== request) return;
    const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
    const denied = code === 'permission-denied' || code === 'unauthenticated';
    publish({
      ...(denied ? emptyState : previous),
      uid,
      loading: false,
      error: denied ? 'Sua conta não tem acesso ao diretório.' : 'Não foi possível atualizar o painel.',
    });
  }).finally(() => {
    cancelTimeout?.();
    if (pending?.promise === request) pending = null;
  });
  pending = { uid, promise: request };
  publish({ ...previous, uid, loading: true, error: null });
  return request;
}

export function useAdminDashboardData(enabled = true) {
  const { user, role, isLoading } = useAuthStore();
  const uid = enabled && role === 'admin' && !isLoading ? user?.uid : undefined;
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getEmptySnapshot);
  const refresh = useCallback(async () => { if (uid) await refreshOverview(uid); }, [uid]);

  useEffect(() => {
    if (uid && (state.uid !== uid || Date.now() - state.confirmedAt > CACHE_MAX_AGE_MS)) void refresh();
  }, [uid, refresh]);

  const current = uid && snapshot.uid === uid ? snapshot : emptyState;
  return {
    overview: current.overview,
    loading: current.loading || Boolean(uid && snapshot.uid !== uid),
    error: current.error,
    refresh,
  };
}
