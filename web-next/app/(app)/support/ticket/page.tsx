'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { addDoc, collection, doc, Timestamp } from 'firebase/firestore';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { firestoreHelpers, formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { getSupportDraft, rememberSupportDraft } from '@/lib/supportDraft';
import {
  normalizeSupportText, supportDate, supportPriority, supportProtocol, supportQueue, supportStatus,
  SUPPORT_PRIORITY_LABELS, SUPPORT_QUEUE_LABELS, SUPPORT_STATUS_LABELS, SUPPORT_SYNC_TIMEOUT_MS,
  type SupportTicketRow, type TicketPriority, type TicketQueue,
} from '@/lib/supportTickets';
import styles from './page.module.css';

type TicketContact = 'chat' | 'email' | 'telefone';

const PRIORITY_OPTIONS: Array<{ value: TicketPriority; label: string; note: string }> = [
  { value: 'baixa', label: 'Baixa', note: 'A atividade pode continuar.' },
  { value: 'media', label: 'Média', note: 'Dificulta uma atividade.' },
  { value: 'alta', label: 'Alta', note: 'Impede o uso de uma função importante.' },
  { value: 'critica', label: 'Crítica', note: 'Impede a atividade principal.' },
];

const QUEUE_OPTIONS: Array<{ value: TicketQueue; label: string; hint: string }> = [
  { value: 'administrativo', label: 'Administração', hint: 'Conta, acesso e cadastro.' },
  { value: 'financeiro', label: 'Financeiro', hint: 'Assinaturas, pagamentos e cobranças.' },
  { value: 'tecnico', label: 'Técnico', hint: 'Erros, lentidão e sincronização.' },
  { value: 'produto', label: 'Produto', hint: 'Sugestões de melhoria.' },
];

const CATEGORY_OPTIONS = [
  'Conta',
  'Treinos',
  'Avaliacoes',
  'Agenda',
  'Financeiro',
  'Chat',
  'Notificacoes',
  'Integracoes',
  'Outro',
];

const TEMPLATE_OPTIONS = [
  {
    label: 'Falha ao salvar treino',
    queue: 'tecnico' as TicketQueue,
    category: 'Treinos',
    priority: 'alta' as TicketPriority,
    title: 'Erro ao salvar treino',
    description:
      'Ao tentar salvar um treino, a tela retorna erro e o aluno nao recebe atualizacao. Preciso de validacao tecnica.',
  },
  {
    label: 'Duvida de repasse',
    queue: 'financeiro' as TicketQueue,
    category: 'Financeiro',
    priority: 'alta' as TicketPriority,
    title: 'Duvida sobre repasse financeiro',
    description:
      'Preciso confirmar valores e datas de repasse. O painel mostra divergencia entre o recebido e o previsto.',
  },
  {
    label: 'Permissao de equipe',
    queue: 'administrativo' as TicketQueue,
    category: 'Conta',
    priority: 'media' as TicketPriority,
    title: 'Ajuste de permissao da conta',
    description:
      'Solicito revisao de permissao na conta para liberar acesso de membros da equipe ao modulo correto.',
  },
  {
    label: 'Sugestao de melhoria',
    queue: 'produto' as TicketQueue,
    category: 'Outro',
    priority: 'baixa' as TicketPriority,
    title: 'Sugestao para melhoria do fluxo',
    description:
      'Gostaria de sugerir melhoria no fluxo para reduzir cliques em tarefas repetitivas no dia a dia do personal.',
  },
];

const CONTACT_OPTIONS: Array<{ value: TicketContact; label: string }> = [
  { value: 'chat', label: 'Chat no app' },
  { value: 'email', label: 'Email' },
  { value: 'telefone', label: 'Telefone' },
];

const STUDENT_TEMPLATES: typeof TEMPLATE_OPTIONS = [
  { label: 'Treino indisponível', queue: 'tecnico', category: 'Treinos', priority: 'media',
    title: 'Não consigo abrir meu treino', description: 'Meu treino não abre na tela de Treinos. O problema começou em ' },
  { label: 'Dúvida de cobrança', queue: 'financeiro', category: 'Financeiro', priority: 'media',
    title: 'Dúvida sobre uma cobrança', description: 'Preciso esclarecer uma cobrança exibida na minha conta. ' },
  { label: 'Problema de acesso', queue: 'administrativo', category: 'Conta', priority: 'media',
    title: 'Problema de acesso à conta', description: 'Não consigo usar uma função da conta. A tela mostra ' },
];

const priorityClassMap: Record<TicketPriority, string> = {
  baixa: styles.priorityLow,
  media: styles.priorityMedium,
  alta: styles.priorityHigh,
  critica: styles.priorityCritical,
};

