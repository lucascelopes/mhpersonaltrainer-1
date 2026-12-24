'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import PaymentLedger from './PaymentLedger';

export default function FinanceiroPage() {
  const { role, isLoading: authLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (authLoading) return;
    if (role === 'aluno') router.replace('/financeiro/aluno');
    if (role === 'academy') router.replace('/academy/billing');
    if (role === 'personal' || role === 'professor') router.replace('/financeiro/personal');
  }, [authLoading, role, router]);

  if (authLoading || role === 'aluno' || role === 'academy' || role === 'personal' || role === 'professor') {
    return (
      <PageShell title="Financeiro">
        <p className="subtle" role="status">Abrindo o financeiro do seu perfil...</p>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Financeiro administrativo"
      description="Consulte valores e status de cobranças por usuário."
    >
      <UserScopePicker />
      <PaymentLedger readOnly />
    </PageShell>
  );
}
