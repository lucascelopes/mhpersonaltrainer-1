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
  if (enabled(account.admin)) return 'admin';
  if (enabled(account.academyAccount)) return 'academy';

  const type = typeof account.accountType === 'string' ? account.accountType.trim().toLowerCase() : '';
  if (type === 'aluno' || account.personalAccountId || account.personalAccount || account.nameDoSeuPersonal) {
    return 'aluno';
  }
  return type === 'personal' || enabled(account.professorAccount) ? 'personal' : 'aluno';
}

export const normalizeDirectorySearch = (value: string) =>
  value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
