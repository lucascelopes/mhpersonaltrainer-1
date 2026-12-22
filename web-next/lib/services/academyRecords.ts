import {
  collection,
  collectionGroup,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';
import { readFirestorePages } from './firestorePages';

function codeVariants(code: string | number): (string | number)[] {
  const value = String(code);
  const numeric = Number(value);
  // The access rules compare the exact string form of the registered code.
  return Number.isFinite(numeric) && String(numeric) === value ? [value, numeric] : [value];
}

export async function fetchAcademyRoster(db: Firestore, code: string | number, isCurrent: () => boolean) {
  const users = collection(db, 'users');
  const groups = await Promise.all(codeVariants(code).map((value) =>
    readFirestorePages(query(users, where('codigoAcademia', '==', value)), 300, { isCurrent })
  ));
  return groups.flat();
}

export async function fetchAcademyInvoiceRecords(db: Firestore, code: string | number, isCurrent: () => boolean) {
  const invoices = collectionGroup(db, 'pagamentos');
  const groups = await Promise.all(codeVariants(code).map((value) =>
    readFirestorePages(query(invoices, where('academyCode', '==', value)), 100, { isCurrent })
  ));
  return groups.flat();
}
