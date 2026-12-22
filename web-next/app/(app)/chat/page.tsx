'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { firestoreHelpers, formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { ensureConversation, findPersonalByCode, listenToConversations } from '@/lib/services/chat';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import { readChatInput, rememberChatInput } from '@/lib/chatSession';
import type { Conversation } from '@/lib/types/chat';

interface ConversationRow {
  id: string;
  lastMessage?: string;
  updatedAt?: unknown;
  lastMessageAt?: unknown;
  type?: string;
  participants?: string[];
  participantInfo?: Record<string, { name?: string; photoUrl?: string }>;
}

interface StudentConversationItem {
  id: string;
  conversationId?: string;
  name: string;
  avatar?: string;
  lastMessage?: string;
  time?: string;
  lastMessageAt?: Date;
  unreadCount?: number;
  isSupport?: boolean;
}

const supportContact: StudentConversationItem = {
  id: 'support',
  name: 'Suporte MH',
  isSupport: true,
};

const formatChatTime = (value?: Date) => {
  if (!value) return '';
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(value);
};

const getInitial = (name?: string) => {
  if (!name) return '?';
  return name.trim().charAt(0).toUpperCase() || '?';
};

const normalizeSearch = (value: string) => value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

const IconSearch = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

const IconSpark = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M12 3l1.8 4.6L18 9.3l-4.2 1.7L12 16l-1.8-5-4.2-1.7 4.2-1.7L12 3z" />
    <path d="M5 17l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />
  </svg>
);

