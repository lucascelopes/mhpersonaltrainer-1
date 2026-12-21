'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { createPaymentForUser, updatePaymentForUser } from '@/lib/services/financeiro';
import {
  createStripeCheckoutSession,
  fetchStripeConnectStatus,
  formatCurrency,
  type StripeConnectStatus,
} from '@/lib/services/payments';
import type { PaymentRecord } from '@/lib/types/finance';
import { isPaymentPaid } from '@/lib/paymentStatus';
import { parseBrazilianMoneyInput } from '@/lib/financeAmount';
import { isValidPaymentLink } from '@/lib/paymentLink';
import styles from './page.module.css';

const STRIPE_FEE_RATE = 0.1;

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
    descricao: row.descricao ?? 'Cobrança',
    pago: isPaymentPaid(row),
    repetirPMes: row.repetirPMes,
    diaDoPagamento: row.diaDoPagamento,
    datas: dates as Date[],
    checkoutUrl: row.checkoutUrl ?? row.checkout_url,
    stripeStatus: row.stripeStatus ?? row.status,
  };
};

export default function FinanceiroPersonalPage() {
  const { role, user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const dashboard = useDashboardData();
  const isPersonal = role === 'personal' || role === 'professor';

  useEffect(() => {
    if (authLoading) return;
    if (role === 'aluno') router.replace('/financeiro/aluno');
    if (role === 'academy') router.replace('/academy/billing');
    if (role === 'admin') router.replace('/financeiro');
  }, [authLoading, role, router]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [stripeStatus, setStripeStatus] = useState<StripeConnectStatus | null>(null);
  const [stripeLoading, setStripeLoading] = useState(false);
  const [stripeMessage, setStripeMessage] = useState('');
  const [invoiceAmount, setInvoiceAmount] = useState('');
  const [invoiceDescription, setInvoiceDescription] = useState('');
  const [invoiceDueDay, setInvoiceDueDay] = useState('');
  const [invoiceRecurring, setInvoiceRecurring] = useState('0');
  const [invoiceCheckoutUrl, setInvoiceCheckoutUrl] = useState('');
  const [invoiceAutoStripe, setInvoiceAutoStripe] = useState(false);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceMessage, setInvoiceMessage] = useState('');
  const [invoiceError, setInvoiceError] = useState('');

  const stripeReady = useMemo(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || '';
    return (
      Boolean(process.env.NEXT_PUBLIC_STRIPE_FUNCTIONS_URL) ||
      (Boolean(apiUrl) && !apiUrl.includes('api.stripe.com'))
    );
  }, []);

  const selectedStudent = dashboard.alunos.find((aluno) => aluno.id === selectedStudentId) ??
    (dashboard.alunos.length === 1 ? dashboard.alunos[0] : null);
  const targetUserId = isPersonal ? selectedStudent?.id : undefined;
  const { data, loading: paymentsLoading, error: paymentsError } = useCollectionData<PaymentRow>(
    targetUserId ? ['users', targetUserId, 'pagamentos'] : []
  );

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

  const totalRecebido = useMemo(() => {
    return payments.filter((item) => item.pago).reduce((sum, item) => sum + (item.valorDaCombranca || 0), 0);
  }, [payments]);

  const showPaymentTotals = !paymentsLoading && (!paymentsError || payments.length > 0);

  useEffect(() => {
    if (!isPersonal || !user?.uid || !stripeReady) {
      setStripeStatus(null);
      setStripeMessage(stripeReady ? '' : 'Stripe não configurado.');
      return;
    }

    let active = true;
    setStripeLoading(true);
    setStripeMessage('');
    fetchStripeConnectStatus(user.uid, user.stripeAccountId)
      .then((result) => {
        if (!active) return;
        setStripeStatus(result.data);
      })
      .catch(() => {
        if (!active) return;
        setStripeStatus(null);
        setStripeMessage('Não foi possível verificar o Stripe.');
      })
      .finally(() => {
        if (!active) return;
        setStripeLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isPersonal, stripeReady, user?.stripeAccountId, user?.uid]);

  const stripeConnected = Boolean(stripeStatus?.chargesEnabled) && stripeStatus?.detailsSubmitted !== false;
  const stripeLabel = stripeLoading
    ? 'Verificando Stripe'
    : stripeMessage
    ? stripeMessage
    : stripeConnected
    ? 'Conectado para receber pagamentos'
    : 'Conectar Stripe para cobrar alunos';

  useEffect(() => {
    if (!stripeConnected) {
      setInvoiceAutoStripe(false);
    }
  }, [stripeConnected]);

  const amountPreview = parseBrazilianMoneyInput(invoiceAmount);

  const handleCreateInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (invoiceLoading) return;
    setInvoiceError('');
    setInvoiceMessage('');
    if (!selectedStudent) {
      setInvoiceError('Selecione um aluno para enviar a fatura.');
      return;
    }
    const amount = parseBrazilianMoneyInput(invoiceAmount);
    if (!amount || amount <= 0) {
      setInvoiceError('Informe um valor válido.');
      return;
    }
    const description = invoiceDescription.trim() || 'Fatura do personal';
    const dueDay = invoiceDueDay ? Number(invoiceDueDay) : undefined;
    if (dueDay !== undefined && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) {
      setInvoiceError('Dia de vencimento inválido.');
      return;
    }

    const recurringValue = Number(invoiceRecurring || 0);
    const manualCheckoutUrl = invoiceAutoStripe ? '' : invoiceCheckoutUrl.trim();
    if (manualCheckoutUrl && !isValidPaymentLink(manualCheckoutUrl)) {
      setInvoiceError('Informe um link de pagamento HTTPS válido.');
      return;
    }
    setInvoiceLoading(true);
    const payload: Omit<PaymentRecord, 'id'> = {
      valorDaCombranca: amount,
      descricao: description,
      todoDiaDoMes: dueDay,
      repetirPMes: recurringValue > 0 ? recurringValue : undefined,
      diaDoPagamento: dueDay,
      datas: [new Date()],
      checkoutUrl: manualCheckoutUrl || undefined,
      personalCode: user?.codigoPersonal,
    };

    let invoiceCreated = false;
    try {
      const result = await createPaymentForUser(selectedStudent.id, payload);
      if (result.error || !result.data) {
        setInvoiceError(result.error || 'Não foi possível criar a fatura.');
        return;
      }
      invoiceCreated = true;

      let checkoutUrl = manualCheckoutUrl;
      let checkoutFailed = false;
      if (invoiceAutoStripe && stripeConnected && stripeReady && !checkoutUrl && user?.uid) {
        const stripeAmount = Math.round(amount * 100);
        const feeAmount = Math.round(stripeAmount * STRIPE_FEE_RATE);
        try {
          const checkout = await createStripeCheckoutSession({
            amount: stripeAmount,
            currency: 'brl',
            studentId: selectedStudent.id,
            personalId: user.uid,
            paymentId: result.data.id,
            destinationAccountId: user?.stripeAccountId,
            applicationFeeAmount: feeAmount,
            description,
          });
          if (checkout.data?.checkoutUrl) {
            checkoutUrl = checkout.data.checkoutUrl;
            const updateResult = await updatePaymentForUser(selectedStudent.id, result.data.id, {
              checkoutUrl,
              stripeSessionId: checkout.data.sessionId,
              stripePaymentIntentId: checkout.data.paymentIntentId,
              stripeStatus: checkout.data.status,
            });
            if (updateResult.error) checkoutFailed = true;
          } else {
            checkoutFailed = true;
          }
        } catch {
          checkoutFailed = true;
        }
      }

      setInvoiceMessage(
        checkoutFailed
          ? 'Fatura criada. Confira o link do Stripe na cobrança antes de reenviar.'
          : checkoutUrl
          ? 'Fatura criada e pronta para pagamento.'
          : 'Fatura criada. O aluno pode consultá-la no Financeiro.'
      );
      setInvoiceAmount('');
      setInvoiceDescription('');
      setInvoiceDueDay('');
      setInvoiceRecurring('0');
      setInvoiceCheckoutUrl('');
    } catch {
      setInvoiceError(
        invoiceCreated
          ? 'Fatura criada, mas ocorreu um erro depois. Confira a lista antes de tentar novamente.'
          : 'Não foi possível criar a fatura. Tente novamente.'
      );
    } finally {
      setInvoiceLoading(false);
    }
  };

  if (authLoading || !isPersonal) {
    return (
      <PageShell title="Financeiro">
        <p className="subtle" role="status">Abrindo o financeiro do seu perfil...</p>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Financeiro do personal"
      description="Envie faturas e acompanhe as cobranças dos seus alunos."
      breadcrumbs={[{ label: 'Financeiro', href: '/financeiro' }]}
    >
      <div className={`finance-personal finance-personal-layout ${styles.page}`}>
        <div className="portal-card finance-card finance-student-card">
          <div className="finance-card-header">
            <div>
              <h3>Selecionar aluno</h3>
              <p className="subtle">Escolha quem recebe a fatura.</p>
            </div>
          </div>
          {dashboard.alunos.length ? (
            <select
              className="finance-input"
              aria-label="Aluno"
              value={selectedStudent?.id ?? ''}
              disabled={invoiceLoading}
              onChange={(event) => {
                setSelectedStudentId(event.target.value);
                setInvoiceError('');
                setInvoiceMessage('');
              }}
            >
              <option value="">Selecione um aluno</option>
              {dashboard.alunos.map((aluno) => (
                <option key={aluno.id} value={aluno.id}>
                  {aluno.nome}
                </option>
              ))}
            </select>
          ) : dashboard.loading ? (
            <p className="subtle" role="status">Buscando seus alunos…</p>
          ) : dashboard.error ? (
            <p className="finance-feedback is-error" role="alert">Não foi possível consultar seus alunos.</p>
          ) : (
            <div className="finance-empty">
              <p className="subtle">Nenhum aluno vinculado ao seu código.</p>
              <Link href="/students" className="students-action">
                Gerar convite
              </Link>
            </div>
          )}
          {selectedStudent && (
            <div className="finance-student-mini">
              <div className="students-card-avatar">
                {selectedStudent.photoUrl ? (
                  <img src={selectedStudent.photoUrl} alt={selectedStudent.nome} />
                ) : (
                  <span>{selectedStudent.nome.charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div>
                <strong>{selectedStudent.nome}</strong>
                <p className="subtle">{selectedStudent.email || 'E-mail não informado'}</p>
              </div>
            </div>
          )}
        </div>

        {selectedStudent && (
          <section className="finance-hero" aria-label={`Resumo financeiro de ${selectedStudent.nome}`}>
            <div className="finance-summary-grid finance-summary-grid--hero">
              <div className="finance-summary-card">
                <span>Total pendente</span>
                <strong>{showPaymentTotals ? formatCurrency(totalPendente) : '—'}</strong>
              </div>
              <div className="finance-summary-card">
                <span>Recebido</span>
                <strong>{showPaymentTotals ? formatCurrency(totalRecebido) : '—'}</strong>
              </div>
            </div>
          </section>
        )}

        <div className="finance-personal-grid">
          {selectedStudent && <div className="finance-personal-main">
            <form className="portal-card finance-card finance-invoice-card" id="nova-fatura" onSubmit={handleCreateInvoice}>
              <div className="finance-card-header">
                <div>
                  <h3>Nova fatura</h3>
                  <p className="subtle">Crie cobranças que aparecem no financeiro do aluno.</p>
                </div>
                <span className="finance-student-chip">{selectedStudent.nome}</span>
              </div>

              <div className="finance-invoice-form">
                <label className="finance-field">
                  <span>Descrição</span>
                  <input
                    className="finance-input"
                    placeholder="Ex: Mensalidade do plano premium"
                    value={invoiceDescription}
                    onChange={(event) => setInvoiceDescription(event.target.value)}
                  />
                </label>
                <label className="finance-field">
                  <span>Valor</span>
                  <input
                    className="finance-input"
                    placeholder="R$ 120,00"
                    inputMode="decimal"
                    value={invoiceAmount}
                    onChange={(event) => setInvoiceAmount(event.target.value)}
                  />
                </label>
                <label className="finance-field">
                  <span>Dia de vencimento</span>
                  <input
                    className="finance-input"
                    type="number"
                    min={1}
                    max={31}
                    placeholder="Ex: 10"
                    value={invoiceDueDay}
                    onChange={(event) => setInvoiceDueDay(event.target.value)}
                  />
                </label>
                <label className="finance-field">
                  <span>Recorrência</span>
                  <select
                    className="finance-input"
                    value={invoiceRecurring}
                    onChange={(event) => setInvoiceRecurring(event.target.value)}
                  >
                    <option value="0">Única</option>
                    <option value="1">Mensal</option>
                    <option value="3">Trimestral</option>
                    <option value="6">Semestral</option>
                    <option value="12">Anual</option>
                  </select>
                </label>
              </div>

              <div className="finance-inline">
                <label className="finance-toggle">
                  <input
                    type="checkbox"
                    checked={invoiceAutoStripe}
                    onChange={(event) => setInvoiceAutoStripe(event.target.checked)}
                    disabled={!stripeConnected}
                  />
                  <span>Gerar link automático no Stripe</span>
                </label>
                {!invoiceAutoStripe && (
                  <input
                    className="finance-input"
                    type="url"
                    aria-label="Link de pagamento (opcional)"
                    placeholder="Link de pagamento (opcional)"
                    value={invoiceCheckoutUrl}
                    onChange={(event) => setInvoiceCheckoutUrl(event.target.value)}
                  />
                )}
              </div>
              {!stripeConnected && (
                <p className="finance-hint">Conecte o Stripe para gerar links automáticos.</p>
              )}

              <div className="finance-invoice-actions">
                <div className="finance-invoice-preview">
                  <span>Resumo da fatura</span>
                  <strong>{formatCurrency(amountPreview)}</strong>

                </div>
                <button
                  type="submit"
                  className="button"
                  disabled={invoiceLoading}
                >
                  {invoiceLoading ? 'Enviando...' : 'Enviar fatura'}
                </button>
              </div>
              {invoiceError && (
                <p className="finance-feedback is-error" role="alert">
                  {invoiceError}
                </p>
              )}
              {invoiceMessage && (
                <p className="finance-feedback" role="status">
                  {invoiceMessage}
                </p>
              )}
            </form>

            <div className="portal-card finance-card finance-section">
              <div className="finance-card-header">
                <div>
                  <h3>Cobranças do aluno</h3>
                  <p className="subtle">Acompanhe status, valores e links enviados.</p>
                </div>
                <Link href={`/students/${selectedStudent.id}`} className="students-action">
                  Ver perfil
                </Link>
              </div>
              {paymentsLoading && <p className="subtle" role="status">Buscando cobranças…</p>}
              {paymentsError && (
                <p className="finance-feedback is-error" role="alert">Não foi possível atualizar as cobranças.</p>
              )}
              {targetUserId && !paymentsLoading && !paymentsError && orderedPayments.length === 0 && (
                <p className="subtle">Este aluno ainda não tem cobranças.</p>
              )}
              {targetUserId && orderedPayments.length > 0 && (
                <div className="finance-payments-grid">
                  {orderedPayments.map((payment) => (
                    <div key={payment.id} className="finance-payment-card">
                      <div className="finance-payment-header">
                        <div className="finance-payment-title">
                          <span className={`finance-payment-tag ${payment.pago ? 'is-paid' : 'is-pending'}`}>
                            {payment.pago ? 'Pago' : 'Pendente'}
                          </span>
                          <strong>{payment.descricao || 'Cobrança'}</strong>
                        </div>
                        <span className="finance-payment-value">
                          {formatCurrency(payment.valorDaCombranca || 0)}
                        </span>
                      </div>
                      <p className="finance-payment-meta">
                        Vencimento {payment.todoDiaDoMes ? `dia ${payment.todoDiaDoMes}` : '-'}
                      </p>
                      {payment.datas?.[0] && (
                        <p className="finance-payment-meta">Registrado em {formatDate(payment.datas[0])}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>}

          <div className="finance-personal-side">
            <div className="portal-card finance-card finance-stripe-card">
              <div className="finance-card-header">
                <div>
                  <h3>Status Stripe</h3>
                  <p className="subtle">Configure para receber pagamentos.</p>
                </div>
                <span className={`finance-status-pill ${stripeConnected ? 'is-success' : 'is-warning'}`}>
                  {stripeConnected ? 'Conectado' : 'Pendente'}
                </span>
              </div>
              <p className="finance-status-text">{stripeLabel}</p>
              <p className="subtle">O Stripe é usado para gerar links automáticos. Você também pode registrar uma cobrança manual.</p>
              <div className="finance-actions">
                <Link href="/financeiro/plans" className="button secondary sm">
                  Ver planos
                </Link>
                <Link href="/support/ticket" className="button sm">
                  Abrir suporte
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

