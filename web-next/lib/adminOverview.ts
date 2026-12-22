import { getAdminDirectoryRole, type AdminDirectoryRole, type DirectoryAccount } from './adminDirectoryRole';

export type AdminDirectoryRow = DirectoryAccount & {
  id: string;
  displayName?: string;
  display_name?: string;
  email?: string;
  created_time?: unknown;
  createdTime?: unknown;
};

type RecentAccount = {
  id: string;
  name: string;
  email: string;
  role: AdminDirectoryRole;
  createdAt: Date;
};

export function readDirectoryDate(value: unknown): Date | undefined {
  const date = value instanceof Date ? value
    : typeof value === 'string' ? new Date(value)
    : value && typeof (value as { toDate?: unknown }).toDate === 'function'
      ? (value as { toDate(): Date }).toDate() : undefined;
  return date instanceof Date && Number.isFinite(date.getTime()) ? date : undefined;
}

export function summarizeAdminDirectory(rows: readonly AdminDirectoryRow[], now = new Date()) {
  const totals = { admin: 0, academy: 0, personal: 0, aluno: 0 };
  const month = { admin: 0, academy: 0, personal: 0, aluno: 0 };
  const recentUsers: RecentAccount[] = [];
  const start7 = new Date(now);
  const start30 = new Date(now);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  start7.setDate(start7.getDate() - 7);
  start30.setDate(start30.getDate() - 30);
  let count7 = 0;
  let count30 = 0;
  let monthTotal = 0;

  for (const row of rows) {
    const role = getAdminDirectoryRole(row);
    totals[role] += 1;
    const createdAt = readDirectoryDate(row.created_time) || readDirectoryDate(row.createdTime);
    if (!createdAt || createdAt > now) continue;
    if (createdAt >= start7) count7 += 1;
    if (createdAt >= start30) count30 += 1;
    if (createdAt >= monthStart) {
      month[role] += 1;
      monthTotal += 1;
    }
    recentUsers.push({
      id: row.id, name: row.displayName || row.display_name || 'Usuário',
      email: row.email || '', role, createdAt,
    });
  }

  recentUsers.sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  return {
    totalUsers: rows.length,
    totalAdmins: totals.admin,
    totalPersonals: totals.personal,
    totalAcademies: totals.academy,
    totalAlunos: totals.aluno,
    recentUsers: recentUsers.slice(0, 10),
    signupCounts: { count7, count30 },
    monthSignups: {
      total: monthTotal, personals: month.personal, alunos: month.aluno,
      academias: month.academy, admins: month.admin,
    },
  };
}

export type AdminOverview = ReturnType<typeof summarizeAdminDirectory>;
