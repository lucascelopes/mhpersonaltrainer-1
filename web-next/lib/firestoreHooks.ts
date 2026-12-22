'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  queryEqual,
  orderBy,
  limit,
  where,
  QueryConstraint,
  DocumentData,
} from 'firebase/firestore';
import { db } from './firebaseClient';
import { useAuth } from './auth';
import { forgetCollection, forgetDocument, forgetPersistedCollection, getCachedCollection, getCachedDocument, getPersistedCollection, rememberCollection, rememberDocument, rememberPersistedCollection, usesCanonicalCollectionId } from './firestoreSnapshotCache';

export type FirestorePath = (string | undefined | null)[];
const EMPTY_QUERY_CONSTRAINTS: QueryConstraint[] = [];
const EMPTY_COLLECTION_ROWS: never[] = [];
const USER_SCOPE_CHANGED_EVENT = 'mh-user-scope-changed';
const COLLECTION_SYNC_TIMEOUT_ERROR = new Error('O Firebase ainda não confirmou a lista.');
const DOCUMENT_SYNC_TIMEOUT_ERROR = new Error('O Firebase ainda não confirmou o documento.');
export const STUDENT_PROFILE_SYNC_TIMEOUT_MS = 8000;
const OFFLINE_ERROR = new Error('Sem conexão. Reconecte-se para carregar os dados.');