export default function ChatPage() {
  const { user, role } = useAuth();
  const router = useRouter();
  const isStudent = role === 'aluno';
  const searchKey = user?.uid ? JSON.stringify(['chat-search', user.uid]) : '';
  const [search, setSearch] = useState(() => readChatInput(searchKey));
  const changeSearch = (value: string) => {
    setSearch(value);
    rememberChatInput(searchKey, value);
  };
  const [openingId, setOpeningId] = useState('');
  const [openError, setOpenError] = useState('');
  const conversationScope = 'chat:student-conversations';
  const contactScope = `chat:personal:${user?.personalAccountId || user?.codigoPersonal || ''}`;
  const linkedPersonalContact = user?.personalAccountId
    ? { id: user.personalAccountId, name: user.nameDoSeuPersonal || 'Personal' }
    : null;
  const [studentConversations, setStudentConversations] = useState<Conversation[]>(() => user?.uid ? getCachedMemoryList<Conversation>(user.uid, conversationScope) || [] : []);
  const [conversationsOwner, setConversationsOwner] = useState(user?.uid || '');
  const [studentPersonalContact, setStudentPersonalContact] = useState<StudentConversationItem | null>(() => user?.uid ? getCachedMemoryList<StudentConversationItem>(user.uid, contactScope)?.[0] || linkedPersonalContact : null);
  const [contactOwner, setContactOwner] = useState(user?.uid || '');
  const [contactCode, setContactCode] = useState(user?.codigoPersonal);
  const [contactPersonalId, setContactPersonalId] = useState(user?.personalAccountId);
  const visibleConversations = conversationsOwner === (user?.uid || '') ? studentConversations : [];
  const visiblePersonalContact = contactOwner === (user?.uid || '') && contactCode === user?.codigoPersonal && contactPersonalId === user?.personalAccountId ? studentPersonalContact : null;

  const constraints = useMemo(
    () => (user?.uid ? [firestoreHelpers.where('participants', 'array-contains', user.uid)] : []),
    [user?.uid]
  );
  const { data: portalConversations, loading: portalLoading, error: portalError, refresh: refreshPortal } = useCollectionData<ConversationRow>(
    user?.uid && !isStudent ? ['conversations'] : [], constraints,
  );
  const term = normalizeSearch(search);
  const portalRows = portalConversations.filter((row) => {
    if (!term) return true;
    const contactId = row.participants?.find((id) => id !== user?.uid);
    const name = contactId ? row.participantInfo?.[contactId]?.name : '';
    return normalizeSearch(name || typeLabel(row.type)).includes(term);
  }).sort((a, b) =>
    Number((b.lastMessageAt as { toMillis?: () => number })?.toMillis?.() || 0) -
    Number((a.lastMessageAt as { toMillis?: () => number })?.toMillis?.() || 0),
  );

  useEffect(() => {
    if (!isStudent || !user?.uid) {
      setStudentConversations([]);
      setConversationsOwner(user?.uid || '');
      return;
    }
    const cached = getCachedMemoryList<Conversation>(user.uid, conversationScope);
    setStudentConversations(cached || []);
    setConversationsOwner(user.uid);
    const unsubscribe = listenToConversations(user.uid, (items, fromCache, error) => {
      if (error) {
        if ((error as { code?: string }).code === 'permission-denied') {
          forgetMemoryList(user.uid, conversationScope);
          setStudentConversations([]);
        }
        return;
      }
      if (fromCache && !items.length && getCachedMemoryList<Conversation>(user.uid, conversationScope)?.length) return;
      setStudentConversations(items);
      rememberMemoryList(user.uid, conversationScope, items);
    });
    return () => unsubscribe();
  }, [isStudent, user?.uid]);

  useEffect(() => {
    if (!isStudent) {
      setStudentPersonalContact(null);
      setContactOwner(user?.uid || '');
      setContactCode(user?.codigoPersonal);
      setContactPersonalId(user?.personalAccountId);
      return;
    }
    if (!user?.uid) {
      setStudentPersonalContact(null);
      setContactOwner('');
      return;
    }

    let active = true;
    const cached = getCachedMemoryList<StudentConversationItem>(user.uid, contactScope)?.[0] || linkedPersonalContact;
    setStudentPersonalContact(cached);
    setContactOwner(user.uid);
    setContactCode(user.codigoPersonal);
    setContactPersonalId(user.personalAccountId);
    findPersonalByCode(user.codigoPersonal, user.personalAccountId)
      .then((personal) => {
        if (!active) return;
        if (!personal) {
          setStudentPersonalContact(null);
          rememberMemoryList(user.uid, contactScope, []);
          return;
        }
        const contact = {
          id: personal.id,
          name: personal.name,
          avatar: personal.photoUrl,
        };
        setStudentPersonalContact(contact);
        rememberMemoryList(user.uid, contactScope, [contact]);
      })
      .catch(() => {
        // Keep the last known contact while the online lookup is unavailable.
      });

    return () => {
      active = false;
    };
  }, [isStudent, user?.uid, user?.codigoPersonal, user?.personalAccountId, user?.nameDoSeuPersonal]);

  const studentContacts = useMemo(() => {
    if (!isStudent) return [] as StudentConversationItem[];
    const items: StudentConversationItem[] = [];
    if (visiblePersonalContact) {
      items.push(visiblePersonalContact);
    }
    items.push(supportContact);
    return items;
  }, [isStudent, visiblePersonalContact]);

  const studentConversationItems = useMemo(() => {
    if (!isStudent || !user?.uid) return [] as StudentConversationItem[];
    return visibleConversations
      .filter((conversation) => conversation.type !== 'ai')
      .map((conversation) => {
        const otherId = conversation.participants.find((item) => item !== user.uid);
        if (!otherId) return null;
        const info = conversation.participantInfo?.[otherId];
        const isSupport = conversation.type === 'support' || otherId === supportContact.id;
        return {
          id: otherId,
          conversationId: conversation.id,
          name: info?.name || (isSupport ? supportContact.name : 'Conversa'),
          avatar: info?.photoUrl,
          lastMessage: conversation.lastMessage?.content || 'Sem mensagens',
          time: formatChatTime(conversation.lastMessageAt),
          lastMessageAt: conversation.lastMessageAt,
          unreadCount: conversation.unreadCount?.[user.uid] || 0,
          isSupport,
        } as StudentConversationItem;
      })
      .filter(Boolean) as StudentConversationItem[];
  }, [isStudent, visibleConversations, user?.uid]);

  const studentMergedContacts = useMemo(() => {
    if (!isStudent) return [] as StudentConversationItem[];
    const merged = new Map<string, StudentConversationItem>();

    studentConversationItems.forEach((item) => {
      merged.set(item.id, item);
    });

    studentContacts.forEach((item) => {
      const existing = merged.get(item.id);
      if (existing) {
        merged.set(item.id, {
          ...existing,
          name: existing.name || item.name,
          avatar: existing.avatar || item.avatar,
          isSupport: existing.isSupport || item.isSupport,
        });
        return;
      }
      merged.set(item.id, item);
    });

    return Array.from(merged.values()).sort((a, b) => {
      const timeA = a.lastMessageAt?.getTime?.() || 0;
      const timeB = b.lastMessageAt?.getTime?.() || 0;
      if (timeA !== timeB) return timeB - timeA;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [isStudent, studentContacts, studentConversationItems]);

  const filteredStudentContacts = useMemo(() => term
    ? studentMergedContacts.filter((item) => normalizeSearch(item.name).includes(term))
    : studentMergedContacts, [studentMergedContacts, term]);

  const handleOpenStudentConversation = async (item: StudentConversationItem) => {
    if (!user?.uid || openingId) return;
    setOpenError('');
    if (item.conversationId) {
      router.push(`/chat/${item.conversationId}`);
      return;
    }

    setOpeningId(item.id);
    try {
      const conversation = await ensureConversation({
        userId: user.uid,
        userName: user.displayName,
        userPhoto: user.photoUrl,
        otherUserId: item.id,
        otherName: item.name,
        otherPhoto: item.avatar,
        type: item.isSupport ? 'support' : 'direct',
      });
      router.push(`/chat/${conversation.id}`);
    } catch {
      setOpenError('Não foi possível abrir a conversa. Confira a conexão e tente novamente.');
    } finally {
      setOpeningId('');
    }
  };

  function typeLabel(type?: string) {
    if (type === 'support') return 'Suporte';
    if (type === 'ai') return 'IA';
    return 'Aluno';
  }

  if (isStudent) {
    return (
      <section className="student-chat student-chat--list">
        <header className="student-card student-card--hero student-chat-hero">
          <p className="student-home-kicker">Chat</p>
          <h1>Conversas</h1>
          <p className="student-home-sub">Converse com seu personal, suporte e IA.</p>
        </header>

        <div className="student-card student-chat-search-card">
          <label className="student-chat-search">
            <IconSearch />
            <input
              type="search"
              aria-label="Buscar conversa"
              placeholder="Buscar conversa"
              value={search}
              onChange={(event) => changeSearch(event.target.value)}
            />
          </label>
        </div>

        <Link href="/ai/assistant" className="student-card student-chat-ai-row">
          <div className="student-chat-ai-icon">
            <IconSpark />
          </div>
          <div className="student-chat-ai-meta">
            <strong>Assistente IA</strong>
            <span>Tire dúvidas sobre seu treino.</span>
          </div>
          <span className="student-chat-ai-next">{'>'}</span>
        </Link>

        <div className="student-card student-chat-list-card">
          <div className="student-chat-list-head">
            <strong>Minhas conversas</strong>
            <span>{filteredStudentContacts.length} contatos</span>
          </div>
          {openError && <p role="alert">{openError}</p>}
          <div className="student-chat-list">
            {filteredStudentContacts.length ? (
              filteredStudentContacts.map((item) => {
                const hasUnread = (item.unreadCount || 0) > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="student-chat-item"
                    onClick={() => handleOpenStudentConversation(item)}
                    disabled={Boolean(openingId)}
                  >
                    <div className="student-chat-avatar">
                      {item.avatar ? (
                        <img src={item.avatar} alt={item.name} />
                      ) : (
                        <span>{item.isSupport ? 'S' : getInitial(item.name)}</span>
                      )}
                    </div>
                    <div className="student-chat-main">
                      <div className="student-chat-head">
                        <div className="student-chat-title">
                          <strong>{item.name}</strong>
                          {item.isSupport ? <span className="student-chat-tag">Suporte</span> : null}
                        </div>
                        <span className="student-chat-time">{item.time || ''}</span>
                      </div>
                      <div className="student-chat-foot">
                        <p>{openingId === item.id ? 'Abrindo conversa…' : item.lastMessage || 'Sem mensagens'}</p>
                        {hasUnread ? (
                          <span className="student-chat-unread-dot" aria-label="Mensagens nao lidas" />
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="student-chat-empty">
                <p>Nenhuma conversa encontrada.</p>
                {term ? <button type="button" className="student-inline-button" onClick={() => changeSearch('')}>Limpar busca</button>
                  : <Link href="/support/ticket" className="student-inline-button">Falar com suporte</Link>}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <PageShell title="Chat" description="Conversas com alunos e grupos.">
      <div className="chat-shell">
        <div className="chat-list">
          <label className="chat-search">
            <span>Buscar conversa</span>
            <input type="search" value={search} onChange={(event) => changeSearch(event.target.value)} placeholder="Nome do contato" />
          </label>
          {portalError && <div role="status"><p>Não foi possível carregar as conversas.</p><button type="button" className="button secondary" onClick={refreshPortal}>Tentar novamente</button></div>}
          {portalRows.length ? (
            portalRows.map((row) => {
              const contactId = row.participants?.find((id) => id !== user?.uid);
              const contact = contactId ? row.participantInfo?.[contactId] : undefined;
              return (
              <Link key={row.id} href={`/chat/${encodeURIComponent(row.id)}`} className="chat-card">
                <div>
                  <strong>{contact?.name || typeLabel(row.type)}</strong>
                  <p>{row.lastMessage || 'Sem mensagens ainda.'}</p>
                </div>
                <div className="chat-meta">
                  <span>{typeLabel(row.type)}</span>
                  <span>{formatDate(row.lastMessageAt || row.updatedAt)}</span>
                </div>
              </Link>
              );
            })
          ) : portalLoading ? (
            <p role="status">Buscando conversas…</p>
          ) : !portalError && (
            <div className="chat-empty">
              <p>Nenhuma conversa encontrada.</p>
              {term ? <button type="button" className="button secondary" onClick={() => changeSearch('')}>Limpar busca</button>
                : <Link href="/support/ticket" className="portal-link">Falar com suporte</Link>}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}

