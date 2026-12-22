const studentFields = [
  'objetivoNoApp', 'expericencia', 'experiencia', 'equipamento', 'tempoPorSessao',
  'diasDeTreino', 'limitacao', 'peso', 'altura', 'nivelDeAtividade',
];

const professionalFields = [
  'codigoPersonalRef', 'codigoPersonalTexto', 'cref', 'bio', 'especializacao',
  'servicos', 'horarioAtendimento', 'stripeAccountId', 'stripeAtivo', 'chavePixDoPersonal', 'alunos',
];

const hasProfileValue = (value) => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null && value !== false;
};

function classifyPersonalProfile(data) {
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

const personalProfileFields = [
  'accountType', 'professorAccount', 'personalAccountId', 'personalAccount', 'nameDoSeuPersonal',
  ...studentFields,
  ...professionalFields,
];

module.exports = { classifyPersonalProfile, personalProfileFields };
