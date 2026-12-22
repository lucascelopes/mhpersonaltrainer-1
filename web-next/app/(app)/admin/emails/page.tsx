'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import { getFirebaseApp } from '@/lib/services/firebase';

const REGION = 'southamerica-east1';
const DEFAULT_PRIMARY_EMAIL = 'suporte@mhpersonaltrainer.com.br';
const DEFAULT_SECONDARY_EMAIL = 'contato@mhpersonaltrainer.com.br';

const EMAIL_ACCOUNTS = [
  {
    id: 'primary',
    label: 'Suporte',
    address: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || DEFAULT_PRIMARY_EMAIL,
  },
  {
    id: 'secondary',
    label: 'Contato',
    address: process.env.NEXT_PUBLIC_SUPPORT_EMAIL_SECONDARY || DEFAULT_SECONDARY_EMAIL,
  },
] as const;
type AccountId = (typeof EMAIL_ACCOUNTS)[number]['id'];
type ReplyDraft = { to: string; subject: string; body: string };

type EmailAddress = {
  name?: string;
  address: string;
};

type EmailSummary = {
  uid: number;
  subject?: string;
  from?: EmailAddress;
  date?: string;
  seen?: boolean;
  snippet?: string;
};

type EmailMessage = EmailSummary & {
  to?: EmailAddress[];
  cc?: EmailAddress[];
  html?: string;
  text?: string;
  messageId?: string;
  references?: string[];
};

const formatAddress = (address?: EmailAddress) => {
  if (!address?.address) return '-';
  if (address.name) return `${address.name} <${address.address}>`;
  return address.address;
};

const formatDateTime = (value?: string) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('pt-BR');
};

