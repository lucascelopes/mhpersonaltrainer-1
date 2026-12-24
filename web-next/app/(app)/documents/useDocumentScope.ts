'use client';

import { useSearchParams } from 'next/navigation';
import { collection } from 'firebase/firestore';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { useUserScope } from '@/lib/firestoreHooks';
import { forgetCollection, forgetPersistedCollection, getCachedCollection, getPersistedCollection } from '@/lib/firestoreSnapshotCache';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { readAdminStudentId } from '@/lib/adminStudentScope';

export function useDocumentScope() {
  const { role, user } = useAuth();
  const { userId: adminScope, setUserId: setAdminScope } = useUserScope();
  const params = useSearchParams();
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const isStudent = role === 'aluno';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '', true);
  const explicitId = params.get('studentId');
  const requestedId = readAdminStudentId(explicitId);
  const linkedStudent = roster.students.find((student) => (student.uid || student.id) === requestedId);
  const adminTarget = isAdmin ? requestedId : '';
  const adminUserId = explicitId === null ? readAdminStudentId(adminScope) : adminTarget;
  const userId = isPersonal ? linkedStudent?.uid || linkedStudent?.id || ''
    : isAdmin ? adminUserId
    : user?.uid || '';
  const scopeQuery = (isPersonal || isAdmin) && userId ? `?studentId=${encodeURIComponent(userId)}` : '';

  return { userId, user, role, isPersonal, isAdmin, isStudent, roster, linkedStudent, scopeQuery, adminTarget,
    hasAdminScope: isAdmin && explicitId !== null, setAdminScope };
}

export interface DocumentRow {
  id: string;
  titulo?: string;
  nome?: string;
  createdAt?: Date | string;
  data?: Date | string;
  url?: string;
  arquivos?: string;
  fotos?: string;
}

export function getDocumentTitle(row: DocumentRow): string {
  return [row.titulo, row.nome].find((value) => typeof value === 'string' && value.trim())?.trim()
    || 'Documento sem título';
}

export function getLibraryDocumentMetadata(ownerUid: string, userId: string, documentId: string) {
  const library = collection(db, 'users', userId, 'arquivos');
  const rows = getCachedCollection(ownerUid, library) ??
    getPersistedCollection(ownerUid, `users/${userId}/arquivos`);
  const row = rows?.find((item) => item.id === documentId) as DocumentRow | undefined;
  return row ? { title: getDocumentTitle(row), date: row.createdAt ?? row.data } : null;
}

export function forgetLibrarySnapshot(ownerUid: string, userId: string) {
  forgetCollection(ownerUid, collection(db, 'users', userId, 'arquivos'));
  forgetPersistedCollection(ownerUid, `users/${userId}/arquivos`);
}