function subscribeToConnection(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

const isOnline = () => navigator.onLine;
const assumeOnline = () => true;

/** Mobile browsers can resume their tab without firing an online event. */
export const onFirestoreConnectionResume = (retry: () => void) => {
  const resume = () => {
    if (document.visibilityState === 'visible' && navigator.onLine) retry();
  };
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', resume);
  return () => {
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', resume);
  };
};

export const useBrowserConnection = () => useSyncExternalStore(subscribeToConnection, isOnline, assumeOnline);

const buildPath = (segments: FirestorePath) => {
  if (segments.some((segment) => segment === '' || segment === undefined || segment === null)) {
    return [] as string[];
  }
  return segments.filter(Boolean) as string[];
};

export const formatDate = (value?: any) => {
  if (!value) return '-';
  if (typeof value === 'string') return value;
  if (typeof value?.toDate === 'function') {
    return value.toDate().toLocaleDateString('pt-BR');
  }
  if (value instanceof Date) return value.toLocaleDateString('pt-BR');
  return String(value);
};

export const useCollectionData = <T extends DocumentData>(
  path: FirestorePath,
  constraints: QueryConstraint[] = EMPTY_QUERY_CONSTRAINTS,
  { confirmationTimeoutMs, sessionCacheKey }: { confirmationTimeoutMs?: number; sessionCacheKey?: string } = {},
) => {
  const { user } = useAuth();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const ownerUid = user?.uid || '';
  const online = useBrowserConnection();
  const pathKey = useMemo(() => buildPath(path).join('/'), [path]);
  const isUserDirectory = pathKey === 'users';
  const useDocumentId = usesCanonicalCollectionId(pathKey);
  const feedbackHistory = /^users\/[^/]+\/feedback$/.test(pathKey);
  const persistedPath = sessionCacheKey || (constraints.length ? '' : isUserDirectory ? 'users:v2' : pathKey);
  const currentQuery = useMemo(() => {
    if (!ownerUid || !pathKey) return null;
    const ref = collection(db, ...(pathKey.split('/') as [string, ...string[]]));
    return constraints.length ? query(ref, ...constraints) : ref;
  }, [ownerUid, pathKey, constraints]);
  type CollectionResult = {
    ownerUid: string;
    query: typeof currentQuery;
    data: T[] | null;
    loading: boolean;
    error: Error | null;
    pendingWrites?: boolean;
    confirmedRevision?: number;
  };
  const [result, setResult] = useState<CollectionResult>(() => {
    const cached = currentQuery ? (getCachedCollection(ownerUid, currentQuery) ||
      (persistedPath ? getPersistedCollection(ownerUid, persistedPath) : null)) as T[] | null : null;
    return { ownerUid, query: currentQuery, data: cached, loading: currentQuery !== null && cached === null, error: null };
  });

  useEffect(() => {
    let active = true;
    if (!currentQuery) {
      setResult({ ownerUid, query: null, data: null, loading: false, error: null });
      return () => { active = false; };
    }

    const cached = (getCachedCollection(ownerUid, currentQuery) ||
      (persistedPath ? getPersistedCollection(ownerUid, persistedPath) : null)) as T[] | null;
    setResult((current) => current.ownerUid === ownerUid && current.query && queryEqual(current.query, currentQuery)
      ? { ...current, loading: current.data === null, error: null, confirmedRevision: undefined }
      : { ownerUid, query: currentQuery, data: cached, loading: cached === null, error: null });

    let needsRetry = false;
    const reconnect = () => { if (needsRetry) refresh(); };
    const timeout = confirmationTimeoutMs === undefined ? undefined : window.setTimeout(() => {
      needsRetry = true;
      setResult((current) => ({ ...current, loading: false, error: COLLECTION_SYNC_TIMEOUT_ERROR }));
    }, confirmationTimeoutMs);
    const stopReconnect = confirmationTimeoutMs === undefined ? undefined : onFirestoreConnectionResume(reconnect);

    const unsubscribe = onSnapshot(
      currentQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!active) return;
        // SDK cache entries can form a partial list. Keep the last scoped, server-backed snapshot.
        if (snapshot.metadata.fromCache) {
          setResult((current) => current.confirmedRevision === undefined ? current : {
            ...current, confirmedRevision: undefined,
          });
          return;
        }
        if (feedbackHistory && snapshot.metadata.hasPendingWrites) return;
        // Links to editable records must use the actual Firestore document ID.
        const items = snapshot.docs.map((docSnap) => useDocumentId
          ? { ...docSnap.data(), id: docSnap.id }
          : { id: docSnap.id, ...docSnap.data() }
        ) as unknown as T[];
        if (!snapshot.metadata.hasPendingWrites) {
          window.clearTimeout(timeout);
          needsRetry = false;
          rememberCollection(ownerUid, currentQuery, items);
          if (persistedPath) rememberPersistedCollection(ownerUid, persistedPath, items);
        }
        setResult({
          ownerUid, query: currentQuery, data: items, loading: false, error: null,
          pendingWrites: snapshot.metadata.hasPendingWrites,
          confirmedRevision: snapshot.metadata.hasPendingWrites ? undefined : revision,
        });
      },
      (err) => {
        if (!active) return;
        const denied = err.code === 'permission-denied' || err.code === 'unauthenticated';
        window.clearTimeout(timeout);
        needsRetry = !denied;
        if (denied) {
          forgetCollection(ownerUid, currentQuery);
          if (persistedPath) forgetPersistedCollection(ownerUid, persistedPath);
        }
        setResult((current) => ({
          ownerUid,
          query: currentQuery,
          data: denied ? null : current.ownerUid === ownerUid && current.query && queryEqual(current.query, currentQuery) ? current.data : cached,
          loading: false,
          error: err,
        }));
      }
    );

    return () => {
      active = false;
      window.clearTimeout(timeout);
      stopReconnect?.();
      unsubscribe();
    };
  }, [ownerUid, currentQuery, useDocumentId, feedbackHistory, persistedPath, revision, confirmationTimeoutMs, refresh]);

  const isCurrentPath = result.ownerUid === ownerUid && (
    currentQuery === null ? result.query === null : result.query !== null && queryEqual(result.query, currentQuery)
  );
  const currentCache = !isCurrentPath && currentQuery ? (getCachedCollection(ownerUid, currentQuery) ||
    (persistedPath ? getPersistedCollection(ownerUid, persistedPath) : null)) as T[] | null : null;
  const waiting = isCurrentPath ? result.loading : currentQuery !== null && currentCache === null;
  const data = isCurrentPath ? result.data : currentCache;
  return {
    data: data || EMPTY_COLLECTION_ROWS,
    hasSnapshot: data !== null,
    serverConfirmed: online && isCurrentPath && result.confirmedRevision === revision,
    pendingWrites: isCurrentPath && Boolean(result.pendingWrites),
    loading: waiting && online,
    online,
    error: (isCurrentPath ? result.error : null) || (waiting && !online ? OFFLINE_ERROR : null),
    refresh,
  };
};

