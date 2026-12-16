import { getFunctions, httpsCallable } from 'firebase/functions';
import { getFirebaseApp } from './firebase';

export async function claimPersonalInvite(code: string): Promise<void> {
  const call = httpsCallable<{ code: string }, { linked: boolean }>(
    getFunctions(getFirebaseApp(), 'southamerica-east1'),
    'claimPersonalInvite'
  );
  const result = await call({ code: code.trim() });
  if (!result.data?.linked) throw new Error('Não foi possível vincular este personal.');
}

export async function listPersonalStudents(): Promise<any[]> {
  const call = httpsCallable<void, any[]>(getFunctions(getFirebaseApp(), 'southamerica-east1'), 'listPersonalStudents');
  const result = await call();
  return Array.isArray(result.data) ? result.data : [];
}

export async function setPersonalStudentStatus(studentId: string, active: boolean): Promise<void> {
  const call = httpsCallable<{ studentId: string; active: boolean }, { updated: boolean }>(
    getFunctions(getFirebaseApp(), 'southamerica-east1'),
    'setPersonalStudentStatus'
  );
  const result = await call({ studentId, active });
  if (!result.data?.updated) throw new Error('Não foi possível atualizar o status do aluno.');
}

export async function ensurePersonalIdentity(): Promise<{ code: number }> {
  const call = httpsCallable<void, { isPersonal: boolean; code: number }>(
    getFunctions(getFirebaseApp(), 'southamerica-east1'),
    'ensurePersonalIdentity'
  );
  const result = await call();
  if (!result.data?.isPersonal || !result.data.code) throw new Error('Conta profissional não encontrada.');
  return { code: result.data.code };
}
