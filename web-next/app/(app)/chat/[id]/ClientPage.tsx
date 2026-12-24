'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { firestoreHelpers, useCollectionData } from '@/lib/firestoreHooks';
import { readChatInput, rememberChatInput } from '@/lib/chatSession';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import { fetchConversation, markConversationAsRead, sendMessage } from '@/lib/services/chat';

interface MessageRow {
  id: string;
  senderId?: string;
  senderName?: string;
  senderPhoto?: string;
  content?: string;
  createdAt?: unknown;
}

const buildDayKey = (value?: Date) => {
  if (!value) return '';
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatDayLabel = (value?: Date) => {
  if (!value) return '';
  const now = new Date();
  const sameYear = value.getFullYear() === now.getFullYear();
  const formatter = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return formatter.format(value);
};

const formatTime = (value?: Date) => {
  if (!value) return '--';
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(value);
};

const resolveDate = (value?: unknown) => {
  if (!value) return undefined;
  if (value instanceof Date) return value;
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const getInitial = (name?: string) => {
  if (!name) return '?';
  return name.trim().charAt(0).toUpperCase() || '?';
};

const IconBack = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

const IconSend = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M3 11.5l18-8-6.5 18-2.7-7.3L3 11.5z" />
  </svg>
);

export default function ChatDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const conversationId = exportedRouteId(pathname, '/chat', params.id);
  return <ConversationDetail key={JSON.stringify([user?.uid, conversationId])} conversationId={conversationId} />;
}

