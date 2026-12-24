import {
  getDocsFromServer,
  limit,
  query,
  startAfter,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';

export async function readFirestorePages(
  base: Query,
  pageSize: number,
  options: { isCurrent?: () => boolean; onPage?: (page: QuerySnapshot) => void } = {},
) {
  const documents: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | undefined;

  while (!options.isCurrent || options.isCurrent()) {
    const page = await getDocsFromServer(cursor
      ? query(base, startAfter(cursor), limit(pageSize))
      : query(base, limit(pageSize)));
    if (options.isCurrent && !options.isCurrent()) break;
    options.onPage?.(page);
    documents.push(...page.docs);
    if (page.size < pageSize) break;
    cursor = page.docs[page.size - 1];
  }

  return documents;
}
