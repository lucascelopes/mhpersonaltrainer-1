'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { getNotificationAction } from '@/lib/notificationAction';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { db } from '@/lib/firebaseClient';
import { useAuth } from '@/lib/auth';
import { listenToNotificationsForUser, respondToSecurityLoginAlert } from '@/lib/services/notificationCenter';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import type { NotificationItem } from '@/lib/types/notification';
import styles from './page.module.css';

const cacheScope = 'notifications:history';
const INBOX_SYNC_TIMEOUT_MS = 8000;
const NOTIFICATIONS_PER_BATCH = 24;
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
  const [confirmedAttempt, setConfirmedAttempt] = useState<number>();
  const [error, setError] = useState(false);
  const [online, setOnline] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [recentOnly, setRecentOnly] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(NOTIFICATIONS_PER_BATCH);
  const [markingId, setMarkingId] = useState<string>();
  const [readError, setReadError] = useState('');
  const marking = useRef(false);
  const receipts = useCollectionData<{ id: string }>(
    ['users', ownerUid, 'notificationReads'],
    undefined,
    { confirmationTimeoutMs: INBOX_SYNC_TIMEOUT_MS },
  );
  const readIds = new Set(receipts.data.map((item) => item.id));
  const confirmed = confirmedAttempt === attempt;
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
    const timeout = window.setTimeout(() => setError(true), INBOX_SYNC_TIMEOUT_MS);
    const unsubscribe = listenToNotificationsForUser(ownerUid, (items) => {
      if (!active) return;
      window.clearTimeout(timeout);
      setError(false);
      setConfirmedAttempt(attempt);
      setRows(items);
      rememberMemoryList(ownerUid, cacheScope, items);
    }, {
      freshOnly: false,
      onError: (cause) => {
        if (!active) return;
        window.clearTimeout(timeout);
        if ('code' in cause && (cause.code === 'permission-denied' || cause.code === 'unauthenticated')) {
          forgetMemoryList(ownerUid, cacheScope);
          setRows(null);
        }
        setError(true);
      },
    });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribe();
    };
  }, [ownerUid, attempt]);

  const term = searchable(search.trim());
  const cutoff = Date.now() - weekMs;
  const filtered = (rows || []).filter((row) => {
    if (unreadOnly && readIds.has(row.id)) return false;
    if (recentOnly && !(row.data && row.data.getTime() >= cutoff)) return false;
    return !term || [row.titulo, row.descricao, row.tipo].some((value) => value && searchable(value).includes(term));
  });
  const visibleRows = filtered.slice(0, visibleCount);
  const markRead = async (id: string) => {
    if (!ownerUid || !online || !receipts.serverConfirmed || marking.current) return;
    marking.current = true;
    setMarkingId(id);
    setReadError('');
    try {
      await setDoc(doc(db, 'users', ownerUid, 'notificationReads', id), {
        readAt: serverTimestamp(),
      });
    } catch {
      setReadError('Não foi possível marcar como lida. Tente novamente.');
    } finally {
      marking.current = false;
      setMarkingId(undefined);
    }
  };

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
            <input type="search" value={search} onChange={(event) => {
              setSearch(event.target.value);
              setVisibleCount(NOTIFICATIONS_PER_BATCH);
            }} />
          </label>
          <div className="notifications-toggle" role="group" aria-label="Período">
            <button type="button" className={!recentOnly ? 'is-active' : ''} aria-pressed={!recentOnly} onClick={() => {
              if (recentOnly) setVisibleCount(NOTIFICATIONS_PER_BATCH);
              setRecentOnly(false);
            }}>
              Todas
            </button>
            <button type="button" className={recentOnly ? 'is-active' : ''} aria-pressed={recentOnly} onClick={() => {
              if (!recentOnly) setVisibleCount(NOTIFICATIONS_PER_BATCH);
              setRecentOnly(true);
            }}>
              Últimos 7 dias
            </button>
          </div>
          <button type="button" className="button secondary" aria-pressed={unreadOnly}
            disabled={!receipts.hasSnapshot} onClick={() => {
              setUnreadOnly((value) => !value);
              setVisibleCount(NOTIFICATIONS_PER_BATCH);
            }}>
            Só não lidas
          </button>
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
        {readError && <p role="alert">{readError}</p>}
        {online && receipts.error && (
          <div className="card" role="status">
            <p>Não foi possível sincronizar as notificações lidas.</p>
            <button type="button" className="button secondary" onClick={receipts.refresh}>Atualizar leituras</button>
          </div>
        )}
        {!confirmed && !rows && online && !error && <p className="subtle" role="status">Abrindo notificações…</p>}
        {confirmed && rows && !filtered.length && online && !error && (!unreadOnly || receipts.hasSnapshot) && (
          <div className="card" role="status">
            <h2>{term || recentOnly || unreadOnly ? 'Nenhuma notificação neste filtro' : 'Nenhuma notificação'}</h2>
            {(term || recentOnly || unreadOnly) && <button className="button secondary" type="button" onClick={() => {
              setSearch('');
              setRecentOnly(false);
              setUnreadOnly(false);
              setVisibleCount(NOTIFICATIONS_PER_BATCH);
            }}>Limpar filtros</button>}
          </div>
        )}
        {filtered.length > 0 && (
          <ul id="notification-history" className={styles.list} aria-label="Notificações recebidas">
            {visibleRows.map((row) => {
              const action = getNotificationAction(row, ownerUid, role);
              const unread = receipts.hasSnapshot && !readIds.has(row.id);
              return (
                <li key={row.id} className={unread ? styles.item + " " + styles.unread : styles.item}>
                  <div className={styles.meta}>
                    <span>{row.tipo || 'Sistema'}</span>
                    {row.data && <span>{formatDate(row.data)}</span>}
                    {unread && <span className={styles.unreadLabel}>Não lida</span>}
                  </div>
                  <h2>{row.titulo || 'Notificação'}</h2>
                  {row.descricao && <p className={styles.description}>{row.descricao}</p>}
                  {(action || unread) && (
                    <div className={styles.rowActions}>
                      {action && <Link className={`button secondary ${styles.action}`} href={action.href}>{action.label}</Link>}
                      {unread && (
                        <button type="button" className={`button secondary ${styles.action}`}
                          disabled={!online || !receipts.serverConfirmed || markingId !== undefined}
                          onClick={() => void markRead(row.id)}>
                          {markingId === row.id ? 'Salvando…' : 'Marcar como lida'}
                        </button>
                      )}
                    </div>
                  )}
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
        {filtered.length > NOTIFICATIONS_PER_BATCH && (
          <div className={styles.historyControls}>
            <span className="subtle" role="status">{visibleRows.length} de {filtered.length} notificações</span>
            {visibleRows.length < filtered.length && (
              <button type="button" className="button secondary" aria-controls="notification-history"
                onClick={() => setVisibleCount((count) => count + NOTIFICATIONS_PER_BATCH)}>
                Ver mais notificações
              </button>
            )}
          </div>
        )}
      </section>
    </PageShell>
  );
}
