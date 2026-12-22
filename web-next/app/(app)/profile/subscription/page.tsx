'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import AiAccessStatus from '@/components/AiAccessStatus';
import SubscriptionCheckoutButton from '@/components/SubscriptionCheckoutButton';
import { useAuth } from '@/lib/auth';
import { useBrowserConnection } from '@/lib/firestoreHooks';
import { cancelSubscription, formatCurrency, getSubscriptionOffers, getSubscriptionStatus, openBillingPortal } from '@/lib/services/payments';
import styles from './page.module.css';

const checkoutRetryDelay = 4000;
const checkoutMaxRetries = 3;
const awaitingCheckout = new Set(['not_found', 'incomplete']);
const renewing = new Set(['active', 'trialing', 'past_due']);
const statusNames: Record<string, string> = {
  active: 'Ativa', trialing: 'Em teste', past_due: 'Pagamento pendente',
  canceled: 'Cancelada', unpaid: 'Não paga', incomplete: 'Incompleta',
  incomplete_expired: 'Expirada', paused: 'Pausada',
};

function billingDate(value?: unknown) {
  const date = typeof value === 'number' ? new Date(value < 1000000000000 ? value * 1000 : value)
    : typeof value === 'string' ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleDateString('pt-BR') : '';
}

function billingAmount(amount: unknown, currency: unknown) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '';
  const code = typeof currency === 'string' && /^[a-z]{3}$/i.test(currency) ? currency.toUpperCase() : 'BRL';
  const formatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code });
  return formatter.format(amount / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2));
}

export default function ProfileSubscriptionPage() {
  const { user, role, refreshUser } = useAuth();
  return <SubscriptionDetails key={user?.uid || ''} user={user} role={role} refreshUser={refreshUser} />;
}

