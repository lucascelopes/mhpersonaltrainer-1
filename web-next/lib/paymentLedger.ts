import type { PaymentRecord } from './types/finance';
import { isPaymentPaid } from './paymentStatus';

export type PaymentRow = Parameters<typeof isPaymentPaid>[0] & {
  id: string;
  valorDaCombranca?: unknown;
  valor?: unknown;
  todoDiaDoMes?: unknown;
  diaDoPagamento?: unknown;
  descricao?: unknown;
  datas?: unknown;
  checkoutUrl?: unknown;
  checkout_url?: unknown;
  createdAt?: unknown;
  data?: unknown;
};

function amountInCents(value: unknown): number | null {
  let amount = value;
  if (typeof value === 'string') {
    const text = value.trim().replace(/^R\$\s*/i, '');
    if (!/^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(text)) return null;
    amount = Number(text.includes(',') ? text.replaceAll('.', '').replace(',', '.') : text);
  }
  if (typeof amount !== 'number' || amount < 0) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function readDate(value: unknown): Date | undefined {
  const date = value instanceof Date ? value
    : typeof value === 'object' && value && 'toDate' in value && typeof value.toDate === 'function' ? value.toDate()
    : typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;
  return date instanceof Date && Number.isFinite(date.getTime()) ? date : undefined;
}

function readDueDay(value: unknown): number | undefined {
  const day = typeof value === 'string' && /^\d{1,2}$/.test(value.trim()) ? Number(value) : value;
  return typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31 ? day : undefined;
}

export function normalizeLedgerPayment(row: PaymentRow): PaymentRecord {
  const cents = amountInCents(row.valorDaCombranca ?? row.valor);
  const dates = Array.isArray(row.datas)
    ? row.datas.map(readDate).filter((date): date is Date => date !== undefined)
    : [];
  const registeredAt = dates[0] ?? readDate(row.createdAt) ?? readDate(row.data);
  const checkout = row.checkoutUrl ?? row.checkout_url;
  return {
    id: row.id,
    valorDaCombranca: cents === null ? undefined : cents / 100,
    todoDiaDoMes: readDueDay(row.todoDiaDoMes) ?? readDueDay(row.diaDoPagamento),
    descricao: (typeof row.descricao === 'string' && row.descricao.trim()) || 'Cobrança',
    pago: isPaymentPaid(row),
    datas: registeredAt ? [registeredAt] : [],
    checkoutUrl: typeof checkout === 'string' ? checkout : undefined,
  };
}

export function summarizeLedgerPayments(payments: PaymentRecord[]) {
  let pendingCents = 0;
  let paidCents = 0;
  let hasInvalidAmount = false;
  for (const payment of payments) {
    const cents = amountInCents(payment.valorDaCombranca);
    if (cents === null) {
      hasInvalidAmount = true;
    } else if (payment.pago) {
      paidCents += cents;
    } else {
      pendingCents += cents;
    }
  }
  return {
    pending: Number.isSafeInteger(pendingCents) ? pendingCents / 100 : null,
    paid: Number.isSafeInteger(paidCents) ? paidCents / 100 : null,
    incomplete: hasInvalidAmount || !Number.isSafeInteger(pendingCents) || !Number.isSafeInteger(paidCents),
  };
}
