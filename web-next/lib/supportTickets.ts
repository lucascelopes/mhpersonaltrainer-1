export const SUPPORT_SYNC_TIMEOUT_MS = 8000;

export type TicketPriority = 'baixa' | 'media' | 'alta' | 'critica';
export type TicketQueue = 'administrativo' | 'financeiro' | 'tecnico' | 'produto';
export type TicketStatus = 'aberto' | 'em_andamento' | 'respondido' | 'resolvido';

export type SupportTicketRow = {
  id: string;
  titulo?: string;
  texto?: string;
  categoria?: string;
  priority?: string;
  priorityLevel?: string;
  status?: string;
  resposta?: string;
  respostaEm?: unknown;
  destino?: string;
  data?: unknown;
  d?: unknown;
  createdAt?: unknown;
  userId?: string;
  uid?: string;
  user?: { id?: string } | null;
  criadoPorNome?: string;
  impacto?: string;
  contextoLink?: string;
  canalRetorno?: string;
};

export const SUPPORT_PRIORITY_LABELS: Record<TicketPriority, string> = {
  baixa: 'Baixa', media: 'Média', alta: 'Alta', critica: 'Crítica',
};

export const SUPPORT_STATUS_LABELS: Record<TicketStatus, string> = {
  aberto: 'Aberto', em_andamento: 'Em andamento', respondido: 'Respondido', resolvido: 'Resolvido',
};

export const SUPPORT_QUEUE_LABELS: Record<TicketQueue, string> = {
  administrativo: 'Administração', financeiro: 'Financeiro', tecnico: 'Técnico', produto: 'Produto',
};

export const normalizeSupportText = (value: unknown) =>
  String(value ?? '').trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function supportPriority(ticket: Pick<SupportTicketRow, 'priority' | 'priorityLevel'>): TicketPriority {
  const value = normalizeSupportText(ticket.priorityLevel || ticket.priority);
  return value === 'media' || value === 'alta' || value === 'critica' ? value : 'baixa';
}

export function supportStatus(ticket: Pick<SupportTicketRow, 'status' | 'resposta'>): TicketStatus {
  const value = normalizeSupportText(ticket.status);
  if (value === 'fechado' || value === 'resolvido') return 'resolvido';
  if (value === 'em_andamento' || value === 'em andamento' || value === 'andamento') return 'em_andamento';
  return value === 'respondido' || String(ticket.resposta || '').trim() ? 'respondido' : 'aberto';
}

export function supportQueue(value: unknown): TicketQueue {
  const queue = normalizeSupportText(value);
  return queue === 'financeiro' || queue === 'tecnico' || queue === 'produto' ? queue : 'administrativo';
}

export function supportDate(...values: unknown[]): Date | null {
  for (const value of values) {
    if (!value) continue;
    const timestamp = value as { toDate?: () => Date };
    const date = value instanceof Date ? value : typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(String(value));
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
}

export const supportProtocol = (id: string) => id.slice(0, 8).toUpperCase();
