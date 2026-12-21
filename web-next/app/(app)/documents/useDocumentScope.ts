'use client';

import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useUserScope } from '@/lib/firestoreHooks';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';

export function useDocumentScope() {
  const { role, user } = useAuth();
  const { userId: adminScope, setUserId: setAdminScope } = useUserScope();
  const params = useSearchParams();
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const isStudent = role === 'aluno';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '', true);
  const requestedId = params.get('studentId')?.trim();
  const linkedStudent = roster.students.find((student) => (student.uid || student.id) === requestedId);
  const adminTarget = isAdmin && requestedId && !requestedId.includes('/') ? requestedId : '';
  const storedAdminScope = adminScope.trim();
  const adminUserId = requestedId === undefined && !storedAdminScope.includes('/') ? storedAdminScope : adminTarget;
  const userId = isPersonal ? linkedStudent?.uid || linkedStudent?.id || ''
    : isAdmin ? adminUserId
    : user?.uid || '';
  const scopeQuery = (isPersonal || isAdmin) && userId ? `?studentId=${encodeURIComponent(userId)}` : '';

  return { userId, user, role, isPersonal, isAdmin, isStudent, roster, linkedStudent, scopeQuery, adminTarget, setAdminScope };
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