const buildReplySubject = (subject?: string) => {
  if (!subject) return 'Re:';
  return subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject}`;
};

export default function AdminEmailsPage() {
  return (
    <PageShell title="Central de e-mails" breadcrumbs={[{ label: 'Admin', href: '/admin' }]}>
      <AdminGate>
        <EmailCenter />
      </AdminGate>
    </PageShell>
  );
}

function EmailCenter() {
  const functions = useMemo(() => getFunctions(getFirebaseApp(), REGION), []);
  const listInbox = useMemo(() => httpsCallable(functions, 'adminEmailInbox'), [functions]);
  const getMessage = useMemo(() => httpsCallable(functions, 'adminEmailMessage'), [functions]);
  const sendMessage = useMemo(() => httpsCallable(functions, 'adminEmailSend'), [functions]);

  const [loading, setLoading] = useState(true);
  const [inboxError, setInboxError] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [messageError, setMessageError] = useState('');
  const [search, setSearch] = useState('');
  const [accountId, setAccountId] = useState<AccountId>('primary');
  const [emails, setEmails] = useState<EmailSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<EmailMessage | null>(null);
  const [messageLoading, setMessageLoading] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, ReplyDraft>>({});
  const inboxRequest = useRef(0);
  const messageRequest = useRef(0);
  const sendInProgress = useRef(false);
  const readingPane = useRef<HTMLDivElement>(null);
  const messageKey = `${accountId}:${selectedId}`;
  const reply = drafts[messageKey] ?? {
    to: selectedMessage?.from?.address || '',
    subject: buildReplySubject(selectedMessage?.subject),
    body: '',
  };

  const activeAccount = useMemo(
    () => EMAIL_ACCOUNTS.find((item) => item.id === accountId) || EMAIL_ACCOUNTS[0],
    [accountId]
  );

  const totalCount = emails.length;
  const unreadCount = emails.filter((item) => !item.seen).length;

  const fetchInbox = useCallback(async () => {
    const request = ++inboxRequest.current;
    setLoading(true);
    setInboxError('');
    try {
      const result = await listInbox({ limit: 40, account: accountId });
      if (request !== inboxRequest.current) return;
      const payload = result.data as { items?: EmailSummary[] };
      if (!Array.isArray(payload?.items)) throw new Error('Resposta inválida');
      setEmails(payload.items);
    } catch {
      if (request === inboxRequest.current) setInboxError('Não foi possível atualizar a caixa de entrada.');
    } finally {
      if (request === inboxRequest.current) setLoading(false);
    }
  }, [listInbox, accountId]);

  const fetchMessage = useCallback(
    async (uid: number) => {
      const request = ++messageRequest.current;
      setMessageLoading(true);
      setMessageError('');
      try {
        const result = await getMessage({ uid, account: accountId });
        if (request !== messageRequest.current) return;
        const payload = result.data as { message?: EmailMessage };
        if (payload?.message?.uid !== uid) throw new Error('Mensagem indisponível');
        setSelectedMessage(payload.message);
      } catch {
        if (request === messageRequest.current) setMessageError('Não foi possível abrir esta mensagem.');
      } finally {
        if (request === messageRequest.current) setMessageLoading(false);
      }
    },
    [getMessage, accountId]
  );

  const handleSelect = (uid: number) => {
    if (sendInProgress.current) return;
    if (uid !== selectedId) {
      messageRequest.current++;
      setSelectedId(uid);
      setSelectedMessage(null);
      setMessageError('');
      setError('');
      setInfo('');
      setMessageLoading(true);
    }
    if (window.matchMedia('(max-width: 960px)').matches) {
      readingPane.current?.scrollIntoView({ block: 'start' });
    }
  };

  const handleAccountChange = (next: AccountId) => {
    if (next === accountId || sendInProgress.current) return;
    inboxRequest.current++;
    messageRequest.current++;
    setAccountId(next);
    setSelectedId(null);
    setSelectedMessage(null);
    setMessageLoading(false);
    setMessageError('');
    setEmails([]);
    setLoading(true);
    setInboxError('');
    setSearch('');
    setError('');
    setInfo('');
  };

  const updateDraft = (field: keyof ReplyDraft, value: string) => {
    setDrafts((current) => ({ ...current, [messageKey]: { ...(current[messageKey] ?? reply), [field]: value } }));
  };

  const handleSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sendInProgress.current || !selectedMessage || selectedMessage.uid !== selectedId
      || !reply.to.trim() || !reply.body.trim()) return;
    if (!navigator.onLine) {
      setError('Sem conexão para enviar. Sua resposta foi mantida.');
      return;
    }
    sendInProgress.current = true;
    setSending(true);
    setInfo('');
    setError('');
    try {
      const payload = {
        to: reply.to.trim(),
        subject: reply.subject.trim() || 'Re:',
        text: reply.body.trim(),
        inReplyTo: selectedMessage.messageId,
        references: selectedMessage.references || [],
        account: accountId,
      };
      const result = await sendMessage(payload);
      const response = result.data as { success?: boolean };
      if (response?.success !== true) throw new Error('Envio não confirmado');
      setInfo('Resposta enviada.');
      setDrafts((current) => {
        const next = { ...current };
        delete next[messageKey];
        return next;
      });
    } catch {
      setError('O envio não foi confirmado. Sua resposta foi mantida.');
    } finally {
      sendInProgress.current = false;
      setSending(false);
    }
  };

  const filteredEmails = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return emails;
    return emails.filter((item) => {
      const subject = (item.subject || '').toLowerCase();
      const from = `${item.from?.name || ''} ${item.from?.address || ''}`.toLowerCase();
      return subject.includes(term) || from.includes(term);
    });
  }, [emails, search]);

  useEffect(() => {
    if (selectedId) {
      void fetchMessage(selectedId);
    }
    return () => { messageRequest.current++; };
  }, [selectedId, fetchMessage]);

  useEffect(() => {
    void fetchInbox();
    return () => { inboxRequest.current++; };
  }, [fetchInbox]);

  return (
    <div className="admin-email-hub">
      <div className="admin-email-hero">
        <div className="admin-email-hero-copy">
          <h2>Caixas de entrada</h2>
          <div className="admin-email-account-row">
            {EMAIL_ACCOUNTS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`admin-email-account ${accountId === item.id ? 'is-active' : ''}`}
                aria-pressed={accountId === item.id}
                disabled={sending}
                onClick={() => handleAccountChange(item.id)}
              >
                <span>{item.label}</span>
                <strong>{item.address}</strong>
              </button>
            ))}
          </div>
        </div>
        <div className="admin-email-hero-stats">
          <div className="admin-email-stat">
            <span>Mensagens recentes</span>
            <strong>{(loading || inboxError) && !emails.length ? '—' : totalCount}</strong>
          </div>
          <div className="admin-email-stat">
            <span>Não lidas na lista</span>
            <strong>{(loading || inboxError) && !emails.length ? '—' : unreadCount}</strong>
          </div>
        </div>
      </div>

      <div className="admin-email-toolbar">
        <div>
          <h3>Caixa de entrada</h3>
          <p className="subtle">
            {activeAccount.address}
          </p>
        </div>
        <div className="admin-email-toolbar-actions">
          <input
            aria-label="Buscar por assunto ou remetente"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por assunto ou remetente"
          />
          <button type="button" className="button secondary" onClick={() => void fetchInbox()} disabled={loading}>
            {loading ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>
      </div>

      <div className="admin-email-layout">
        <div className="admin-email-list card">
          <div className="admin-email-list-head">
            <strong>Mensagens</strong>
            <span>{loading ? '...' : `${filteredEmails.length} itens`}</span>
          </div>
          {inboxError && (
            <div className="admin-email-empty" role="alert">
              <p>{inboxError}</p>
              <button type="button" className="button secondary" onClick={() => void fetchInbox()}>
                Tentar novamente
              </button>
            </div>
          )}
          {filteredEmails.length ? (
            filteredEmails.map((item) => (
              <button
                key={item.uid}
                type="button"
                className={`admin-email-item ${selectedId === item.uid ? 'is-active' : ''} ${
                  item.seen ? '' : 'is-unread'
                }`}
                aria-pressed={selectedId === item.uid}
                disabled={sending}
                onClick={() => handleSelect(item.uid)}
              >
                <div className="admin-email-item-head">
                  <strong>{item.from?.name || item.from?.address || 'Remetente'}</strong>
                  <span>{formatDateTime(item.date)}</span>
                </div>
                <p className="admin-email-item-subject">{item.subject || 'Sem assunto'}</p>
                {item.snippet && <p className="admin-email-item-snippet">{item.snippet}</p>}
              </button>
            ))
          ) : !inboxError && (
            <div className="admin-email-empty" role="status">{loading ? 'Consultando mensagens…' : 'Nenhum e-mail encontrado.'}</div>
          )}
        </div>

        <div className="admin-email-message card" ref={readingPane}>
          {messageLoading ? (
            <div className="admin-email-empty" role="status">Abrindo mensagem…</div>
          ) : messageError && selectedId ? (
            <div className="admin-email-empty" role="alert">
              <p>{messageError}</p>
              <button className="button secondary" type="button" onClick={() => void fetchMessage(selectedId)}>Tentar novamente</button>
            </div>
          ) : selectedMessage ? (
            <>
              <div className="admin-email-message-head">
                <div>
                  <h3>{selectedMessage.subject || 'Sem assunto'}</h3>
                  <p className="subtle">
                    De: {formatAddress(selectedMessage.from)} - {formatDateTime(selectedMessage.date)}
                  </p>
                  {selectedMessage.to?.length ? (
                    <p className="subtle">
                      Para: {selectedMessage.to.map((item) => formatAddress(item)).join(', ')}
                    </p>
                  ) : null}
                  {selectedMessage.cc?.length ? (
                    <p className="subtle">
                      CC: {selectedMessage.cc.map((item) => formatAddress(item)).join(', ')}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="admin-email-message-body">
                {selectedMessage.html ? (
                  <iframe
                    title="Email"
                    className="admin-email-frame"
                    sandbox=""
                    srcDoc={selectedMessage.html}
                  />
                ) : (
                  <pre>{selectedMessage.text || 'Sem conteudo.'}</pre>
                )}
              </div>

              <form className="admin-email-reply" onSubmit={handleSend}>
                <h4>Responder</h4>
                <p className="subtle">
                  De {activeAccount.address}
                </p>
                <div className="admin-email-reply-fields">
                  <label>
                    <span>Para</span>
                    <input
                      type="email"
                      required
                      disabled={sending}
                      value={reply.to}
                      onChange={(event) => updateDraft('to', event.target.value)}
                      placeholder="destino@email.com"
                    />
                  </label>
                  <label>
                    <span>Assunto</span>
                    <input
                      disabled={sending}
                      value={reply.subject}
                      onChange={(event) => updateDraft('subject', event.target.value)}
                      placeholder="Assunto"
                    />
                  </label>
                </div>
                <label className="admin-email-reply-textarea">
                  <span>Mensagem</span>
                  <textarea
                    required
                    disabled={sending}
                    value={reply.body}
                    onChange={(event) => updateDraft('body', event.target.value)}
                    placeholder="Escreva sua resposta..."
                  />
                </label>
                <div className="admin-email-reply-actions">
                  <button
                    type="submit"
                    className="button"
                    disabled={sending || !reply.body.trim() || !reply.to.trim()}
                  >
                    {sending ? 'Enviando…' : 'Enviar resposta'}
                  </button>
                </div>
                {(error || info) && (
                  <div className="admin-email-alert" role={error ? 'alert' : 'status'}>{error || info}</div>
                )}
              </form>
            </>
          ) : (
            <div className="admin-email-empty">Selecione um e-mail para ler.</div>
          )}
        </div>
      </div>
    </div>
  );
}
