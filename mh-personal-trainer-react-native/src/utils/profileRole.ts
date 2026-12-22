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

export function isStudentDirectoryProfile(data: Record<string, unknown>): boolean {
  const accountType = String(data.accountType ?? '').trim().toLowerCase();
  return !isEnabledProfileFlag(data.admin) &&
    !isEnabledProfileFlag(data.academyAccount) &&
    !['admin', 'academy', 'academia'].includes(accountType) &&
    classifyPersonalProfile(data) !== 'personal';
}
