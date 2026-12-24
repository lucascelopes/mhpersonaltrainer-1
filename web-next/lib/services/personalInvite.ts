import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { getAuth } from 'firebase/auth';
import { getFirebaseApp } from './firebase';
import type { PersonalProfile } from './firestoreService';

type InvitePreview = {
  displayName: string;
  specialization: string;
  code: string;
  alreadyLinked?: boolean;
  inviteVersion?: string;
};

declare global {
  interface Window {
    __mhInviteFunctionsEmulatorConnected?: boolean;
  }
}

const inviteFunctions = () => {
  const functions = getFunctions(getFirebaseApp(), 'southamerica-east1');
  if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development' &&
      process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === 'true' &&
      !window.__mhInviteFunctionsEmulatorConnected) {
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    window.__mhInviteFunctionsEmulatorConnected = true;
  }
  return functions;
};

export function parsePersonalInviteCode(value?: string | null): number | null {
  const normalized = value?.trim() ?? '';
  if (!/^\d{1,10}$/.test(normalized)) return null;
  const code = Number(normalized);
  return code > 0 ? code : null;
}

export function getPendingPersonalInviteHref(
  account?: { codigoPersonal?: number | string; personalAccountId?: string } | null,
): string | null {
  const code = parsePersonalInviteCode(String(account?.codigoPersonal ?? ''));
  return !account?.personalAccountId && code !== null ? `/invite?code=${code}` : null;
}

export type PersonalInviteSetupIssue = { message: string; retryable: boolean };

export function personalInviteSetupIssue(error: unknown): PersonalInviteSetupIssue {
  const failure = error && typeof error === 'object' ? error as { code?: string; details?: { reason?: string } } : null;
  const reason = failure?.details?.reason;
  if (reason === 'invite-code-conflict') {
    return { message: 'Seu código de convite aparece em outro cadastro. Fale com o suporte para regularizar o código.', retryable: false };
  }
  if (reason === 'personal-suspended') {
    return { message: 'Sua conta de personal está suspensa. Fale com o suporte para verificar o acesso.', retryable: false };
  }
  if (reason === 'personal-profile-missing' || failure?.code === 'functions/permission-denied') {
    return { message: 'O Firebase não confirmou o perfil profissional deste cadastro. Fale com o suporte.', retryable: false };
  }
  return { message: 'Não foi possível preparar o convite. Tente novamente.', retryable: true };
}

export const inviteErrorMessage = (error: unknown) => {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  if (code === 'functions/permission-denied') return 'Este convite é exclusivo para contas de aluno.';
  if (code === 'functions/not-found') return 'Personal não encontrado.';
  if (code === 'functions/resource-exhausted') return 'Este personal atingiu o limite de alunos do plano gratuito.';
  if (code === 'functions/already-exists') return 'Este e-mail já possui uma conta. Entre para continuar.';
  if (code === 'functions/unavailable' || code === 'functions/deadline-exceeded') {
    return 'Não foi possível conectar ao serviço de convites. Tente novamente.';
  }
  if (code === 'functions/invalid-argument' || code === 'functions/failed-precondition') {
    return error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Convite inválido.';
  }
  return 'Não foi possível concluir o convite. Tente novamente.';
};

export async function previewPersonalInvite(code: string): Promise<InvitePreview> {
  const call = httpsCallable<{ code: string }, InvitePreview>(inviteFunctions(), 'previewPersonalInvite');
  const result = await call({ code });
  return result.data;
}

export async function registerStudentWithInvite(input: {
  code: string;
  name: string;
  email: string;
  password: string;
  inviteVersion?: string;
}): Promise<void> {
  const call = httpsCallable<typeof input, { created: boolean }>(inviteFunctions(), 'registerStudentWithInvite');
  const result = await call(input);
  if (!result.data?.created) throw new Error('Invite registration did not complete.');
}

export async function claimPersonalInvite(code: string, inviteVersion?: string): Promise<void> {
  const call = httpsCallable<{ code: string; inviteVersion?: string }, { linked: boolean }>(inviteFunctions(), 'claimPersonalInvite');
  const result = await call({ code, ...(inviteVersion ? { inviteVersion } : {}) });
  if (!result.data?.linked) throw new Error('Invite link did not complete.');
}


export async function listPersonalStudents(): Promise<any[]> {
  const call = httpsCallable<void, any[]>(inviteFunctions(), 'listPersonalStudents');
  const result = await call();
  return Array.isArray(result.data) ? result.data : [];
}

export async function setPersonalStudentStatus(studentId: string, active: boolean): Promise<void> {
  const call = httpsCallable<{ studentId: string; active: boolean }, { updated: boolean }>(
    inviteFunctions(),
    'setPersonalStudentStatus'
  );
  const result = await call({ studentId, active });
  if (!result.data?.updated) throw new Error('Não foi possível atualizar o status do aluno.');
}

const pendingPersonalIdentities = new Map<string, Promise<{ code: number }>>();

export function ensurePersonalIdentity(): Promise<{ code: number }> {
  const uid = getAuth(getFirebaseApp()).currentUser?.uid;
  const pending = uid ? pendingPersonalIdentities.get(uid) : undefined;
  if (pending) return pending;

  const call = httpsCallable<void, { isPersonal: boolean; code: number }>(inviteFunctions(), 'ensurePersonalIdentity');
  const request = call().then(({ data }) => {
    const code = parsePersonalInviteCode(String(data?.code ?? ''));
    if (!data?.isPersonal || code === null) throw new Error('Conta profissional não encontrada.');
    return { code };
  }).finally(() => {
    if (uid) pendingPersonalIdentities.delete(uid);
  });
  if (uid) pendingPersonalIdentities.set(uid, request);
  return request;
}

export async function listAgendaFitProfessionals(): Promise<PersonalProfile[]> {
  const call = httpsCallable<void, PersonalProfile[]>(inviteFunctions(), 'listAgendaFitProfessionals');
  return (await call()).data;
}
