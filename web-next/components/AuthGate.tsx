'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { loginLinkWithRedirect } from '@/lib/authRedirect';
import PortalLoading from '@/components/PortalLoading';
import styles from './AuthGate.module.css';

export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading, hasProfileError, role, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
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
    if (isLoading || hasProfileError) return;
    if (!isAuthenticated) {
      const { pathname: currentPath, search, hash } = window.location;
      const loginPath = currentPath === '/academy' || currentPath.startsWith('/academy/') ? '/academy-login' : '/login';
      router.replace(loginLinkWithRedirect(loginPath, currentPath + search + hash));
    }
  }, [isAuthenticated, isLoading, hasProfileError, pathname, router]);

  if (hasProfileError) {
    return (
      <main className={styles.accessNotice}>
        <section className={`card ${styles.accessCard}`} aria-labelledby="profile-unavailable-heading">
          <h1 id="profile-unavailable-heading">Não foi possível verificar seu acesso</h1>
          <p>Tente novamente para continuar nesta página.</p>
          <button type="button" className="button secondary" onClick={() => window.location.reload()}>
            Tentar novamente
          </button>
        </section>
      </main>
    );
  }

  if (isLoading || !isAuthenticated) {
    return <PortalLoading message={isLoading ? 'Abrindo sua sessão…' : 'Abrindo o login…'} />;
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

  return <Fragment key={user?.uid}>{children}</Fragment>;
}
