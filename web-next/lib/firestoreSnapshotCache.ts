import { queryEqual, type DocumentData, type Query } from 'firebase/firestore';

const MAX_COLLECTIONS = 60;
const MAX_DOCUMENTS = 100;

type CollectionEntry = { ownerUid: string; query: Query<DocumentData>; data: DocumentData[] };
type DocumentEntry = { ownerUid: string; path: string; data: DocumentData | null };

const collections: CollectionEntry[] = [];
const documents: DocumentEntry[] = [];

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

export function clearFirestoreSnapshotCache(): void {
  collections.length = 0;
  documents.length = 0;
}
