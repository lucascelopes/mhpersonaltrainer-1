'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import PortalLoading from '@/components/PortalLoading';
import styles from './AuthGate.module.css';

export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading, role, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [studentViewportAllowed, setStudentViewportAllowed] = useState<boolean | null>(null);
  const [accessRecord, setAccessRecord] = useState<{ uid: string; suspended: boolean } | null>(null);
  const uid = user?.uid;

  useEffect(() => {
    if (!uid || !isAuthenticated) {
      setAccessRecord(null);
      return;
    }
    return onSnapshot(doc(db, 'users', uid), (snapshot) => {
      if (!snapshot.exists()) return;
      const value = snapshot.data().acessoSuspenso;
      setAccessRecord({ uid, suspended: value === true || value === 'true' || value === 1 });
    }, () => {
      // Keep the last known access status during a failed update.
    });
  }, [isAuthenticated, uid]);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      const redirect = pathname ? `?redirect=${encodeURIComponent(pathname)}` : '';
      const loginPath = pathname?.startsWith('/academy') ? '/academy-login' : '/login';
      router.replace(`${loginPath}${redirect}`);
    }
  }, [isAuthenticated, isLoading, pathname, router]);

  useEffect(() => {
    const updateViewport = () => {
      if (typeof window === 'undefined') return;
      setStudentViewportAllowed(window.innerWidth < 1000);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  if (isLoading || !isAuthenticated) {
    return <PortalLoading />;
  }

  const suspended = accessRecord?.uid === uid ? accessRecord?.suspended : user?.acessoSuspenso;
  if (suspended) {
    return (
      <main className={styles.accessNotice}>
        <section className={`card ${styles.accessCard}`} aria-labelledby="suspended-account-heading">
          <h1 id="suspended-account-heading">Acesso suspenso</h1>
          <p>
            {role === 'aluno'
              ? 'Entre em contato com seu personal ou com a academia responsável pela sua conta para pedir a reativação.'
              : 'Entre em contato com o responsável pela sua conta para pedir a reativação.'}
          </p>
          <p className="subtle">Se o acesso for reativado, o portal volta a abrir nesta tela.</p>
          <button type="button" className="button secondary" onClick={() => void logout()}>Sair da conta</button>
        </section>
      </main>
    );
  }

  if (role === 'aluno') {
    if (studentViewportAllowed === null) {
      return <PortalLoading message="Verificando dispositivo." />;
    }
    if (!studentViewportAllowed) {
      return (
        <div className="container" style={{ padding: '80px 0' }}>
          <div className="card">
            <h2>Acesso do aluno apenas no celular</h2>
            <p className="subtle" style={{ marginTop: 8 }}>
              Abra este painel em um dispositivo com largura menor que 1000px.
            </p>
            <button className="button" type="button" onClick={() => logout()} style={{ marginTop: 16 }}>
              Sair
            </button>
          </div>
        </div>
      );
    }
    return <Fragment key={user?.uid}>{children}</Fragment>;
  }

  return <Fragment key={user?.uid}>{children}</Fragment>;
}
