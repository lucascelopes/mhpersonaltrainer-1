'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { loginLinkWithRedirect } from '@/lib/authRedirect';
import styles from './AuthGate.module.css';

export default function AcademyGate({ children }: { children: ReactNode }) {
  const { role, isLoading } = useAuth();
  const pathname = usePathname();

  if (isLoading) {
    return (
      <div className="card" style={{ marginBottom: 24 }}>
        <h3>Carregando...</h3>
        <p className="subtle" style={{ marginTop: 6 }}>
          Validando acesso da academia.
        </p>
      </div>
    );
  }

  if (role !== 'academy') {
    const destination = typeof window === 'undefined'
      ? pathname
      : `${pathname}${window.location.search}${window.location.hash}`;
    return (
      <section className={`card ${styles.accessCard}`}>
        <h2>Área exclusiva para academias</h2>
        <p>Volte ao seu painel ou use uma conta de academia para continuar nesta página.</p>
        <div className={styles.noticeActions}>
          <Link href={role === 'admin' ? '/admin' : '/app'} className="button">Voltar ao meu painel</Link>
          <Link href={loginLinkWithRedirect('/academy-login', destination)} className="button secondary">
            Usar uma conta de academia
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <div className="academy-beta-banner">
        <span className="academy-beta-pill">Beta</span>
        <div className="academy-beta-text">
          <strong>Portal da academia em beta</strong>
          <span>Recursos podem mudar enquanto finalizamos a experiencia.</span>
        </div>
      </div>
      {children}
    </>
  );
}
