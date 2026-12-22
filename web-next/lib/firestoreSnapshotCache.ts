import { Timestamp, queryEqual, type DocumentData, type Query } from 'firebase/firestore';

import { supportStatus } from './supportTickets';

const MAX_COLLECTIONS = 60;
const MAX_DOCUMENTS = 100;
const STORAGE_KEY = 'mhpersonal:firestore-lists:v1';
const DOCUMENT_FILTER_KEY = 'mhpersonal:document-filter:v1';
const MAX_STORED_LISTS = 12;
const MAX_STORED_CHARS = 750_000;
const MAX_AGE_MS = 30 * 60 * 1000;

type CollectionEntry = { ownerUid: string; query: Query<DocumentData>; data: DocumentData[] };
type DocumentEntry = { ownerUid: string; path: string; data: DocumentData | null };

const collections: CollectionEntry[] = [];
const documents: DocumentEntry[] = [];
type StoredCollection = { ownerUid: string; path: string; savedAt: number; data: DocumentData[] };

const paymentLedgerPath = /^users\/[^/]+\/pagamentos$/;
const ownSupportHistoryPath = /^supporte:own:(userId|userRef|uid)$/;
const documentLibraryPath = /^users\/[^/]+\/arquivos$/;
const versionedCanonicalId = /^users\/[^/]+\/(arquivos|avaliacaoOnline|avaliacaoPostural|avaliacaoPersonalizada|avaliacoesFisicas|feedback)$/;
export const usesCanonicalCollectionId = (path: string) =>
  path === 'users' || path === 'supporte' || path === 'agendamento_mh_agendamento' || versionedCanonicalId.test(path) || /^users\/[^/]+\/createTreinos$/.test(path);
const storedPath = (path: string) => versionedCanonicalId.test(path) || paymentLedgerPath.test(path) ? `${path}:v2` : path;
const canPersistPath = (path: string) => ownSupportHistoryPath.test(path) ||
  /^users\/[^/]+\/(arquivos:v2|avaliacaoOnline:v2|avaliacaoPostural:v2|avaliacaoPersonalizada:v2|avaliacoesFisicas:v2|createTreinos|pagamentos:v2|feedback:v2|notificationReads)$/.test(path);

const reviveFirestoreValue = (key: string, value: unknown) => {
  if (value && typeof value === 'object' && 'seconds' in value && 'nanoseconds' in value &&
      typeof value.seconds === 'number' && typeof value.nanoseconds === 'number') {
    return new Timestamp(value.seconds, value.nanoseconds);
  }
  if (typeof value === 'string' && ['date', 'data', 'createdAt', 'updatedAt'].includes(key)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return value;
};

const readStoredCollections = (): StoredCollection[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw, reviveFirestoreValue) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is StoredCollection =>
      Boolean(entry && typeof entry === 'object' && typeof entry.ownerUid === 'string' &&
        typeof entry.path === 'string' && canPersistPath(entry.path) &&
        typeof entry.savedAt === 'number' && entry.savedAt <= Date.now() &&
        Date.now() - entry.savedAt < MAX_AGE_MS && Array.isArray(entry.data) &&
        entry.data.every((item: unknown) => item && typeof item === 'object' && 'id' in item && typeof item.id === 'string'))
    );
  } catch {
    return [];
  }
};

const writeStoredCollections = (stored: StoredCollection[]) => {
  if (typeof window === 'undefined') return;
  try {
    const retained: StoredCollection[] = [];
    for (const entry of stored.slice(-MAX_STORED_LISTS).reverse()) {
      const candidate = [entry, ...retained];
      if (JSON.stringify(candidate).length <= MAX_STORED_CHARS) retained.unshift(entry);
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(retained));
  } catch {
    // The in-memory snapshot remains available when browser storage is full.
  }
};

export function getPersistedCollection(ownerUid: string, path: string): DocumentData[] | null {
  const key = storedPath(path);
  if (!ownerUid || !canPersistPath(key)) return null;
  return readStoredCollections().find((entry) => entry.ownerUid === ownerUid && entry.path === key)?.data || null;
}

