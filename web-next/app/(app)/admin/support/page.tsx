'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import AdminGate from '@/components/AdminGate';
import PageShell from '@/components/PageShell';
import { db } from '@/lib/firebaseClient';
import { useAuth } from '@/lib/auth';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { listenToSupportConversations } from '@/lib/services/chat';
import type { Conversation } from '@/lib/types/chat';
import styles from './page.module.css';

type TicketStatus = 'aberto' | 'em_andamento' | 'respondido' | 'resolvido';

type SupportTicketRow = {
  id: string;
  titulo?: string;
  texto?: string;
  categoria?: string;
  priority?: string;
  status?: string;
  resposta?: string;
  destino?: string;
  userId?: string;
  user?: { id?: string } | null;
  criadoPorNome?: string;
  respostaPorNome?: string;
  data?: unknown;
  d?: unknown;
  createdAt?: unknown;
  respostaEm?: unknown;
};

const PRIORITY_ORDER: Record<string, number> = {
  critica: 4,
  alta: 3,
  media: 2,
  baixa: 1,
};

const PRIORITY_LABEL = { critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa' };
const STATUS_LABEL: Record<TicketStatus, string> = {
  aberto: 'Aberto',
  em_andamento: 'Em andamento',
  respondido: 'Respondido',
  resolvido: 'Resolvido',
};

const normalizeText = (value?: string | null) =>
  String(value || '').trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const parseDate = (value: unknown): Date | null => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof (value as { toDate?: () => Date })?.toDate === 'function') {
    const parsed = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const normalizePriority = (value?: string | null): keyof typeof PRIORITY_LABEL => {
  const normalized = normalizeText(value);
  if (normalized === 'critica') return 'critica';
  if (normalized === 'alta') return 'alta';
  if (normalized === 'media') return 'media';
  return 'baixa';
};

const normalizeStatus = (ticket: SupportTicketRow): TicketStatus => {
  const status = String(ticket.status || '')
    .trim()
    .toLowerCase();
  if (status === 'resolvido' || status === 'fechado') return 'resolvido';
  if (status === 'respondido') return 'respondido';
  if (status === 'em_andamento' || status === 'em andamento') return 'em_andamento';
  if (String(ticket.resposta || '').trim()) return 'respondido';
  return 'aberto';
};

const queueLabel = (value?: string | null) => {
  const normalized = normalizeText(value);
  if (normalized === 'tecnico') return 'Técnico';
  if (normalized === 'financeiro') return 'Financeiro';
  if (normalized === 'produto') return 'Produto';
  return 'Administração';
};

function SupportConversationQueue() {
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => listenToSupportConversations((items, fromCache, loadError) => {
    if (loadError) {
      setError(true);
      setLoading(false);
      return;
    }
    if (fromCache && !items.length) return;
    setThreads(items.filter((thread) => thread.lastMessage?.content));
    setLoading(false);
    setError(false);
  }), [attempt]);

  return (
    <section className={`card ${styles.conversationQueue}`} aria-labelledby="support-conversations">
      <h2 id="support-conversations">Conversas de suporte</h2>
      {loading && <p role="status">Buscando conversas…</p>}
      {error && (
        <div>
          <p role="alert">Não foi possível consultar as conversas.</p>
          <button type="button" className="button secondary" onClick={() => {
            setLoading(true);
            setError(false);
            setAttempt((value) => value + 1);
          }}>Tentar novamente</button>
        </div>
      )}
      {!loading && !error && !threads.length && <p>Nenhuma mensagem de suporte recebida.</p>}
      {threads.length > 0 && (
        <ul>
          {threads.map((thread) => {
            const requester = thread.participants.find((id) => id !== 'support');
            const name = requester ? thread.participantInfo?.[requester]?.name : undefined;
            const count = thread.unreadCount?.support || 0;
            return (
              <li key={thread.id}>
                <Link href={'/chat/' + encodeURIComponent(thread.id)}>
                  <strong>{name || 'Solicitante'}</strong>
                  <span>{thread.lastMessage?.content}</span>
                  {count > 0 && <span>{count} {count === 1 ? 'não lida' : 'não lidas'}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function AdminSupportPage() {
  const { user } = useAuth();
  const { data, loading, error } = useCollectionData<SupportTicketRow>(['supporte']);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [queueFilter, setQueueFilter] = useState<'all' | 'administrativo' | 'financeiro' | 'tecnico' | 'produto'>(
    'all'
  );
  const [selectedId, setSelectedId] = useState('');
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ticketId: string; text: string; error?: boolean } | null>(null);

  const normalized = useMemo(() => {
    return data
      .map((ticket) => {
        const createdDate =
          parseDate(ticket.data) || parseDate(ticket.d) || parseDate(ticket.createdAt) || null;
        return {
          ...ticket,
          normalizedPriority: normalizePriority(ticket.priority),
          normalizedStatus: normalizeStatus(ticket),
          createdDate,
        };
      })
      .sort((a, b) => {
        const aTime = a.createdDate?.getTime() || 0;
        const bTime = b.createdDate?.getTime() || 0;
        if (aTime !== bTime) return bTime - aTime;
        return PRIORITY_ORDER[b.normalizedPriority] - PRIORITY_ORDER[a.normalizedPriority];
      });
  }, [data]);

  const stats = useMemo(() => {
    const total = normalized.length;
    const aberto = normalized.filter((item) => item.normalizedStatus === 'aberto').length;
    const andamento = normalized.filter((item) => item.normalizedStatus === 'em_andamento').length;
    const resolvido = normalized.filter((item) => item.normalizedStatus === 'resolvido').length;
    return { total, aberto, andamento, resolvido };
  }, [normalized]);

  const filtered = useMemo(() => {
    const term = normalizeText(query);
    return normalized.filter((ticket) => {
      if (statusFilter !== 'all' && ticket.normalizedStatus !== statusFilter) return false;
      if (queueFilter !== 'all' && normalizeText(ticket.destino || 'administrativo') !== queueFilter) {
        return false;
      }
      if (!term) return true;
      return [ticket.titulo, ticket.texto, ticket.categoria, ticket.criadoPorNome, ticket.userId, ticket.user?.id]
        .some((value) => normalizeText(value).includes(term));
    });
  }, [normalized, query, statusFilter, queueFilter]);

  const selected = useMemo(() => {
    return filtered.find((ticket) => ticket.id === selectedId) || filtered[0] || null;
  }, [filtered, selectedId]);
  const responseText = selected ? (responseDrafts[selected.id] ?? selected.resposta ?? '') : '';
  const ticketFeedback = feedback && feedback.ticketId === selected?.id ? feedback : null;
  const hasTicketTotals = normalized.length > 0 || (!loading && !error);

  const selectTicket = (ticket: (typeof normalized)[number]) => {
    setSelectedId(ticket.id);
    setFeedback(null);
  };

  const updateTicket = async (status: TicketStatus) => {
    const reply = responseText.trim();
    if (!selected || !user?.uid || saving || (status === 'respondido' && !reply)) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        status,
        updatedAt: serverTimestamp(),
      };
      if (status === 'respondido') {
        payload.resposta = reply;
        payload.respostaPor = user.uid;
        payload.respostaPorNome = user.displayName || user.email || 'Admin';
        payload.respostaEm = serverTimestamp();
      }
      await updateDoc(doc(db, 'supporte', selected.id), payload);
      setFeedback({
        ticketId: selected.id,
        text: status === 'respondido' ? 'Resposta enviada.' : `Chamado atualizado para ${STATUS_LABEL[status].toLowerCase()}.`,
      });
    } catch (errorSave) {
      console.error('Erro ao atualizar ticket:', errorSave);
      setFeedback({ ticketId: selected.id, text: 'Não foi possível atualizar o chamado agora.', error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      title="Suporte administrativo"
      description="Acompanhe chamados, responda aos usuários e atualize o status de cada solicitação."
      breadcrumbs={[
        { label: 'Admin', href: '/admin' },
        { label: 'Suporte' },
      ]}
      actions={[{ label: 'Central de suporte', href: '/support' }]}
    >
      <AdminGate>
        <section className={styles.wrap}>
          <SupportConversationQueue />
          <header className={styles.hero}>
            <h2>Chamados de suporte</h2>
            <div className={styles.stats}>
              <article>
                <span>Total</span>
                <strong>{hasTicketTotals ? stats.total : '—'}</strong>
              </article>
              <article>
                <span>Abertos</span>
                <strong>{hasTicketTotals ? stats.aberto : '—'}</strong>
              </article>
              <article>
                <span>Em andamento</span>
                <strong>{hasTicketTotals ? stats.andamento : '—'}</strong>
              </article>
              <article>
                <span>Resolvidos</span>
                <strong>{hasTicketTotals ? stats.resolvido : '—'}</strong>
              </article>
            </div>
          </header>

          <div className={styles.controls}>
            <input
              type="search"
              aria-label="Buscar chamados"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Título, descrição, categoria ou usuário"
            />
            <select aria-label="Filtrar por status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
              <option value="all">Todos os status</option>
              <option value="aberto">Abertos</option>
              <option value="em_andamento">Em andamento</option>
              <option value="respondido">Respondidos</option>
              <option value="resolvido">Resolvidos</option>
            </select>
            <select aria-label="Filtrar por fila" value={queueFilter} onChange={(event) => setQueueFilter(event.target.value as typeof queueFilter)}>
              <option value="all">Todas as filas</option>
              <option value="administrativo">Administração</option>
              <option value="financeiro">Financeiro</option>
              <option value="tecnico">Técnico</option>
              <option value="produto">Produto</option>
            </select>
          </div>

          {error && <p className={styles.error} role="alert">Não foi possível atualizar a lista de chamados.</p>}

          <div className={styles.grid}>
            <div className={styles.list}>
              {loading && !filtered.length ? <p className="subtle" role="status">Buscando chamados…</p> : null}
              {!loading && !error && !filtered.length ? (
                <div className={styles.empty}>
                  <h3>Nenhum chamado encontrado</h3>
                  <p>Ajuste os filtros ou aguarde novos chamados.</p>
                </div>
              ) : null}
              {filtered.map((ticket) => {
                const priority = ticket.normalizedPriority;
                const status = ticket.normalizedStatus;
                const requester = ticket.criadoPorNome || ticket.userId || ticket.user?.id || 'Sem usuário';
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    className={`${styles.item} ${selected?.id === ticket.id ? styles.itemActive : ''}`}
                    onClick={() => selectTicket(ticket)}
                  >
                    <div className={styles.itemTop}>
                      <strong>{ticket.titulo || 'Chamado sem título'}</strong>
                      <span className={`${styles.badge} ${styles[`priority_${priority}`]}`}>{PRIORITY_LABEL[priority]}</span>
                    </div>
                    <p>{ticket.texto || 'Sem descrição.'}</p>
                    <div className={styles.itemMeta}>
                      <span>{queueLabel(ticket.destino)}</span>
                      <span className={`${styles.badge} ${styles[`status_${status}`]}`}>
                        {STATUS_LABEL[status]}
                      </span>
                      <span>{formatDate(ticket.createdDate)}</span>
                      <span>{requester}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <aside className={styles.detail}>
              {!selected ? (
                <div className={styles.empty}>
                  <h3>Selecione um chamado</h3>
                  <p>Escolha um chamado na lista para responder.</p>
                </div>
              ) : (
                <>
                  <div className={styles.detailHead}>
                    <div>
                      <h3>{selected.titulo || 'Chamado sem título'}</h3>
                      <p>{selected.texto || 'Sem descrição.'}</p>
                    </div>
                    <div className={styles.detailBadges}>
                      <span className={`${styles.badge} ${styles[`priority_${selected.normalizedPriority}`]}`}>
                        {PRIORITY_LABEL[selected.normalizedPriority]}
                      </span>
                      <span className={`${styles.badge} ${styles[`status_${selected.normalizedStatus}`]}`}>
                        {STATUS_LABEL[selected.normalizedStatus]}
                      </span>
                    </div>
                  </div>

                  <div className={styles.detailMeta}>
                    <div>
                      <span>Fila</span>
                      <strong>{queueLabel(selected.destino)}</strong>
                    </div>
                    <div>
                      <span>Categoria</span>
                      <strong>{selected.categoria || 'Sem categoria'}</strong>
                    </div>
                    <div>
                      <span>Abertura</span>
                      <strong>{formatDate(selected.createdDate)}</strong>
                    </div>
                    <div>
                      <span>Solicitante</span>
                      <strong>{selected.criadoPorNome || selected.userId || selected.user?.id || '-'}</strong>
                    </div>
                  </div>

                  <label className={styles.replyLabel}>
                    Resposta do admin
                    <textarea
                      rows={8}
                      value={responseText}
                      onChange={(event) => setResponseDrafts((drafts) => ({
                        ...drafts,
                        [selected.id]: event.target.value,
                      }))}
                      placeholder="Escreva a resposta para o usuário."
                    />
                  </label>

                  {ticketFeedback && (
                    <p className={ticketFeedback.error ? styles.error : styles.success} role={ticketFeedback.error ? 'alert' : 'status'}>
                      {ticketFeedback.text}
                    </p>
                  )}
                  {saving && <p className="subtle" role="status">Salvando…</p>}

                  <div className={styles.actions}>
                    <button className="button" type="button" disabled={saving || !responseText.trim()} onClick={() => updateTicket('respondido')}>
                      Enviar resposta
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={saving}
                      onClick={() => updateTicket('em_andamento')}
                    >
                      Marcar em andamento
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={saving}
                      onClick={() => updateTicket('resolvido')}
                    >
                      Resolver chamado
                    </button>
                    <Link className="button secondary" href="/chat">
                      Abrir chat
                    </Link>
                  </div>
                </>
              )}
            </aside>
          </div>
        </section>
      </AdminGate>
    </PageShell>
  );
}
