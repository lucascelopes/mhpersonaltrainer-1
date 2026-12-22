'use client';

import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import PaymentLedger from '../PaymentLedger';

export default function FinanceiroAlunoPage() {
  const { role } = useAuth();

  return (
    <PageShell
      title="Financeiro do aluno"
      description="Consulte suas cobranças e acesse os links de pagamento."
      breadcrumbs={[{ label: 'Painel', href: '/app' }]}
    >
      <UserScopePicker />
      <PaymentLedger readOnly={role === 'admin'} />
    </PageShell>
  );
}
