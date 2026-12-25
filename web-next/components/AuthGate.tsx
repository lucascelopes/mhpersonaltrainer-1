'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { loginLinkWithRedirect } from '@/lib/authRedirect';
import PortalLoading from '@/components/PortalLoading';
import styles from './AuthGate.module.css';

const SLOW_SESSION_CHECK_MS = 8000;

export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading, hasProfileError, role, logout, retryProfile } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [accessRecord, setAccessRecord] = useState<{ uid: string; suspended: boolean } | null>(null);
  const uid = user?.uid;
  const checking = useRef(false);
  const [profileRetry, setProfileRetry] = useState<'idle' | 'offline' | 'checking' | 'failed'>('idle');
  const [slowCheck, setSlowCheck] = useState(false);
  const checkingSession = isLoading || (hasProfileError && profileRetry === 'checking');

  useEffect(() => {
    setSlowCheck(false);
    if (!checkingSession) return;
    const timeout = window.setTimeout(() => setSlowCheck(true), SLOW_SESSION_CHECK_MS);
    return () => window.clearTimeout(timeout);
  }, [checkingSession]);

  const retry = useCallback(async () => {
    if (checking.current) return;
    if (!navigator.onLine) {
      setProfileRetry('offline');
      return;
    }
    checking.current = true;
    setProfileRetry('checking');
    try {
      await retryProfile();
      setProfileRetry('idle');
    } catch {
      setProfileRetry('failed');
    } finally {
      checking.current = false;
    }
  }, [retryProfile]);

  useEffect(() => {
    if (!hasProfileError) return;
    const reconnect = () => { void retry(); };
    const disconnect = () => setProfileRetry('offline');
    if (!navigator.onLine) disconnect();
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', disconnect);
    return () => {
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', disconnect);
    };
  }, [hasProfileError, retry]);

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

  if (checkingSession && slowCheck) {
    return (
      <main className={styles.accessNotice}>
        <section className={`card ${styles.accessCard}`} aria-labelledby="session-slow-heading">
          <h1 id="session-slow-heading">A sessão está demorando para abrir</h1>
          <p role="status">Ainda estamos verificando seu acesso. Você pode aguardar ou recarregar esta página.</p>
          <button type="button" className="button primary" onClick={() => window.location.reload()}>
            Recarregar página
          </button>
        </section>
      </main>
    );
  }

  if (hasProfileError) {
    return (
      <main className={styles.accessNotice}>
        <section className={`card ${styles.accessCard}`} aria-labelledby="profile-unavailable-heading">
          <h1 id="profile-unavailable-heading">Não foi possível verificar seu acesso</h1>
          <p role="status">
            {profileRetry === 'offline' ? 'Sem conexão. Vamos verificar assim que a internet voltar.'
              : profileRetry === 'checking' ? 'Verificando seu perfil no Firebase…'
              : profileRetry === 'failed' ? 'A verificação ainda está indisponível. Tente novamente ou entre em outra conta.'
              : 'Tente novamente para continuar nesta página.'}
          </p>
          <div className={styles.noticeActions}>
            <button type="button" className="button primary" onClick={() => void retry()} disabled={profileRetry === 'checking' || profileRetry === 'offline'}>
              {profileRetry === 'checking' ? 'Verificando…' : 'Tentar novamente'}
            </button>
            <button type="button" className="button secondary" onClick={() => void logout()}>Sair da conta</button>
          </div>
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