function SubscriptionDetails({ user, role, refreshUser }: Pick<ReturnType<typeof useAuth>, 'user' | 'role' | 'refreshUser'>) {
  const uid = user?.uid || '';
  const [current, setResult] = useState<Awaited<ReturnType<typeof getSubscriptionStatus>> | null>(null);
  const [pending, setPending] = useState<'portal' | 'cancel' | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [checkoutReturn, setCheckoutReturn] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const request = useRef(0);
  const checkoutRetries = useRef(0);
  const processing = useRef(false);
  const active = useRef(false);
  const online = useBrowserConnection();
  const subscription = current?.data;
  const status = String(subscription?.status || '').toLowerCase();
  const scheduled = renewing.has(status) && subscription?.cancelAtPeriodEnd === true;
  const periodEnds = billingDate(subscription?.cancelAt || subscription?.currentPeriodEnd);
  const amount = billingAmount(subscription?.planAmount ?? subscription?.price?.unit_amount, subscription?.planCurrency ?? subscription?.price?.currency);
  const canManage = Boolean(subscription?.canManageBilling || subscription?.subscriptionId);
  const canCancel = Boolean(renewing.has(status) && subscription?.subscriptionId && !scheduled && !current?.error);
  const checkoutPending = checkoutReturn === 'returned' && Boolean(current && !current.error) && awaitingCheckout.has(status);
  const checkoutConfirmed = checkoutReturn === 'returned' && (status === 'active' || status === 'trialing');
  const confirming = canCancel && confirmingId === subscription?.subscriptionId;
  const offers = getSubscriptionOffers(role);
  const offerTitle = role === 'aluno' ? 'Plano do aluno' : 'Planos Premium';

  const refresh = useCallback(async () => {
    if (!uid) return;
    const generation = ++request.current;
    const response = await getSubscriptionStatus(uid);
    if (generation === request.current) {
      setResult((previous) => response.retryable ? { ...response, data: previous?.data ?? null } : response);
    }
  }, [uid]);

  useEffect(() => {
    setCheckoutReturn(new URLSearchParams(window.location.search).get('checkout'));
  }, []);

  useEffect(() => {
    active.current = true;
    void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', refresh);
    return () => {
      active.current = false;
      request.current += 1;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (!checkoutPending || !online || checkoutRetries.current >= checkoutMaxRetries) return;
    const timer = window.setTimeout(() => {
      checkoutRetries.current += 1;
      void refresh();
    }, checkoutRetryDelay);
    return () => window.clearTimeout(timer);
  }, [checkoutPending, current, online, refresh]);

  useEffect(() => {
    if (checkoutConfirmed) void refreshUser();
  }, [checkoutConfirmed, refreshUser]);

  async function manage(action: 'portal' | 'cancel') {
    if (!online || processing.current || (action === 'cancel' && !confirming)) return;
    processing.current = true;
    setPending(action);
    setFeedback(null);
    try {
      if (action === 'portal') {
        const url = await openBillingPortal();
        if (active.current) window.location.assign(url);
        return;
      }
      const targetId = subscription.subscriptionId;
      const response = await cancelSubscription(targetId);
      if (!active.current) return;
      if (!response.success) throw new Error(response.error || 'Não foi possível desativar a renovação.');
      // Discard status reads started before the billing operation was confirmed.
      request.current += 1;
      setConfirmingId(null);
      setFeedback({ error: false, text: 'Renovação desativada. A assinatura termina no fim do período atual.' });
      setResult((stored) => stored && stored.data?.subscriptionId === targetId ? {
        error: null,
        data: {
          ...stored.data,
          cancelAtPeriodEnd: true,
          currentPeriodEnd: response.currentPeriodEnd ?? stored.data.currentPeriodEnd,
        },
      } : stored);
    } catch (error) {
      if (active.current) setFeedback({ error: true, text: error instanceof Error ? error.message : 'Não foi possível gerenciar a cobrança.' });
    } finally {
      processing.current = false;
      if (active.current) setPending(null);
    }
  }

  return (
    <PageShell title="Assinatura" breadcrumbs={[{ label: 'Perfil', href: '/profile' }]}>
      <div className={styles.layout}>
        <section className={`card ${styles.billing}`} aria-labelledby="billing-details">
          <h2 id="billing-details">Sua assinatura</h2>
          {checkoutReturn === 'canceled' && <p role="status">Você saiu do pagamento. Pode retomar o plano abaixo.</p>}
          {checkoutConfirmed && <p role="status">Sua assinatura foi confirmada.</p>}
          {checkoutPending && (
            <div>
              <p role="status">{online ? 'Aguardando a confirmação do Stripe.' : 'A confirmação será consultada quando a conexão voltar.'}</p>
              <button type="button" className="button secondary" onClick={() => void refresh()} disabled={!online}>
                Atualizar status
              </button>
            </div>
          )}
          {!current && <p role="status">Consultando assinatura…</p>}
          {current?.error && <p role="alert">{subscription ? 'Exibindo o último status confirmado. ' : ''}{current.error}</p>}
          {current && !checkoutPending && (!current.error || subscription) && (
            status === 'not_found' || !status
              ? <p>Nenhuma assinatura encontrada para esta conta.</p>
              : <dl className={styles.details}>
                  <div><dt>Plano</dt><dd>{subscription.planName || user?.tipoDeAssinatura || 'Premium'}</dd></div>
                  <div><dt>Status</dt><dd>{scheduled ? 'Cancelamento agendado' : statusNames[status] || status}</dd></div>
                  {periodEnds && status !== 'canceled' && <div><dt>{scheduled ? 'Acesso até' : 'Fim do período atual'}</dt><dd>{periodEnds}</dd></div>}
                  {amount && <div><dt>Valor do plano</dt><dd>{amount}</dd></div>}
                </dl>
          )}
          {current?.error && (
            <div className={styles.actions}><button className="button secondary" type="button" onClick={() => void refresh()} disabled={!online}>Tentar novamente</button></div>
          )}
          {(canManage || canCancel || scheduled) && (
            <div className={styles.management}>
              {canManage && (
                <section className={styles.option} aria-labelledby="billing-card-title">
                  <h3 id="billing-card-title">Cartão e faturas</h3>
                  <p>Veja as faturas e gerencie os cartões salvos no Stripe.</p>
                  {renewing.has(status) && (
                    <p className={styles.note}>{scheduled && periodEnds
                      ? `Depois de ${periodEnds}, consulte no Stripe as opções para remover o último cartão.`
                      : 'O portal do Stripe mostra as opções disponíveis para trocar ou remover um cartão.'}</p>
                  )}
                  <div className={styles.actions}>
                    <button type="button" className="button primary" onClick={() => void manage('portal')} disabled={pending !== null || !online}>{pending === 'portal' ? 'Abrindo portal…' : 'Abrir portal do Stripe'}</button>
                  </div>
                </section>
              )}
              {(canCancel || scheduled) && (
                <section className={styles.option} aria-labelledby="billing-renewal-title">
                  <h3 id="billing-renewal-title">Renovação automática</h3>
                  {scheduled ? (
                    <p>A renovação está desativada. Seu acesso continua até {periodEnds || 'o fim do período atual'}.</p>
                  ) : (
                    <>
                      <p>Desative a renovação para encerrar a assinatura no fim do período atual.</p>
                      <div className={styles.actions}>
                        <button type="button" className="button secondary" onClick={() => { setFeedback(null); setConfirmingId(confirming ? null : subscription.subscriptionId); }} aria-expanded={confirming} aria-controls="billing-renewal-confirmation" disabled={pending !== null || !online}>{confirming ? 'Voltar' : 'Desativar renovação'}</button>
                      </div>
                      <div id="billing-renewal-confirmation" className={styles.confirm} hidden={!confirming}>
                        <p>Seu acesso continua até {periodEnds || 'o fim do período atual'}.</p>
                        <div className={styles.actions}>
                          <button type="button" className="button danger" disabled={pending !== null || !online} onClick={() => void manage('cancel')}>{pending === 'cancel' ? 'Desativando…' : 'Confirmar cancelamento'}</button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              )}
            </div>
          )}
          {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
          <Link href="/support/ticket?queue=financeiro">Falar com o suporte financeiro</Link>
        </section>
        <AiAccessStatus showManageLink={false} />
        {offers.length > 0 && current && !current.error && !checkoutPending && ['not_found', 'canceled', 'incomplete_expired'].includes(status) && !user?.assinatura && (
          <section aria-labelledby="subscription-offers-title" className={styles.plans}>
            <h2 id="subscription-offers-title">{offerTitle}</h2>
            <div className="subscription-plan-grid">
              {offers.map((plan) => (
                <article className="subscription-plan-card" key={plan.id}>
                  <h3>{plan.name}</h3>
                  <p>{formatCurrency(plan.price)} {plan.interval}</p>
                  <ul className="subscription-plan-features">{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                  <SubscriptionCheckoutButton plan={plan.id} name={plan.name} />
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </PageShell>
  );
}
