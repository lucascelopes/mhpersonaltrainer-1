'use client';

import { useMemo } from 'react';
import { formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { formatCurrency } from '@/lib/services/payments';
import type { PaymentRecord } from '@/lib/types/finance';
import { isPaymentPaid } from '@/lib/paymentStatus';
import { isValidPaymentLink } from '@/lib/paymentLink';
import styles from './aluno/page.module.css';

interface PaymentRow {
  id: string;
  valorDaCombranca?: number;
  valor?: number;
  todoDiaDoMes?: number;
  descricao?: string;
  pago?: boolean;
  Pago?: boolean;
  repetirPMes?: number;
  diaDoPagamento?: number;
  datas?: any[];
  checkoutUrl?: string;
  checkout_url?: string;
  stripeStatus?: string;
  status?: string;
  createdAt?: any;
  data?: any;
}

const normalizePayment = (row: PaymentRow): PaymentRecord => {
  const dates = Array.isArray(row.datas)
    ? row.datas
        .map((item) => (item?.toDate ? item.toDate() : item ? new Date(item) : null))
        .filter(Boolean)
    : [];

  return {
    id: row.id,
    valorDaCombranca: row.valorDaCombranca ?? row.valor ?? 0,
    todoDiaDoMes: row.todoDiaDoMes ?? row.diaDoPagamento ?? undefined,
    descricao: row.descricao?.trim() || 'Cobrança',
    pago: isPaymentPaid(row),
    repetirPMes: row.repetirPMes,
    diaDoPagamento: row.diaDoPagamento,
    datas: dates as Date[],
    checkoutUrl: row.checkoutUrl ?? row.checkout_url,
    stripeStatus: row.stripeStatus ?? row.status,
  };
};

export default function PaymentLedger({ readOnly = false }: { readOnly?: boolean }) {
  const { userId } = useUserScope();
  const { data, loading, error, online, refresh } = useCollectionData<PaymentRow>(['users', userId, 'pagamentos']);

  const payments = useMemo(() => data.map(normalizePayment), [data]);
  const orderedPayments = useMemo(() => {
    return [...payments].sort((a, b) => {
      const timeA = a.datas?.[0]?.getTime?.() || 0;
      const timeB = b.datas?.[0]?.getTime?.() || 0;
      return timeB - timeA;
    });
  }, [payments]);

  const totalPendente = useMemo(() => {
    return payments.filter((item) => !item.pago).reduce((sum, item) => sum + (item.valorDaCombranca || 0), 0);
  }, [payments]);

  const totalPago = payments.reduce((sum, item) => sum + (item.pago ? item.valorDaCombranca ?? 0 : 0), 0);
  const showSummary = Boolean(userId) && !loading && (!error || payments.length > 0);

  return (
    <div className={`finance-aluno ${styles.page}`}>
      <div className="finance-summary-grid">
        <div className="finance-summary-card">
          <span>Total pendente</span>
          <strong>{showSummary ? formatCurrency(totalPendente) : '—'}</strong>
        </div>
        <div className="finance-summary-card">
          <span>Total pago</span>
          <strong>{showSummary ? formatCurrency(totalPago) : '—'}</strong>
        </div>
      </div>

      <div className="card finance-section">
        <div className="finance-card-header">
          <div>
            <h3>Cobranças</h3>
          </div>
        </div>
        {!userId && readOnly && <p className="subtle">Selecione um usuário para consultar suas cobranças.</p>}
        {loading && <p className="subtle" role="status">Buscando cobranças…</p>}
        {userId && (error || !online) && (
          <div>
            <p className="finance-feedback is-error" role="status">{online ? 'Não foi possível atualizar as cobranças.' : 'Sem conexão para atualizar as cobranças.'}
              {orderedPayments.length > 0 && ' Mostrando os dados já disponíveis.'}</p>
            <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
          </div>
        )}
        {userId && online && !loading && !error && orderedPayments.length === 0 && (
          <p className="subtle">Nenhuma cobrança registrada até agora.</p>
        )}
        {userId && orderedPayments.length > 0 && (
          <div className="finance-payments-grid">
            {orderedPayments.map((payment) => (
              <div key={payment.id} className={`finance-payment-card ${styles.paymentCard}`}>
                <div className={`finance-payment-header ${styles.paymentHeader}`}>
                  <div className={`finance-payment-title ${styles.paymentTitle}`}>
                    <span className={`finance-payment-tag ${payment.pago ? 'is-paid' : 'is-pending'}`}>
                      {payment.pago ? 'Pago' : 'Pendente'}
                    </span>
                    <strong className={styles.paymentDescription}>{payment.descricao || 'Cobrança'}</strong>
                  </div>
                  <span className={`finance-payment-value ${styles.paymentValue}`}>
                    {formatCurrency(payment.valorDaCombranca || 0)}
                  </span>
                </div>
                <p className={`finance-payment-meta ${styles.paymentMeta}`}>
                  {payment.todoDiaDoMes ? `Vencimento no dia ${payment.todoDiaDoMes}` : 'Vencimento não informado'}
                </p>
                {payment.datas?.[0] && (
                  <p className={`finance-payment-meta ${styles.paymentMeta}`}>Registrado em {formatDate(payment.datas[0])}</p>
                )}
                {!readOnly && !payment.pago && (
                  <div className={`finance-payment-actions ${styles.paymentActions}`}>
                    {!online || error ? (
                      <span className={`finance-payment-hint ${styles.paymentHint}`}>Atualize a lista para acessar o pagamento.</span>
                    ) : isValidPaymentLink(payment.checkoutUrl) ? (
                      <a
                        className={`button secondary sm ${styles.paymentButton}`}
                        href={payment.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Abrir link de pagamento
                      </a>
                    ) : (
                      <span className={`finance-payment-hint ${styles.paymentHint}`}>
                        Combine a forma de pagamento com seu personal.
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