export const useCollectionCount = (
  path: FirestorePath,
  constraints: QueryConstraint[] = EMPTY_QUERY_CONSTRAINTS
) => {
  const { data, loading, error } = useCollectionData(path, constraints);
  return { count: data.length, loading, error };
};

export const useDocumentData = <T extends DocumentData>(
  path: FirestorePath,
  confirmationTimeoutMs?: number,
) => {
  const { user } = useAuth();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const ownerUid = user?.uid || '';
  const online = useBrowserConnection();
  const pathKey = useMemo(() => ownerUid ? buildPath(path).join('/') : '', [ownerUid, path]);
  type DocumentResult = {
    pathKey: string;
    ownerUid: string;
    data: T | null;
    loading: boolean;
    error: Error | null;
    hasSnapshot: boolean;
    pendingWrites?: boolean;
    confirmedRevision?: number;
  };
  const [result, setResult] = useState<DocumentResult>(() => {
    const cached = getCachedDocument(ownerUid, pathKey);
    return { pathKey, ownerUid, data: cached?.data as T | null ?? null, loading: Boolean(pathKey) && (cached === null || (confirmationTimeoutMs !== undefined && !cached.data)), error: null, hasSnapshot: cached !== null };
  });

  useEffect(() => {
    let active = true;
    const segments = buildPath(path);
    if (!ownerUid || segments.length < 2) {
      setResult({ pathKey, ownerUid, data: null, loading: false, error: null, hasSnapshot: false });
      return () => {
        active = false;
      };
    }

    const cached = getCachedDocument(ownerUid, pathKey);
    setResult((current) => current.pathKey === pathKey && current.ownerUid === ownerUid
      ? { ...current, loading: !current.hasSnapshot || (confirmationTimeoutMs !== undefined && !current.data), error: null, confirmedRevision: undefined }
      : { pathKey, ownerUid, data: cached?.data as T | null ?? null, loading: cached === null || (confirmationTimeoutMs !== undefined && !cached.data), error: null, hasSnapshot: cached !== null });
    let needsRetry = false;
    const reconnect = () => { if (needsRetry) refresh(); };
    const timeout = confirmationTimeoutMs === undefined ? undefined : window.setTimeout(() => {
      needsRetry = true;
      setResult((current) => ({ ...current, loading: false, error: DOCUMENT_SYNC_TIMEOUT_ERROR }));
    }, confirmationTimeoutMs);
    const stopReconnect = confirmationTimeoutMs === undefined ? undefined : onFirestoreConnectionResume(reconnect);

    const ref = doc(db, ...(segments as [string, ...string[]]));
    const unsubscribe = onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!active) return;
        if (snapshot.metadata.fromCache) {
          setResult((current) => current.confirmedRevision === undefined ? current : {
            ...current, confirmedRevision: undefined,
          });
          return;
        }
        window.clearTimeout(timeout);
        needsRetry = false;
        const data = snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as unknown as T) : null;
        if (!snapshot.metadata.hasPendingWrites) rememberDocument(ownerUid, pathKey, data);
        setResult({
          pathKey,
          ownerUid,
          data,
          loading: false,
          error: null,
          hasSnapshot: true,
          pendingWrites: snapshot.metadata.hasPendingWrites,
          confirmedRevision: snapshot.metadata.hasPendingWrites ? undefined : revision,
        });
      },
      (err) => {
        if (!active) return;
        const denied = err.code === 'permission-denied' || err.code === 'unauthenticated';
        window.clearTimeout(timeout);
        needsRetry = !denied;
        if (denied) forgetDocument(ownerUid, pathKey);
        setResult((current) => ({
          pathKey,
          ownerUid,
          data: denied ? null : current.pathKey === pathKey && current.ownerUid === ownerUid ? current.data : cached?.data as T | null ?? null,
          loading: false,
          error: err,
          hasSnapshot: !denied && (current.pathKey === pathKey && current.ownerUid === ownerUid ? current.hasSnapshot : cached !== null),
        }));
      }
    );

    return () => {
      active = false;
      window.clearTimeout(timeout);
      stopReconnect?.();
      unsubscribe();
    };
  }, [pathKey, ownerUid, revision, confirmationTimeoutMs, refresh]);

  const isCurrentPath = result.pathKey === pathKey && result.ownerUid === ownerUid;
  const currentCache = !isCurrentPath ? getCachedDocument(ownerUid, pathKey) : null;
  const waiting = isCurrentPath ? result.loading : Boolean(pathKey && (currentCache === null || (confirmationTimeoutMs !== undefined && !currentCache.data)));
  return {
    data: isCurrentPath ? result.data : currentCache?.data as T | null ?? null,
    hasSnapshot: isCurrentPath ? result.hasSnapshot : currentCache !== null,
    timedOut: isCurrentPath && result.error === DOCUMENT_SYNC_TIMEOUT_ERROR,
    serverConfirmed: online && isCurrentPath && result.confirmedRevision === revision,
    pendingWrites: isCurrentPath && Boolean(result.pendingWrites),
    loading: waiting && online,
    online,
    error: (isCurrentPath ? result.error : null) || (waiting && !online ? OFFLINE_ERROR : null),
    refresh,
  };
};

