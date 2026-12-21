import {
  collection,
  collectionGroup,
  getDocsFromServer,
  limit,
  query,
  startAfter,
  where,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

function codeVariants(code: string | number): (string | number)[] {
  const value = String(code);
  const numeric = Number(value);
  // The access rules compare the exact string form of the registered code.
  return Number.isFinite(numeric) && String(numeric) === value ? [value, numeric] : [value];
}

async function readPages(base: Query, pageSize: number, isCurrent: () => boolean) {
  const documents: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | undefined;

  while (isCurrent()) {
    const page = await getDocsFromServer(cursor
      ? query(base, startAfter(cursor), limit(pageSize))
      : query(base, limit(pageSize)));
    documents.push(...page.docs);
    if (page.size < pageSize) break;
    cursor = page.docs[page.size - 1];
  }

  return documents;
}

export async function fetchAcademyRoster(db: Firestore, code: string | number, isCurrent: () => boolean) {
  const users = collection(db, 'users');
  const groups = await Promise.all(codeVariants(code).map((value) =>
    readPages(query(users, where('codigoAcademia', '==', value)), 300, isCurrent)
  ));
  return groups.flat();
}

export async function fetchAcademyInvoiceRecords(db: Firestore, code: string | number, isCurrent: () => boolean) {
  const invoices = collectionGroup(db, 'pagamentos');
  const groups = await Promise.all(codeVariants(code).map((value) =>
    readPages(query(invoices, where('academyCode', '==', value)), 100, isCurrent)
  ));
  return groups.flat();
}
