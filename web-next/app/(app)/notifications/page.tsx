'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { getNotificationAction } from '@/lib/notificationAction';
import { formatDate } from '@/lib/firestoreHooks';
import { useAuth } from '@/lib/auth';
import { listenToNotificationsForUser, respondToSecurityLoginAlert } from '@/lib/services/notificationCenter';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import type { NotificationItem } from '@/lib/types/notification';
import styles from './page.module.css';

const cacheScope = 'notifications:history';
const weekMs = 7 * 24 * 60 * 60 * 1000;
const searchable = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function NotificationsPage() {
  const { user } = useAuth();
  return <NotificationInbox key={user?.uid} ownerUid={user?.uid || ''} />;
}

function NotificationInbox({ ownerUid }: { ownerUid: string }) {
  const { user, role, resetPassword, logout } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState(() => getCachedMemoryList<NotificationItem>(ownerUid, cacheScope));
  const [error, setError] = useState(false);
  const [online, setOnline] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [recentOnly, setRecentOnly] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const actionInProgress = useRef(false);

  useEffect(() => {
    const syncConnection = () => setOnline(navigator.onLine);
    syncConnection();
    const reconnect = () => {
      syncConnection();
      if (error) setAttempt((value) => value + 1);
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', syncConnection);
    return () => {
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', syncConnection);
    };
  }, [error]);

  useEffect(() => {
    if (!ownerUid) return;
    let active = true;
    setError(false);
    const unsubscribe = listenToNotificationsForUser(ownerUid, (items) => {
      if (!active) return;
      setRows(items);
      rememberMemoryList(ownerUid, cacheScope, items);
    }, {
      freshOnly: false,
      onError: (cause) => {
        if (!active) return;
        if ('code' in cause && (cause.code === 'permission-denied' || cause.code === 'unauthenticated')) {
          forgetMemoryList(ownerUid, cacheScope);
          setRows(null);
        }
        setError(true);
      },
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [ownerUid, attempt]);

  const term = searchable(search.trim());
  const cutoff = Date.now() - weekMs;
  const filtered = (rows || []).filter((row) => {
    if (recentOnly && !(row.data && row.data.getTime() >= cutoff)) return false;
    return !term || [row.titulo, row.descricao, row.tipo].some((value) => value && searchable(value).includes(term));
  });
  const handleSecurityDecision = async (row: NotificationItem, decision: 'confirmed' | 'denied') => {
    if (!user?.uid || !online || error || actionInProgress.current) return;
    if (decision === 'denied' && !window.confirm(
      'Confirmar “Não fui eu”? Vamos encerrar sua sessão e solicitar a recuperação da senha.'
    )) return;
    actionInProgress.current = true;
    setActionLoadingId(row.id);
    setActionError('');
    try {
      await respondToSecurityLoginAlert({ notificationId: row.id, userId: user.uid, decision });
      if (decision === 'denied') {
        const reset = user.email ? await resetPassword(user.email) : null;
        await logout();
        window.alert(reset?.success
          ? 'Login marcado como suspeito. A recuperação de senha foi solicitada e sua sessão foi encerrada.'
          : 'Login marcado como suspeito e sua sessão foi encerrada. Use “Esqueci minha senha” para recuperar o acesso.');
        router.replace('/login');
      }
    } catch {
      setActionError('Não foi possível concluir a ação. Tente novamente.');
    } finally {
      actionInProgress.current = false;
      setActionLoadingId(null);
    }
  };

  return (
    <PageShell title="Notificações">
      <section className={styles.inbox} aria-label="Caixa de entrada">
        <nav className={styles.links} aria-label="Opções de notificações">
          <Link className="button secondary" href="/profile/notifications">Preferências</Link>
          {role === 'admin' && <Link className="button secondary" href="/notifications/admin">Enviar notificação</Link>}
        </nav>
        <div className={styles.controls}>
          <label>
            Buscar notificações
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <div className="notifications-toggle" role="group" aria-label="Período">
            <button type="button" className={!recentOnly ? 'is-active' : ''} aria-pressed={!recentOnly} onClick={() => setRecentOnly(false)}>
              Todas
            </button>
            <button type="button" className={recentOnly ? 'is-active' : ''} aria-pressed={recentOnly} onClick={() => setRecentOnly(true)}>
              Últimos 7 dias
            </button>
          </div>
        </div>

        {(!online || error) && (
          <div className="card" role={error ? 'alert' : 'status'}>
            <p>{!online
              ? rows ? 'Sem conexão. Exibindo as notificações da última consulta.' : 'Conecte-se para consultar suas notificações.'
              : rows ? 'Não foi possível atualizar. Exibindo as notificações da última consulta.' : 'Não foi possível abrir as notificações.'}</p>
            {online && <button className="button secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Tentar novamente</button>}
          </div>
        )}
        {actionError && <p role="alert">{actionError}</p>}
        {!rows && online && !error && <p className="subtle" role="status">Abrindo notificações…</p>}
        {rows && !filtered.length && online && !error && (
          <div className="card" role="status">
            <h2>{term || recentOnly ? 'Nenhuma notificação neste filtro' : 'Nenhuma notificação'}</h2>
            {(term || recentOnly) && <button className="button secondary" type="button" onClick={() => {
              setSearch('');
              setRecentOnly(false);
            }}>Limpar filtros</button>}
          </div>
        )}
        {filtered.length > 0 && (
          <ul className={styles.list} aria-label="Notificações recebidas">
            {filtered.map((row) => {
              const action = getNotificationAction(row, ownerUid, role);
              return (
                <li key={row.id} className={styles.item}>
                  <div className={styles.meta}>
                    <span>{row.tipo || 'Sistema'}</span>
                    {row.data && <span>{formatDate(row.data)}</span>}
                  </div>
                  <h2>{row.titulo || 'Notificação'}</h2>
                  {row.descricao && <p className={styles.description}>{row.descricao}</p>}
                  {action && <Link className={`button secondary ${styles.action}`} href={action.href}>{action.label}</Link>}
                  {row.securityEvent && (
                    <div className="notifications-security-box">
                      {!row.securityStatus || row.securityStatus === 'pending' ? (
                        <div className="notifications-security-actions">
                          <button type="button" className="button secondary" disabled={!online || error || actionLoadingId !== null} onClick={() => void handleSecurityDecision(row, 'confirmed')}>
                            Fui eu
                          </button>
                          <button type="button" className="button" disabled={!online || error || actionLoadingId !== null} onClick={() => void handleSecurityDecision(row, 'denied')}>
                            Não fui eu
                          </button>
                        </div>
                      ) : (
                        <p className="notifications-security-status">
                          {row.securityStatus === 'confirmed' ? 'Login confirmado por você.' : 'Login marcado como suspeito.'}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </PageShell>
  );
}
