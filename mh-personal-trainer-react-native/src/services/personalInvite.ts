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
