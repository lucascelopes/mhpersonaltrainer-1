'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';

export default function PersonalWorkspaceGate({ children }: { children: ReactNode }) {
  const { role, isLoading } = useAuth();

  if (isLoading) return <p className="card" role="status">Verificando acesso…</p>;
  if (role === 'personal' || role === 'professor') return <>{children}</>;

  return (
    <section className="card">
      <h1>Área do personal</h1>
      <p>Esta área está disponível para contas de personal trainer.</p>
      <Link href="/app" className="button secondary">Voltar ao início</Link>
    </section>
  );
}