function ConversationDetail({ conversationId }: { conversationId: string }) {
  const { user, role } = useAuth();
  const router = useRouter();
  const isStudent = role === 'aluno';
  const uid = user?.uid || '';
  const draftKey = uid && conversationId ? JSON.stringify(['chat-draft', uid, conversationId]) : '';
  const threadScope = `chat:messages:${conversationId}`;

  const messagesQuery = useMemo(() => [firestoreHelpers.orderBy('createdAt', 'asc')], []);
  const { data, loading, error, online, hasSnapshot, pendingWrites, refresh } = useCollectionData<MessageRow>(['conversations', conversationId, 'messages'], messagesQuery);
  const denied = Boolean(error && 'code' in error && (error.code === 'permission-denied' || error.code === 'unauthenticated'));
  const [cached] = useState(() => getCachedMemoryList<MessageRow>(uid, threadScope) || []);
  const messages = denied ? [] : hasSnapshot ? data : cached;
  const [message, setMessage] = useState(() => readChatInput(draftKey));
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [header, setHeader] = useState<{ scope: string; name: string; avatar?: string; support: boolean } | null>(null);
  const scope = user?.uid + ':' + conversationId;
  const headerName = header?.scope === scope ? header.name : 'Conversa';
  const headerAvatar = header?.scope === scope ? header.avatar : undefined;
  const waitingForAdminContact = role === 'admin' && header?.scope !== scope;
  const isSupportAnswer = role === 'admin' && header?.scope === scope && header.support;
  const threadRef = useRef<HTMLDivElement>(null);
  const atLatest = useRef(true);
  const [hasNewer, setHasNewer] = useState(false);
  const pending = useRef(false);
  const latestId = messages.at(-1)?.id;
  const canSend = online && !error && hasSnapshot && !waitingForAdminContact;

  const changeMessage = (value: string) => {
    setMessage(value);
    rememberChatInput(draftKey, value);
    setSendError('');
  };

  useEffect(() => {
    if (!user?.uid || !conversationId) return;
    let current = true;
    const uid = user.uid;
    void fetchConversation(conversationId).then((conversation) => {
      if (!current || !conversation) return;
      const support = conversation.type === 'support' || conversation.participants.includes('support');
      const otherId = conversation.participants.find((item) => item !== uid && (role !== 'admin' || item !== 'support'));
      const participant = otherId ? conversation.participantInfo?.[otherId] : undefined;
      const name = participant?.name || (conversation.type === 'support' ? 'Suporte MH' : 'Conversa');
      setHeader({ scope, name, avatar: participant?.photoUrl, support });
    }).catch(() => {});
    return () => { current = false; };
  }, [conversationId, user?.uid, scope, role]);

  useEffect(() => {
    if (!uid || !conversationId) return;
    if (denied) {
      forgetMemoryList(uid, threadScope);
      return;
    }
    if (hasSnapshot && !error && !pendingWrites) {
      rememberMemoryList(uid, threadScope, data.slice(-25).map((row) => ({
        id: row.id, senderId: row.senderId, senderName: row.senderName,
        content: row.content, createdAt: resolveDate(row.createdAt),
      })));
    }
  }, [conversationId, data, denied, error, hasSnapshot, pendingWrites, threadScope, uid]);

  useEffect(() => {
    if (!user?.uid || !conversationId || !online || !hasSnapshot || error || hasNewer || !atLatest.current) return;
    if (role === 'admin' && header?.scope !== scope) return;
    void markConversationAsRead(conversationId, isSupportAnswer ? 'support' : user.uid);
  }, [conversationId, latestId, user?.uid, isSupportAnswer, role, header?.scope, scope, online, hasSnapshot, error, hasNewer]);

  const goToLatest = () => {
    if (!threadRef.current) return;
    threadRef.current.scrollTop = threadRef.current.scrollHeight;
    atLatest.current = true;
    setHasNewer(false);
  };

  const trackScroll = () => {
    const thread = threadRef.current;
    if (!thread) return;
    atLatest.current = thread.scrollHeight - thread.scrollTop - thread.clientHeight <= 56;
    if (atLatest.current) setHasNewer(false);
  };

  useEffect(() => {
    if (!latestId || !threadRef.current) return;
    if (atLatest.current) goToLatest();
    else setHasNewer(true);
  }, [latestId]);

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    if (!user?.uid || !message.trim() || pending.current || !canSend) return;
    if (!navigator.onLine) {
      setSendError('Sem conexão. Sua mensagem continua no campo.');
      return;
    }
    pending.current = true;
    setSending(true);
    setSendError('');
    try {
      await sendMessage({
        conversationId,
        senderId: user.uid,
        senderName: isSupportAnswer ? 'Suporte MH' : user.displayName,
        senderPhoto: isSupportAnswer ? undefined : user.photoUrl,
        content: message.trim(),
      });
      changeMessage('');
      goToLatest();
    } catch {
      setSendError('Não foi possível enviar. Sua mensagem continua no campo.');
    } finally {
      pending.current = false;
      setSending(false);
    }
  };

  const syncNotice = (error || !online) && (
    <div className="chat-sync-notice" role="status">
      <p>{!online ? 'Sem conexão para atualizar esta conversa.' : 'Não foi possível atualizar as mensagens.'}
        {messages.length > 0 && ' Mostrando as últimas mensagens disponíveis.'}</p>
      <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
    </div>
  );
  const newerAction = hasNewer && (
    <button type="button" className="button secondary chat-latest-button" onClick={goToLatest}>Ver mensagens recentes</button>
  );

  if (isStudent) {
    return (
      <section className="student-chat-detail">
        <header className="student-chat-detail-header">
          <button type="button" className="student-chat-back" aria-label="Voltar às conversas" onClick={() => router.push('/chat')}>
            <IconBack />
          </button>
          <div className="student-chat-detail-avatar">
            {headerAvatar ? (
              <img src={headerAvatar} alt={headerName} />
            ) : (
              <span>{getInitial(headerName)}</span>
            )}
          </div>
          <div className="student-chat-detail-meta">
            <strong>{headerName}</strong>
            <span>{online ? 'Conversa em tempo real' : 'Sem conexão'}</span>
          </div>
        </header>

        {syncNotice}
        <div className="student-chat-detail-thread" ref={threadRef} onScroll={trackScroll}>
          {messages.length ? (
            messages.map((row, index) => {
              const createdAt = resolveDate(row.createdAt);
              const dayKey = buildDayKey(createdAt);
              const previousDate = resolveDate(messages[index - 1]?.createdAt);
              const previousKey = buildDayKey(previousDate);
              const showDay = index === 0 || dayKey !== previousKey;
              const isOwn = row.senderId === user?.uid;
              return (
                <Fragment key={row.id}>
                  {showDay ? <div className="student-chat-day">{formatDayLabel(createdAt)}</div> : null}
                  <div className={`student-chat-bubble${isOwn ? ' is-own' : ''}`}>
                    {!isOwn ? <strong>{row.senderName || headerName}</strong> : null}
                    <p>{row.content || ''}</p>
                    <span>{formatTime(createdAt)}</span>
                  </div>
                </Fragment>
              );
            })
          ) : !error && online && (
            <div className="student-empty-state">
              <p role={loading ? 'status' : undefined}>
                {loading ? 'Buscando mensagens…' : 'Nenhuma mensagem ainda.'}
              </p>
            </div>
          )}
        </div>

        {newerAction}
        {sendError && <p role="alert">{sendError}</p>}
        <form className="student-chat-compose" onSubmit={handleSend}>
          <input
            type="text"
            placeholder="Digite sua mensagem..."
            aria-label="Mensagem"
            value={message}
            disabled={sending || denied}
            onChange={(event) => changeMessage(event.target.value)}
          />
          <button type="submit" aria-label="Enviar mensagem" disabled={sending || !canSend || !message.trim()}>
            <IconSend />
          </button>
        </form>
      </section>
    );
  }

  return (
    <PageShell
      title={headerName}
      breadcrumbs={[isSupportAnswer ? { label: 'Suporte', href: '/admin/support' } : { label: 'Chat', href: '/chat' }]}
    >
      {syncNotice}
      <div className="card chat-portal-thread" ref={threadRef} onScroll={trackScroll}>
        {messages.length ? (
          messages.map((item, index) => {
            const createdAt = resolveDate(item.createdAt);
            const dayKey = buildDayKey(createdAt);
            const previousDate = resolveDate(messages[index - 1]?.createdAt);
            const previousKey = buildDayKey(previousDate);
            const showDay = index === 0 || dayKey !== previousKey;
            return (
              <Fragment key={item.id}>
                {showDay && <div className="chat-date-divider">{formatDayLabel(createdAt)}</div>}
                <div className="card chat-message-card">
                  <strong>{item.senderName || 'Usuario'}</strong>
                  <p className="subtle" style={{ marginTop: 6 }}>
                    {item.content}
                  </p>
                  <p className="subtle" style={{ marginTop: 6 }}>
                    {formatTime(createdAt)}
                  </p>
                </div>
              </Fragment>
            );
          })
        ) : !error && online && (
          <p className="subtle" role={loading ? 'status' : undefined}>
            {loading ? 'Buscando mensagens…' : 'Sem mensagens ainda.'}
          </p>
        )}
      </div>
      {newerAction}
      {sendError && <p role="alert">{sendError}</p>}
      <form style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', gap: 12 }} onSubmit={handleSend}>
        <input
          type="text"
          placeholder="Digite sua mensagem"
          aria-label="Mensagem"
          value={message}
          disabled={sending || denied}
          onChange={(event) => changeMessage(event.target.value)}
          style={{ flex: '1 1 12rem', minWidth: 0, padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}
        />
        <button className="button" type="submit" disabled={sending || !canSend || !message.trim()}>
          {sending ? 'Enviando...' : 'Enviar'}
        </button>
      </form>
    </PageShell>
  );
}