export function rememberPersistedCollection(ownerUid: string, path: string, data: DocumentData[]): void {
  const key = storedPath(path);
  if (!ownerUid || !canPersistPath(key)) return;
  const previous = readStoredCollections().filter((entry) => entry.ownerUid === ownerUid && entry.path !== key);
  // The library only needs these fields to render a card before the server responds.
  const rows = documentLibraryPath.test(path)
    ? data.map(({ id, titulo, nome, createdAt, data: date }) => ({ id, titulo, nome, createdAt, data: date }))
    : paymentLedgerPath.test(path) ? data.map(({
      id, descricao, valorDaCombranca, valor, Pago, pago, stripeStatus, status,
      todoDiaDoMes, diaDoPagamento, datas, createdAt, data: date,
    }) => ({
      id, descricao, valorDaCombranca, valor, Pago, pago, stripeStatus, status,
      todoDiaDoMes, diaDoPagamento, datas, createdAt, data: date,
    })) : ownSupportHistoryPath.test(path) ? data.map((row) => ({
      id: row.id,
      titulo: row.titulo,
      priority: row.priority,
      priorityLevel: row.priorityLevel,
      status: supportStatus({ status: row.status, resposta: row.resposta }),
      destino: row.destino,
      data: row.data,
      d: row.d,
      createdAt: row.createdAt,
    })) : data;
  writeStoredCollections([...previous, { ownerUid, path: key, savedAt: Date.now(), data: rows }]);
}

export function forgetPersistedCollection(ownerUid: string, path: string): void {
  const key = storedPath(path);
  if (!ownerUid || !canPersistPath(key)) return;
  writeStoredCollections(readStoredCollections().filter((entry) => entry.ownerUid !== ownerUid || entry.path !== key));
}

export function getCachedCollection(ownerUid: string, query: Query<DocumentData>): DocumentData[] | null {
  return collections.find((entry) => entry.ownerUid === ownerUid && queryEqual(entry.query, query))?.data || null;
}

export function rememberCollection(ownerUid: string, query: Query<DocumentData>, data: DocumentData[]): void {
  const index = collections.findIndex((entry) => entry.ownerUid === ownerUid && queryEqual(entry.query, query));
  if (index >= 0) collections.splice(index, 1);
  collections.push({ ownerUid, query, data });
  if (collections.length > MAX_COLLECTIONS) collections.shift();
}

export function forgetCollection(ownerUid: string, query: Query<DocumentData>): void {
  const index = collections.findIndex((entry) => entry.ownerUid === ownerUid && queryEqual(entry.query, query));
  if (index >= 0) collections.splice(index, 1);
}

export function getCachedDocument(ownerUid: string, path: string): { data: DocumentData | null } | null {
  const entry = documents.find((item) => item.ownerUid === ownerUid && item.path === path);
  return entry ? { data: entry.data } : null;
}

export function rememberDocument(ownerUid: string, path: string, data: DocumentData | null): void {
  const index = documents.findIndex((entry) => entry.ownerUid === ownerUid && entry.path === path);
  if (index >= 0) documents.splice(index, 1);
  documents.push({ ownerUid, path, data });
  if (documents.length > MAX_DOCUMENTS) documents.shift();
}

export function forgetDocument(ownerUid: string, path: string): void {
  const index = documents.findIndex((entry) => entry.ownerUid === ownerUid && entry.path === path);
  if (index >= 0) documents.splice(index, 1);
}

export function getDocumentLibraryFilter(ownerUid: string, userId: string): string {
  if (!ownerUid || !userId || typeof window === 'undefined') return '';
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(DOCUMENT_FILTER_KEY) || 'null');
    return stored?.ownerUid === ownerUid && stored.userId === userId && typeof stored.value === 'string'
      ? stored.value.slice(0, 120) : '';
  } catch {
    return '';
  }
}

export function rememberDocumentLibraryFilter(ownerUid: string, userId: string, value: string): void {
  if (!ownerUid || !userId || typeof window === 'undefined') return;
  try {
    if (value) window.sessionStorage.setItem(DOCUMENT_FILTER_KEY, JSON.stringify({ ownerUid, userId, value }));
    else if (getDocumentLibraryFilter(ownerUid, userId)) window.sessionStorage.removeItem(DOCUMENT_FILTER_KEY);
  } catch { /* The current view still has the filter. */ }
}

export function clearFirestoreSnapshotCache(): void {
  collections.length = 0;
  documents.length = 0;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(DOCUMENT_FILTER_KEY);
  } catch { /* Storage may be unavailable. */ }
}