const DEFAULT_USER_ID_KEY = 'mh-web-user-id';

export const useUserScope = () => {
  const { user, role } = useAuth();
  const [adminSelection, setAdminSelection] = useState<{ ownerUid: string; userId: string } | null>(null);
  const ownerUid = role === 'admin' ? user?.uid || '' : '';
  const storageKey = ownerUid ? `${DEFAULT_USER_ID_KEY}:v2:${ownerUid}` : '';
  const selectedAdminUser = adminSelection && adminSelection.ownerUid === ownerUid ? adminSelection.userId : '';
  // The signed-in user's scope is already known during client navigation.
  // Derive it directly so pages can read their cached lists on the first render.
  const userId = role === 'admin' ? selectedAdminUser : user?.uid || '';

  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = window.localStorage.getItem(storageKey) || '';
      setAdminSelection((current) => current?.ownerUid === ownerUid ? current : { ownerUid, userId: saved });
    } catch { /* The filter remains available in the current tab. */ }
  }, [ownerUid, storageKey]);

  useEffect(() => {
    if (!storageKey) return;
    const syncScope = (event: Event) => {
      const selection = (event as CustomEvent<{ ownerUid: string; userId: string }>).detail;
      if (selection?.ownerUid === ownerUid) setAdminSelection(selection);
    };
    const syncStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        setAdminSelection({ ownerUid, userId: event.newValue || '' });
      }
    };
    window.addEventListener(USER_SCOPE_CHANGED_EVENT, syncScope);
    window.addEventListener('storage', syncStorage);
    return () => {
      window.removeEventListener(USER_SCOPE_CHANGED_EVENT, syncScope);
      window.removeEventListener('storage', syncStorage);
    };
  }, [ownerUid, storageKey]);

  const updateUserId = useCallback(
    (nextId: string) => {
      if (!storageKey) return;
      const selection = { ownerUid, userId: nextId };
      setAdminSelection(selection);
      try {
        if (nextId) window.localStorage.setItem(storageKey, nextId);
        else window.localStorage.removeItem(storageKey);
      } catch { /* The selection can still be shared within the current tab. */ }
      window.dispatchEvent(new CustomEvent(USER_SCOPE_CHANGED_EVENT, { detail: selection }));
    },
    [ownerUid, storageKey]
  );

  return { userId, setUserId: updateUserId };
};

export const firestoreHelpers = {
  orderBy,
  limit,
  where,
};
