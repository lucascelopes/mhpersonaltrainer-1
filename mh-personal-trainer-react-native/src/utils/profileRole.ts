type PersonalProfileKind = 'aluno' | 'personal' | 'legacy';

const studentFields = [
  'objetivoNoApp', 'expericencia', 'experiencia', 'equipamento', 'tempoPorSessao',
  'diasDeTreino', 'limitacao', 'peso', 'altura', 'nivelDeAtividade',
];

const professionalFields = [
  'codigoPersonalRef', 'codigoPersonalTexto', 'cref', 'bio', 'especializacao',
  'servicos', 'horarioAtendimento', 'stripeAccountId', 'stripeAtivo', 'chavePixDoPersonal', 'alunos',
];

const hasProfileValue = (value: unknown) => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null && value !== false;
};

export function classifyPersonalProfile(data: Record<string, unknown>): PersonalProfileKind {
  const type = typeof data.accountType === 'string' ? data.accountType.trim().toLowerCase() : '';
  if (type === 'aluno' || data.personalAccountId || data.personalAccount || data.nameDoSeuPersonal) return 'aluno';
  if (type === 'personal') return 'personal';

  if (studentFields.some((field) => hasProfileValue(data[field])) &&
      !professionalFields.some((field) => hasProfileValue(data[field]))) {
    return 'aluno';
  }

  return data.professorAccount === true || data.professorAccount === 'true' || data.professorAccount === 1
    ? 'personal'
    : 'legacy';
}


export const isEnabledProfileFlag = (value: unknown) =>
  value === true || value === 'true' || value === 1;

export type DirectoryProfileRole = 'admin' | 'academy' | 'personal' | 'aluno';

export const directoryProfileLabels: Record<DirectoryProfileRole, string> = {
  admin: 'Administrador',
  academy: 'Academia',
  personal: 'Personal',
  aluno: 'Aluno',
};

export function getDirectoryProfileRole(data: Record<string, unknown>): DirectoryProfileRole {
  const accountType = String(data.accountType ?? '').trim().toLowerCase();
  if (isEnabledProfileFlag(data.admin) || accountType === 'admin') return 'admin';
  if (isEnabledProfileFlag(data.academyAccount) || accountType === 'academy' || accountType === 'academia') {
    return 'academy';
  }
  return classifyPersonalProfile(data) === 'personal' ? 'personal' : 'aluno';
}

export const isStudentDirectoryProfile = (data: Record<string, unknown>): boolean =>
  getDirectoryProfileRole(data) === 'aluno';
