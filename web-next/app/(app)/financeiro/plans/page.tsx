'use client';

import Link from 'next/link';
import PageShell from '@/components/PageShell';
import SubscriptionCheckoutButton from '@/components/SubscriptionCheckoutButton';
import { useAuth } from '@/lib/auth';
import { formatCurrency, getSubscriptionOffers } from '@/lib/services/payments';
import styles from './page.module.css';

export default function FinancePlansPage() {
  const { role, user } = useAuth();
  const offers = getSubscriptionOffers(role);
  const isStudent = role === 'aluno';

  return (
    <PageShell
      title={isStudent ? 'Plano do aluno' : 'Planos de assinatura'}
      breadcrumbs={[{ label: 'Financeiro', href: '/financeiro' }]}
    >
      <div className={`subscription-plans ${styles.page}`}>
        <section className="portal-card portal-card--highlight subscription-hero">
          <div className="subscription-hero-copy">
            <h2>{isStudent ? 'Assistente para seus treinos' : 'Sua assinatura'}</h2>
            {offers.length === 0 && <p className="subtle">Nenhum plano disponível para este perfil.</p>}
            <div className="subscription-hero-actions">
              <Link href="/financeiro/subscription" className="button secondary">
                Ver minha assinatura
              </Link>
              <Link href="/support/ticket" className="button">
                Preciso de ajuda
              </Link>
            </div>
          </div>
        </section>

        {offers.length > 0 && (
          <div className="subscription-plan-grid">
            {offers.map((plan) => (
              <article key={plan.id} className={`subscription-plan-card ${plan.highlight ? 'is-featured' : ''}`}>
                <div className="subscription-plan-header">
                  <strong>{plan.name}</strong>
                  <span>{formatCurrency(plan.price)} {plan.interval}</span>
                </div>
                <ul className="subscription-plan-features">
                  {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
                {!user?.assinatura && <SubscriptionCheckoutButton plan={plan.id} name={plan.name} />}
              </article>
            ))}
          </div>
        )}
      </div>
    </PageShell>
  );
}
