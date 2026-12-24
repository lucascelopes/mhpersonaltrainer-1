'use client';

import { useEffect, useMemo } from 'react';
import { formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { formatCurrency } from '@/lib/services/payments';
import { normalizeLedgerPayment, summarizeLedgerPayments, type PaymentRow } from '@/lib/paymentLedger';
import { isValidPaymentLink } from '@/lib/paymentLink';
import styles from './aluno/page.module.css';

export default function PaymentLedger({ readOnly = false }: { readOnly?: boolean }) {
  const { userId } = useUserScope();
  const { data, loading, error, online, hasSnapshot, serverConfirmed, refresh } = useCollectionData<PaymentRow>(['users', userId, 'pagamentos']);

  const payments = useMemo(() => data.map(normalizeLedgerPayment), [data]);
  const orderedPayments = useMemo(() => {
    return [...payments].sort((a, b) => {
      const timeA = a.datas?.[0]?.getTime?.() || 0;
      const timeB = b.datas?.[0]?.getTime?.() || 0;
      return timeB - timeA;
    });
  }, [payments]);

  const totals = useMemo(() => summarizeLedgerPayments(payments), [payments]);
  const showSummary = Boolean(userId) && hasSnapshot;
  const denied = Boolean(error && 'code' in error && ['permission-denied', 'unauthenticated'].includes(String(error.code)));

  useEffect(() => {
    if (!error || denied) return;
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [error, denied, refresh]);

  return (
    <div className={`finance-aluno ${styles.page}`}>
      <div className="finance-summary-grid">
        <div className="finance-summary-card">
          <span>Total pendente</span>
          <strong>{showSummary && totals.pending !== null ? formatCurrency(totals.pending) : '—'}</strong>
        </div>
        <div className="finance-summary-card">
          <span>Total pago</span>
          <strong>{showSummary && totals.paid !== null ? formatCurrency(totals.paid) : '—'}</strong>
        </div>
      </div>
      {totals.incomplete && <p className="subtle" role="status">Algumas cobranças têm valor indisponível e os totais podem estar incompletos.</p>}

      <div className="card finance-section">
        <div className="finance-card-header">
          <div>
            <h3>Cobranças</h3>
          </div>
        </div>
        {!userId && readOnly && <p className="subtle">Selecione um usuário para consultar suas cobranças.</p>}
        {userId && online && !error && (loading || !serverConfirmed && !orderedPayments.length) && <p className="subtle" role="status">Buscando cobranças…</p>}
        {userId && (error || !online) && (
          <div>
            <p className="finance-feedback is-error" role="status">{!online ? 'Sem conexão para atualizar as cobranças.' : denied ? 'Sua conta não tem acesso a estas cobranças.' : 'Não foi possível atualizar as cobranças.'}
              {orderedPayments.length > 0 && ' Mostrando os dados já disponíveis.'}</p>
            {online && !denied && <button type="button" className="button secondary" onClick={refresh}>Atualizar cobranças</button>}
          </div>
        )}
        {userId && serverConfirmed && orderedPayments.length === 0 && (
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
                    {payment.valorDaCombranca === undefined ? 'Valor indisponível' : formatCurrency(payment.valorDaCombranca)}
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
                    ) : !serverConfirmed ? (
                      <span className={`finance-payment-hint ${styles.paymentHint}`}>Verificando o link de pagamento…</span>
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
