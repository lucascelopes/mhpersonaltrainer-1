'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { confirmLinkedStudent } from '@/lib/services/firestoreService';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { clearInvoiceAttempt, createPaymentForUser, getInvoiceAttempt, updatePaymentForUser } from '@/lib/services/financeiro';
import {
  createStripeCheckoutSession,
  fetchStripeConnectStatus,
  formatCurrency,
  type StripeConnectStatus,
} from '@/lib/services/payments';
import type { PaymentRecord } from '@/lib/types/finance';
import { normalizeLedgerPayment, summarizeLedgerPayments, type PaymentRow } from '@/lib/paymentLedger';
import { parseBrazilianMoneyInput } from '@/lib/financeAmount';
import { isValidPaymentLink } from '@/lib/paymentLink';
import styles from './page.module.css';

const STRIPE_FEE_RATE = 0.1;
const emptyInvoice = { amount: '', description: '', dueDay: '', recurring: '0', checkoutUrl: '', autoStripe: false };

export default function FinanceiroPersonalPage() {
  const { role, user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const isPersonal = role === 'personal' || role === 'professor';
  const ownerUid = user?.uid || '';
  const roster = usePersonalStudentRoster(isPersonal ? ownerUid : '', true);
  const requestedStudentId = params.get('studentId');

  useEffect(() => {
    if (authLoading) return;
    if (role === 'aluno') router.replace('/financeiro/aluno');
    if (role === 'academy') router.replace('/academy/billing');
    if (role === 'admin') router.replace('/financeiro');
  }, [authLoading, role, router]);
  const [stripeStatus, setStripeStatus] = useState<StripeConnectStatus | null>(null);
  const [stripeLoading, setStripeLoading] = useState(false);
  const [stripeMessage, setStripeMessage] = useState('');
  const [invoiceDraft, setInvoiceDraft] = useState<{
    studentId: string;
    fields: typeof emptyInvoice;
  } | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [notice, setNotice] = useState<{ studentId: string; message: string; error: boolean } | null>(null);
  const pendingInvoice = useRef(false);

  const stripeReady = useMemo(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || '';
    return (
      Boolean(process.env.NEXT_PUBLIC_STRIPE_FUNCTIONS_URL) ||
      (Boolean(apiUrl) && !apiUrl.includes('api.stripe.com'))
    );
  }, []);

  const selectedStudent = requestedStudentId === null
    ? (roster.students.length === 1 ? roster.students[0] : undefined)
    : roster.students.find((student) => student.id === requestedStudentId);
  const targetUserId = isPersonal ? selectedStudent?.id : undefined;
  const invoice = invoiceDraft?.studentId === targetUserId ? invoiceDraft?.fields ?? emptyInvoice : emptyInvoice;
  const { amount: invoiceAmount, description: invoiceDescription, dueDay: invoiceDueDay,
    recurring: invoiceRecurring, checkoutUrl: invoiceCheckoutUrl } = invoice;
  const changeInvoice = (fields: Partial<typeof emptyInvoice>) => {
    if (!targetUserId || pendingInvoice.current) return;
    setInvoiceDraft({ studentId: targetUserId, fields: { ...invoice, ...fields } });
    setNotice(null);
  };
  const currentNotice = notice?.studentId === targetUserId ? notice : null;
  const { data, loading: paymentsLoading, error: paymentsError, online: paymentsOnline, hasSnapshot: showPaymentTotals, serverConfirmed: paymentsConfirmed, refresh: refreshPayments } = useCollectionData<PaymentRow>(
    targetUserId ? ['users', targetUserId, 'pagamentos'] : []
  );

  const paymentsDenied = Boolean(paymentsError && 'code' in paymentsError &&
    ['permission-denied', 'unauthenticated'].includes(String(paymentsError.code)));

  useEffect(() => {
    if (!paymentsError || paymentsDenied) return;
    window.addEventListener('online', refreshPayments);
    return () => window.removeEventListener('online', refreshPayments);
  }, [paymentsError, paymentsDenied, refreshPayments]);

  const payments = useMemo(() => data.map(normalizeLedgerPayment), [data]);
  const orderedPayments = useMemo(() => {
    return [...payments].sort((a, b) => {
      const timeA = a.datas?.[0]?.getTime?.() || 0;
      const timeB = b.datas?.[0]?.getTime?.() || 0;
      return timeB - timeA;
    });
  }, [payments]);

  const totals = useMemo(() => summarizeLedgerPayments(payments), [payments]);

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

  const invoiceAutoStripe = stripeConnected && invoice.autoStripe;
  useEffect(() => {
    if (stripeConnected) return;
    setInvoiceDraft((current) => current?.fields.autoStripe
      ? { ...current, fields: { ...current.fields, autoStripe: false } }
      : current);
  }, [stripeConnected]);

  const amountPreview = parseBrazilianMoneyInput(invoiceAmount);

  const handleCreateInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingInvoice.current || !selectedStudent || !ownerUid) return;
    const studentId = selectedStudent.id;
    const notify = (message: string, error = true) => setNotice({ studentId, message, error });
    setNotice(null);
    if (!navigator.onLine) {
      notify('Sem conexão. Reconecte-se para enviar a fatura.');
      return;
    }
    const amount = parseBrazilianMoneyInput(invoiceAmount);
    if (!amount || amount <= 0) {
      notify('Informe um valor válido.');
      return;
    }
    const description = invoiceDescription.trim() || 'Fatura do personal';
    const dueDay = invoiceDueDay ? Number(invoiceDueDay) : undefined;
    if (dueDay !== undefined && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) {
      notify('Dia de vencimento inválido.');
      return;
    }

    const recurringValue = Number(invoiceRecurring || 0);
    const manualCheckoutUrl = invoiceAutoStripe ? '' : invoiceCheckoutUrl.trim();
    if (manualCheckoutUrl && !isValidPaymentLink(manualCheckoutUrl)) {
      notify('Informe um link de pagamento HTTPS válido.');
      return;
    }
    pendingInvoice.current = true;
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
      const linkedStudent = await confirmLinkedStudent(ownerUid, studentId).catch((error) => {
        if (error?.code === 'permission-denied') return null;
        throw error;
      });
      if (!linkedStudent) {
        notify('O vínculo com este aluno não pôde ser confirmado. Atualize a lista antes de enviar a fatura.');
        roster.retry();
        return;
      }
      const attempt = await getInvoiceAttempt(ownerUid, [
        studentId, amount, description, dueDay, recurringValue, manualCheckoutUrl, invoiceAutoStripe, user?.codigoPersonal,
      ]);
      const result = await createPaymentForUser(studentId, payload, attempt);
      if (result.error || !result.data) {
        notify('Não foi possível criar a fatura. Tente novamente.');
        return;
      }
      invoiceCreated = true;

      let checkoutUrl = result.data.checkoutUrl || manualCheckoutUrl;
      let checkoutFailed = Boolean(result.alreadyRecorded && invoiceAutoStripe && !checkoutUrl);
      if (!result.alreadyRecorded && invoiceAutoStripe && stripeConnected && stripeReady && !checkoutUrl && user?.uid) {
        const stripeAmount = Math.round(amount * 100);
        const feeAmount = Math.round(stripeAmount * STRIPE_FEE_RATE);
        try {
          const checkout = await createStripeCheckoutSession({
            amount: stripeAmount,
            currency: 'brl',
            studentId,
            personalId: user.uid,
            paymentId: result.data.id,
            destinationAccountId: user?.stripeAccountId,
            applicationFeeAmount: feeAmount,
            description,
          });
          if (checkout.data?.checkoutUrl) {
            checkoutUrl = checkout.data.checkoutUrl;
            const updateResult = await updatePaymentForUser(studentId, result.data.id, {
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

      const confirmation = result.alreadyRecorded ? 'Fatura já registrada.' : 'Fatura registrada.';
      notify(
        checkoutFailed
          ? `${confirmation} O link do Stripe ficou indisponível. Consulte a cobrança na lista.`
          : checkoutUrl
          ? `${confirmation} O link de pagamento está disponível.`
          : `${confirmation} O aluno pode consultá-la no Financeiro.`,
        checkoutFailed,
      );
      clearInvoiceAttempt(ownerUid, attempt);
      setInvoiceDraft(null);
    } catch {
      notify(
        invoiceCreated
          ? 'Fatura criada, mas ocorreu um erro depois. Confira a lista antes de tentar novamente.'
          : 'Não foi possível criar a fatura. Tente novamente.'
      );
    } finally {
      pendingInvoice.current = false;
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
          {roster.students.length ? (
            <select
              className="finance-input"
              aria-label="Aluno"
              value={selectedStudent?.id ?? ''}
              disabled={invoiceLoading}
              onChange={(event) => {
                setNotice(null);
                window.history.replaceState(null, '', `/financeiro/personal?studentId=${encodeURIComponent(event.target.value)}`);
              }}
            >
              <option value="">Selecione um aluno</option>
              {roster.students.map((aluno) => (
                <option key={aluno.id} value={aluno.id}>
                  {aluno.nome}
                </option>
              ))}
            </select>
          ) : roster.loading ? (
            <p className="subtle" role="status">Buscando seus alunos…</p>
          ) : !roster.error && (
            <div className="finance-empty">
              <p className="subtle">Nenhum aluno vinculado ao seu código.</p>
              <Link href="/students" className="students-action">
                Gerar convite
              </Link>
            </div>
          )}
          {roster.error && (
            <div>
              <p className="finance-feedback is-error" role="status">{roster.error}</p>
              <button type="button" className="button secondary" onClick={roster.retry}>Atualizar alunos</button>
            </div>
          )}
          {requestedStudentId && !selectedStudent && !roster.loading && !roster.error && (
            <p role="status">O aluno deste link está indisponível. Selecione um aluno vinculado.</p>
          )}
          {roster.hasUnconfirmedLinks && <p className="subtle">Cadastros com vínculo antigo precisam confirmar o vínculo para receber faturas.</p>}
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
                <strong>{showPaymentTotals && totals.pending !== null ? formatCurrency(totals.pending) : '—'}</strong>
              </div>
              <div className="finance-summary-card">
                <span>Recebido</span>
                <strong>{showPaymentTotals && totals.paid !== null ? formatCurrency(totals.paid) : '—'}</strong>
              </div>
            </div>
            {totals.incomplete && <p className="subtle" role="status">Algumas cobranças têm valor indisponível e os totais podem estar incompletos.</p>}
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
                    onChange={(event) => changeInvoice({ description: event.target.value })}
                  />
                </label>
                <label className="finance-field">
                  <span>Valor</span>
                  <input
                    className="finance-input"
                    placeholder="R$ 120,00"
                    inputMode="decimal"
                    value={invoiceAmount}
                    onChange={(event) => changeInvoice({ amount: event.target.value })}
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
                    onChange={(event) => changeInvoice({ dueDay: event.target.value })}
                  />
                </label>
                <label className="finance-field">
                  <span>Recorrência</span>
                  <select
                    className="finance-input"
                    value={invoiceRecurring}
                    onChange={(event) => changeInvoice({ recurring: event.target.value })}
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
                    onChange={(event) => changeInvoice({ autoStripe: event.target.checked })}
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
                    onChange={(event) => changeInvoice({ checkoutUrl: event.target.value })}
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
              {currentNotice && (
                <p className={`finance-feedback${currentNotice.error ? ' is-error' : ''}`} role={currentNotice.error ? 'alert' : 'status'}>
                  {currentNotice.message}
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
              {targetUserId && paymentsOnline && !paymentsError && (paymentsLoading || !paymentsConfirmed && !orderedPayments.length) && <p className="subtle" role="status">Buscando cobranças…</p>}
              {(paymentsError || !paymentsOnline) && (
                <div>
                  <p className="finance-feedback is-error" role="status">{!paymentsOnline ? 'Sem conexão para atualizar as cobranças.' : paymentsDenied ? 'Sua conta não tem acesso a estas cobranças.' : 'Não foi possível atualizar as cobranças.'}
                    {orderedPayments.length > 0 && ' Mostrando os dados já disponíveis.'}</p>
                  {paymentsOnline && !paymentsDenied && <button type="button" className="button secondary" onClick={refreshPayments}>Atualizar cobranças</button>}
                </div>
              )}
              {targetUserId && paymentsConfirmed && orderedPayments.length === 0 && (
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
                          {payment.valorDaCombranca === undefined ? 'Valor indisponível' : formatCurrency(payment.valorDaCombranca)}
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