const statusClassMap: Record<string, string> = {
  aberto: styles.statusOpen,
  em_andamento: styles.statusProgress,
  respondido: styles.statusAnswered,
  resolvido: styles.statusResolved,
};

export default function TicketSupportPage() {
  const { user, role } = useAuth();
  const { userId } = useUserScope();
  return (
    <PageShell title="Chamados" breadcrumbs={[{ label: 'Suporte', href: '/support' }]}>
      <UserScopePicker />
      {user?.uid && userId ? (
        <TicketWorkspace key={JSON.stringify([user.uid, userId])} ownerUid={user.uid} userId={userId} />
      ) : role === 'admin' ? <p className="subtle">Selecione o cadastro para consultar ou abrir um chamado.</p> : null}
    </PageShell>
  );
}

function TicketWorkspace({ ownerUid, userId }: { ownerUid: string; userId: string }) {
  const { user, role } = useAuth();
  const isStudent = role === 'aluno';
  const searchParams = useSearchParams();
  const requestedQueue = searchParams.get('queue');
  const draftKey = JSON.stringify([ownerUid, userId]);
  const [initial] = useState(() => getSupportDraft(draftKey));
  const [queue, setQueue] = useState<TicketQueue>(supportQueue(initial?.queue || requestedQueue));
  const [category, setCategory] = useState(initial?.category || 'Treinos');
  const [priority, setPriority] = useState<TicketPriority>(initial?.priority ? supportPriority({ priorityLevel: initial.priority }) : 'media');
  const [title, setTitle] = useState(initial?.title || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [impact, setImpact] = useState(initial?.impact || '');
  const [contextLink, setContextLink] = useState(initial?.contextLink || '');
  const [preferredContact, setPreferredContact] = useState<TicketContact>(initial?.preferredContact === 'email' || initial?.preferredContact === 'telefone' ? initial.preferredContact : 'chat');
  const [view, setView] = useState<'new' | 'history'>(searchParams.get('view') === 'history' ? 'history' : 'new');
  const [search, setSearch] = useState('');
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');

  const ticketPath = ['supporte'];
  const userRef = useMemo(() => doc(db, 'users', userId), [userId]);
  const userIdConstraints = useMemo(
    () => [firestoreHelpers.where('userId', '==', userId)],
    [userId]
  );
  const userRefConstraints = useMemo(
    () => [firestoreHelpers.where('user', '==', userRef)],
    [userRef]
  );

  const legacyUidConstraints = useMemo(() => [firestoreHelpers.where('uid', '==', userId)], [userId]);
  const byId = useCollectionData<SupportTicketRow>(ticketPath, userIdConstraints, {
    confirmationTimeoutMs: SUPPORT_SYNC_TIMEOUT_MS,
    sessionCacheKey: ownerUid === userId ? 'supporte:own:userId' : undefined,
  });
  const byRef = useCollectionData<SupportTicketRow>(ticketPath, userRefConstraints, {
    confirmationTimeoutMs: SUPPORT_SYNC_TIMEOUT_MS,
    sessionCacheKey: ownerUid === userId ? 'supporte:own:userRef' : undefined,
  });
  const byLegacyId = useCollectionData<SupportTicketRow>(ticketPath, legacyUidConstraints, {
    confirmationTimeoutMs: SUPPORT_SYNC_TIMEOUT_MS,
    sessionCacheKey: ownerUid === userId ? 'supporte:own:uid' : undefined,
  });
  const historyError = Boolean(byId.error || byRef.error || byLegacyId.error);
  const historyConfirmed = byId.serverConfirmed && byRef.serverConfirmed && byLegacyId.serverConfirmed;
  const historyOnline = byId.online;

  const tickets = useMemo(() => {
    const map = new Map<string, SupportTicketRow>();
    // A confirmed copy takes precedence when the same ticket is returned by more than one query.
    const sources = [
      { rows: byRef.data, confirmed: byRef.serverConfirmed },
      { rows: byLegacyId.data, confirmed: byLegacyId.serverConfirmed },
      { rows: byId.data, confirmed: byId.serverConfirmed },
    ].sort((a, b) => Number(a.confirmed) - Number(b.confirmed));
    for (const { rows } of sources) {
      for (const row of rows) map.set(row.id, row);
    }
    return Array.from(map.values()).sort((a, b) => {
      return (supportDate(b.data, b.d, b.createdAt)?.getTime() || 0) -
        (supportDate(a.data, a.d, a.createdAt)?.getTime() || 0);
    });
  }, [byId.data, byId.serverConfirmed, byLegacyId.data, byLegacyId.serverConfirmed, byRef.data, byRef.serverConfirmed]);

  useEffect(() => {
    if (requestedQueue && !initial) {
      setQueue(supportQueue(requestedQueue));
    }
    setView(searchParams.get('view') === 'history' ? 'history' : 'new');
  }, [initial, requestedQueue, searchParams]);

  useEffect(() => {
    rememberSupportDraft(draftKey, { queue, category, priority, title, description, impact, contextLink, preferredContact });
  }, [draftKey, queue, category, priority, title, description, impact, contextLink, preferredContact]);

  const term = normalizeSupportText(search).replace(/^#/, '');
  const visibleTickets = tickets.filter((ticket) =>
    !term || supportProtocol(ticket.id).toLowerCase().includes(term) || normalizeSupportText(ticket.titulo).includes(term));

  const applyTemplate = (template: (typeof TEMPLATE_OPTIONS)[number]) => {
    setQueue(template.queue);
    setCategory(template.category);
    setPriority(template.priority);
    setTitle(template.title);
    setDescription(template.description);
    setSubmitError('');
    setSubmitSuccess('');
  };

  const resetForm = () => {
    setCategory('Treinos');
    setPriority('media');
    setTitle('');
    setDescription('');
    setImpact('');
    setContextLink('');
    setPreferredContact('chat');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current) return;
    if (!navigator.onLine) {
      setSubmitError('Sem conexão. Reconecte-se para enviar o chamado. Seu rascunho continua aqui.');
      return;
    }

    const safeTitle = title.trim();
    const safeDescription = description.trim();
    if (safeTitle.length < 6) {
      setSubmitError('Informe um assunto com pelo menos 6 caracteres.');
      return;
    }
    if (safeDescription.length < 20) {
      setSubmitError('Descreva o problema com pelo menos 20 caracteres.');
      return;
    }

    const now = Timestamp.now();
    const priorityLabel = SUPPORT_PRIORITY_LABELS[priority];
    pending.current = true;
    setSending(true);
    setSubmitError('');
    setSubmitSuccess('');

    try {
      const payload = {
        titulo: safeTitle,
        texto: safeDescription,
        categoria: category,
        priority: priorityLabel,
        priorityLevel: priority,
        status: 'aberto',
        destino: queue,
        impacto: impact.trim(),
        contextoLink: contextLink.trim(),
        canalRetorno: preferredContact,
        data: now,
        d: now,
        createdAt: now,
        updatedAt: now,
        userId,
        user: doc(db, 'users', userId),
        solicitanteRole: role || 'aluno',
        criadoPorNome: user?.displayName || user?.email || 'Usuario',
        resposta: '',
      };
      const created = await addDoc(collection(db, 'supporte'), payload);
      setSubmitSuccess(`Chamado enviado. Protocolo #${supportProtocol(created.id)}.`);
      resetForm();
      setSearch('');
      setView('history');
    } catch (error) {
      console.error('Erro ao criar ticket:', error);
      setSubmitError('Não foi possível enviar o chamado. Seu rascunho continua aqui.');
    } finally {
      pending.current = false;
      setSending(false);
    }
  };

  return (
    <>
      <div className={styles.viewControls} role="group" aria-label="Área de chamados">
        <button type="button" className={`button ${view === 'new' ? 'primary' : 'secondary'}`}
          aria-pressed={view === 'new'} disabled={sending} onClick={() => setView('new')}>Novo chamado</button>
        <button type="button" className={`button ${view === 'history' ? 'primary' : 'secondary'}`}
          aria-pressed={view === 'history'} disabled={sending} onClick={() => setView('history')}>Histórico</button>
      </div>
      {view === 'new' ? (
        <section className={styles.formCard} aria-labelledby="support-new">
          <header className={styles.formHeader}>
            <h2 id="support-new">Conte o que aconteceu</h2>
            <p>A resposta ficará no histórico de chamados.</p>
          </header>
          <div className={styles.templateRow} aria-label="Modelos de chamado">
            {(isStudent ? STUDENT_TEMPLATES : TEMPLATE_OPTIONS).map((template) => (
              <button key={template.label} type="button" className={styles.templateButton} disabled={sending}
                onClick={() => applyTemplate(template)}>{template.label}</button>
            ))}
          </div>
          <form onSubmit={handleSubmit}>
            <fieldset className={styles.form} disabled={sending}>
              <label>
                Assunto
                <input type="text" value={title} onChange={(event) => setTitle(event.target.value)}
                  maxLength={150} placeholder={isStudent ? 'Ex.: Não consigo abrir meu treino' : 'Ex.: Falha ao salvar treino do aluno'} />
              </label>
              <label>
                Descrição
                <textarea rows={5} value={description} onChange={(event) => setDescription(event.target.value)}
                  placeholder="Diga em qual tela aconteceu, quando e o que aparece." />
              </label>
              <label>
                Encaminhar para
                <select aria-label="Encaminhar para" value={queue} onChange={(event) => setQueue(event.target.value as TicketQueue)}>
                  {QUEUE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
                <small>{QUEUE_OPTIONS.find((item) => item.value === queue)?.hint}</small>
              </label>
              <details className={styles.optional}>
                <summary>Detalhes opcionais</summary>
                <div className={styles.fieldGrid}>
                  <label>
                    Categoria
                    <select aria-label="Categoria" value={category} onChange={(event) => setCategory(event.target.value)}>
                      {CATEGORY_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </label>
                  <label>
                    Prioridade
                    <select aria-label="Prioridade" value={priority} onChange={(event) => setPriority(event.target.value as TicketPriority)}>
                      {PRIORITY_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                    <small>{PRIORITY_OPTIONS.find((item) => item.value === priority)?.note}</small>
                  </label>
                  <label>
                    Impacto
                    <input type="text" value={impact} onChange={(event) => setImpact(event.target.value)}
                      placeholder="O que ficou impedido de fazer?" />
                  </label>
                  <label>
                    Link ou referência
                    <input type="text" value={contextLink} onChange={(event) => setContextLink(event.target.value)}
                      placeholder={isStudent ? 'Link da tela' : 'Link da tela ou ID do aluno'} />
                  </label>
                  <label>
                    Canal preferencial de retorno
                    <select aria-label="Canal preferencial de retorno" value={preferredContact} onChange={(event) => setPreferredContact(event.target.value as TicketContact)}>
                      {CONTACT_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                </div>
              </details>
              {submitError && <p className={styles.error} role="alert">{submitError}</p>}
              <div className={styles.formActions}>
                <button className="button primary" type="submit">{sending ? 'Enviando…' : 'Enviar chamado'}</button>
              </div>
            </fieldset>
          </form>
        </section>
      ) : (
        <section className={styles.listSection} aria-labelledby="support-history">
          <div className={styles.sectionHeader}>
            <h2 id="support-history">{role === 'admin' ? 'Chamados do cadastro' : 'Meus chamados'}</h2>
            <label className={styles.historySearch}>
              Buscar por assunto ou protocolo
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
          </div>
          {submitSuccess && <p className={styles.success} role="status">{submitSuccess}</p>}
          {(historyError || !historyOnline) && (
            <div className={styles.emptyState} role="status">
              <p>{historyOnline ? 'Não foi possível atualizar todo o histórico de chamados.' : 'Sem conexão para atualizar os chamados.'}</p>
              {historyOnline && <button type="button" className="button secondary" onClick={() => {
                byId.refresh();
                byRef.refresh();
                byLegacyId.refresh();
              }}>Tentar novamente</button>}
            </div>
          )}
          {historyOnline && !historyConfirmed && !historyError && (
            <p className="subtle" role="status">{tickets.length ? 'Atualizando chamados…' : 'Buscando chamados…'}</p>
          )}
          {visibleTickets.length > 0 ? (
            <div className={styles.ticketList}>
              {visibleTickets.map((ticket) => {
                const priority = supportPriority(ticket);
                const status = supportStatus(ticket);
                return (
                  <article key={ticket.id} className={styles.ticketCard}>
                    <header>
                      <div>
                        <span className={styles.protocol}>#{supportProtocol(ticket.id)}</span>
                        <h3>{ticket.titulo || 'Chamado sem título'}</h3>
                      </div>
                      <div className={styles.badges}>
                        <span className={`${styles.priorityBadge} ${priorityClassMap[priority]}`}>{SUPPORT_PRIORITY_LABELS[priority]}</span>
                        <span className={`${styles.statusBadge} ${statusClassMap[status]}`}>{SUPPORT_STATUS_LABELS[status]}</span>
                      </div>
                    </header>
                    {ticket.texto && <p>{ticket.texto}</p>}
                    {ticket.resposta?.trim() && (
                      <section className={styles.ticketResponse} aria-label="Resposta do suporte">
                        <strong>Resposta do suporte</strong>
                        {ticket.respostaEm != null && <small>{formatDate(supportDate(ticket.respostaEm))}</small>}
                        <p>{ticket.resposta}</p>
                      </section>
                    )}
                    <footer>
                      <span>{SUPPORT_QUEUE_LABELS[supportQueue(ticket.destino)]}</span>
                      <span>{formatDate(supportDate(ticket.data, ticket.d, ticket.createdAt))}</span>
                    </footer>
                  </article>
                );
              })}
            </div>
          ) : historyConfirmed && !historyError && (
            <div className={styles.emptyState}>
              <p>{term ? 'Nenhum chamado corresponde à busca.' : 'Nenhum chamado aberto por este cadastro.'}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
