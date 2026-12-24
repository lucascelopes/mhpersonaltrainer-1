import type { EvaluationStatus, EvaluationType } from './types/evaluation';

export const isEvaluationType = (value: string | null): value is EvaluationType =>
  value === 'online' || value === 'postural' || value === 'personalizada' || value === 'fisica';

const statuses = new Set<EvaluationStatus>([
  'pendente', 'agendada', 'em_andamento', 'concluida', 'cancelada', 'nao_realizada',
]);

interface EvaluationStatusFields {
  status?: unknown;
  naoRealizada?: unknown;
  nao_realizada?: unknown;
  terminou?: unknown;
  feita?: unknown;
  concluida?: unknown;
  confirmadoEm?: unknown;
  respondidoEm?: unknown;
  prazoResposta?: unknown;
  dataLimite?: unknown;
  respostas?: unknown;
}

export function getEvaluationDate(value: unknown): Date | null {
  const timestamp = value as { toDate?: () => Date } | null;
  const date = typeof timestamp?.toDate === 'function' ? timestamp.toDate()
    : value instanceof Date ? value
    : typeof value === 'string' || typeof value === 'number' ? new Date(value)
    : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

export function hasEvaluationAnswer(value: unknown): boolean {
  return typeof value === 'string' ? value.trim().length > 0
    : typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

export function resolveEvaluationStatus(
  type: EvaluationType,
  record: EvaluationStatusFields,
  now = Date.now(),
): EvaluationStatus {
  const normalized = String(record.status ?? '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_') as EvaluationStatus;
  const status = statuses.has(normalized) ? normalized
    : record.naoRealizada === true || record.nao_realizada === true ? 'nao_realizada'
    : record.confirmadoEm || record.feita === true || record.concluida === true ? 'concluida'
    : type === 'personalizada' && (record.respondidoEm || record.terminou === true) ? 'em_andamento'
    : record.terminou === true ? 'concluida'
    : 'pendente';

  if (type !== 'personalizada' || status === 'concluida' || status === 'cancelada' || status === 'nao_realizada') {
    return status;
  }
  const deadline = getEvaluationDate(record.prazoResposta) ?? getEvaluationDate(record.dataLimite);
  const hasAnswers = Array.isArray(record.respostas) && record.respostas.some((item) => hasEvaluationAnswer(item?.resposta));
  return deadline && deadline.getTime() < now && !record.respondidoEm && !hasAnswers ? 'nao_realizada' : status;
}
