import { classifyPersonalProfile } from './profileRole';

export type AdminDirectoryRole = 'admin' | 'academy' | 'personal' | 'aluno';

export type DirectoryAccount = {
  accountType?: string;
  admin?: boolean | string | number;
  academyAccount?: boolean | string | number;
  professorAccount?: boolean | string | number;
  personalAccountId?: string;
  personalAccount?: unknown;
  nameDoSeuPersonal?: string;
};

const enabled = (value: unknown) => value === true || value === 'true' || value === 1;

// Directory labels follow the stored role and the same student-link precedence as the portal profile.
export function getAdminDirectoryRole(account: DirectoryAccount): AdminDirectoryRole {
  const accountType = typeof account.accountType === 'string' ? account.accountType.trim().toLowerCase() : '';
  if (enabled(account.admin) || accountType === 'admin') return 'admin';
  if (enabled(account.academyAccount) || accountType === 'academy' || accountType === 'academia') return 'academy';

  return classifyPersonalProfile(account) === 'personal' ? 'personal' : 'aluno';
}

export const normalizeDirectorySearch = (value: string) =>
  value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
