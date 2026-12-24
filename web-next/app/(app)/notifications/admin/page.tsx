'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import DataTable from '@/components/data/DataTable';
import { formatDate, useCollectionData, useDocumentData } from '@/lib/firestoreHooks';
import { useAuth } from '@/lib/auth';
import { isPremiumUserRecord } from '@/lib/services/aiAccess';
import { createNotification } from '@/lib/services/notificationCenter';
import { doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebaseClient';
import { clearNotificationDraft, readNotificationDraft, rememberNotificationDraft, type NotificationDraft } from '@/lib/notificationDraft';

interface NotificationRow {
  id: string;
  titulo?: string;
  descricao?: string;
  data?: any;
  para?: string;
  paraTodos?: boolean;
  tipo?: string;
  publico?: string;
}

interface AssistantDraft {
  id: string;
  titulo: string;
  descricao: string;
  publico: string;
  tipo: string;
  foco: string;
}

interface AssistantSmartState {
  status?: 'idle' | 'running' | 'paused' | 'error';
  nextRunAt?: any;
  nextAudience?: string;
  nextObjective?: string;
  nextTitle?: string;
  lastSentAt?: any;
  lastAudience?: string;
  lastObjective?: string;
  lastTitle?: string;
  lastError?: string;
}

interface AssistantSettingsDoc {
  assistantEnabled?: boolean;
  assistantSmart?: boolean;
  smartState?: AssistantSmartState;
}

type AssistantPreferences = { assistantEnabled: boolean; assistantSmart: boolean };
const assistantSettingsPath = ['adminSettings', 'notificationsAssistant'];

const campaignOptions = [
  { value: 'Sistema', label: 'Sistema' },
  { value: 'Treino', label: 'Treino' },
  { value: 'Agenda', label: 'Agenda' },
  { value: 'Promocoes', label: 'Promocoes' },
  { value: 'Chamada pro app', label: 'Chamada pro app' },
];

const assistantDrafts: AssistantDraft[] = [
  {
    id: 'app-volta-rotina',
    titulo: 'Seu treino esta te esperando',
    descricao:
      'Treino do dia liberado com ajustes recentes. Abra o app, confira a serie e marque como concluido.',
    publico: 'Alunos',
    tipo: 'Chamada pro app',
    foco: 'retencao',
  },
  {
    id: 'app-desafio-semana',
    titulo: 'Desafio da semana no app',
    descricao:
      'Nova rotina rapida com tempo cronometrado. Entre no app, registre a execucao e mantenha o ritmo.',
    publico: 'Alunos',
    tipo: 'Chamada pro app',
    foco: 'engajamento',
  },
  {
    id: 'treino-ajuste',
    titulo: 'Treino ajustado no painel',
    descricao:
      'Series e cargas foram atualizadas. Confira o treino no app e confirme a presenca de hoje.',
    publico: 'Alunos',
    tipo: 'Treino',
    foco: 'qualidade',
  },
  {
    id: 'agenda-personal',
    titulo: 'Agenda otimizada para hoje',
    descricao:
      'Horarios com menor conflito e intervalo inteligente. Revise os atendimentos e confirme slots.',
    publico: 'Personals',
    tipo: 'Agenda',
    foco: 'organizacao',
  },
  {
    id: 'promo-academia',
    titulo: 'Campanha pronta para divulgar',
    descricao:
      'Pacote promocional com bonus de avaliacao e desconto inicial. Compartilhe com novos leads.',
    publico: 'Academias',
    tipo: 'Promocoes',
    foco: 'vendas',
  },
  {
    id: 'sistema-alerta',
    titulo: 'Manutencao programada',
    descricao:
      'Aviso rapido para reduzir cancelamentos: hoje as 22:00 o app pode ficar instavel por 20 min.',
    publico: 'Todos',
    tipo: 'Sistema',
    foco: 'operacional',
  },
];

type TableScope = 'all' | 'broadcast' | 'direct';
type NotificationRecipient = { kind: 'all' } | { kind: 'user'; uid: string; name: string; email: string };

export default function AdminNotificationsPage() {
  return (
    <PageShell title="Notificações admin" breadcrumbs={[{ label: 'Notificações', href: '/notifications' }]}>
      <AdminGate>
        <NotificationComposerRoute />
      </AdminGate>
    </PageShell>
  );
}

function NotificationComposerRoute() {
  const { user } = useAuth();
  const linkedUserId = useSearchParams().get('userId')?.trim() || '';
  const draftKey = JSON.stringify([user?.uid, linkedUserId]);
  return user?.uid ? <NotificationComposer key={draftKey} draftKey={draftKey} linkedUserId={linkedUserId} /> : null;
}

function NotificationComposer({ draftKey, linkedUserId }: { draftKey: string; linkedUserId: string }) {
  const { user } = useAuth();
  const { data, loading, error: historyError } = useCollectionData<NotificationRow>(['notificacao']);
  const [emptyDraft] = useState<NotificationDraft>(() => ({
    titulo: '', descricao: '', para: linkedUserId, paraTodos: false, tipo: 'Sistema', attempts: [],
  }));
  const [draft, setDraft] = useState(() => readNotificationDraft(draftKey) ?? emptyDraft);
  const { titulo, descricao, para, paraTodos, tipo } = draft;
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState<NotificationRecipient | null>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const sending = useRef(false);
  const [sendFeedback, setSendFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [search, setSearch] = useState('');
  const [tableScope, setTableScope] = useState<TableScope>('all');
  const settings = useDocumentData<AssistantSettingsDoc>(assistantSettingsPath);
  const [assistantDraft, setAssistantDraft] = useState<AssistantPreferences | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const settingsWrite = useRef(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const savedEnabled = settings.data?.assistantEnabled === true;
  const savedSmart = savedEnabled && settings.data?.assistantSmart === true;
  const assistantEnabled = assistantDraft?.assistantEnabled ?? savedEnabled;
  const assistantSmart = assistantDraft?.assistantSmart ?? savedSmart;
  const settingsChanged = assistantEnabled !== savedEnabled || assistantSmart !== savedSmart;
  const settingsUnavailable = !settings.hasSnapshot || Boolean(settings.error);
  const smartState = settings.data?.smartState;

  const hasPremium = useMemo(() => {
    const isAdmin = Boolean((user as any)?.admin);
    if (isAdmin) return true;
    return isPremiumUserRecord((user || {}) as Record<string, any>);
  }, [user]);

  const toDate = useCallback((value: any) => {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value?.toDate === 'function') {
      const parsed = value.toDate();
      return parsed instanceof Date && !Number.isNaN(parsed.getTime()) ? parsed : null;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }, []);

  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);

  const recentCutoff = useMemo(() => {
    const date = new Date();
    date.setDate(date.getDate() - 7);
    return date;
  }, []);

  const normalizedRows = useMemo(() => {
    const rows = data ?? [];
    return rows.map((row) => {
      const date =
        row.data instanceof Date
          ? row.data
          : row.data?.toDate
          ? row.data.toDate()
          : row.data
          ? new Date(row.data)
          : null;
      return {
        ...row,
        date,
      };
    });
  }, [data]);

  const totalCount = normalizedRows.length;
  const recentCount = useMemo(() => {
    return normalizedRows.filter((row) => row.date && row.date >= recentCutoff).length;
  }, [normalizedRows, recentCutoff]);

  const broadcastCount = useMemo(() => {
    return normalizedRows.filter((row) => row.paraTodos).length;
  }, [normalizedRows]);

  const directCount = useMemo(() => {
    return normalizedRows.filter((row) => row.para && !row.paraTodos).length;
  }, [normalizedRows]);

  const sortedRows = useMemo(() => {
    return [...normalizedRows].sort((a, b) => {
      const aTime = a.date ? a.date.getTime() : 0;
      const bTime = b.date ? b.date.getTime() : 0;
      return bTime - aTime;
    });
  }, [normalizedRows]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sortedRows.filter((row) => {
      if (tableScope === 'broadcast' && !row.paraTodos) return false;
      if (tableScope === 'direct' && row.paraTodos) return false;
      if (!term) return true;
      return (
        (row.titulo || '').toLowerCase().includes(term) ||
        (row.descricao || '').toLowerCase().includes(term) ||
        (row.tipo || '').toLowerCase().includes(term) ||
        (row.publico || '').toLowerCase().includes(term) ||
        (row.para || '').toLowerCase().includes(term)
      );
    });
  }, [sortedRows, search, tableScope]);

  const changeDraft = (patch: Partial<NotificationDraft>) => {
    const next = { ...draft, ...patch };
    rememberNotificationDraft(draftKey, next);
    setDraft(next);
  };

  const handleApplyDraft = (example: AssistantDraft) => {
    if (review || sending.current) return;
    changeDraft({ titulo: example.titulo, descricao: example.descricao, tipo: example.tipo });
    setSendFeedback(null);
  };

  const changeAssistantPreferences = (enabled: boolean, smart: boolean) => {
    setAssistantDraft({ assistantEnabled: enabled, assistantSmart: enabled && smart });
    setSettingsFeedback(null);
  };

  const saveAssistantPreferences = async () => {
    if (!hasPremium || settingsWrite.current || settingsUnavailable || !settings.online || !settingsChanged) return;
    settingsWrite.current = true;
    setSavingSettings(true);
    setSettingsFeedback(null);
    try {
      await setDoc(doc(db, 'adminSettings', 'notificationsAssistant'), {
        assistantEnabled,
        assistantSmart,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setAssistantDraft(null);
      setSettingsFeedback({ text: 'Preferências salvas.', error: false });
    } catch {
      setSettingsFeedback({ text: 'Não foi possível salvar. Suas alterações continuam nesta tela.', error: true });
    } finally {
      settingsWrite.current = false;
      setSavingSettings(false);
    }
  };

  const handleClear = () => {
    clearNotificationDraft(draftKey);
    setDraft(emptyDraft);
    setReview(null);
    setSendFeedback(null);
  };

  const formatSmartTime = useCallback((date: Date) => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    let dayLabel = date.toLocaleDateString('pt-BR');
    if (startOfDate.getTime() === startOfToday.getTime()) {
      dayLabel = 'Hoje';
    } else if (startOfDate.getTime() === startOfTomorrow.getTime()) {
      dayLabel = 'Amanha';
    }
    const timeLabel = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${dayLabel} ${timeLabel}`;
  }, []);

  const smartStatus = smartState?.status || 'idle';
  const nextAutoAt = toDate(smartState?.nextRunAt);
  const lastAutoAt = toDate(smartState?.lastSentAt);
  const smartStatusLabel =
    smartStatus === 'running'
      ? 'Disparando'
      : smartStatus === 'paused'
      ? 'Pausado'
      : smartStatus === 'error'
      ? 'Erro'
      : nextAutoAt ? 'Agendado' : 'Aguardando agenda';

  const handleReview = async (event: FormEvent) => {
    event.preventDefault();
    if (!hasPremium || sending.current || review) return;
    if (!titulo.trim() || !descricao.trim() || (!paraTodos && !para.trim())) return;
    setSendFeedback(null);
    if (paraTodos) {
      setReview({ kind: 'all' });
      return;
    }
    const uid = para.trim();
    if (uid.includes('/') || uid === '.' || uid === '..') {
      setSendFeedback({ text: 'Informe um UID de usuário válido.', error: true });
      return;
    }
    sending.current = true;
    setSaving(true);
    try {
      const snapshot = await getDocFromServer(doc(db, 'users', uid));
      const profile = snapshot.data();
      if (!profile || snapshot.metadata.hasPendingWrites) {
        setSendFeedback({ text: 'Não foi possível confirmar esse usuário. Confira o UID do destinatário.', error: true });
        return;
      }
      const name = [profile.display_name, profile.displayName].find((value) => typeof value === 'string' && value.trim());
      const email = typeof profile.email === 'string' ? profile.email.trim() : '';
      setReview({ kind: 'user', uid, name: name?.trim() || 'Usuário sem nome', email });
    } catch {
      setSendFeedback({ text: 'Não foi possível consultar o cadastro agora. O rascunho foi mantido.', error: true });
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  const handleSend = async () => {
    if (!hasPremium || sending.current || !review) return;
    const broadcast = review.kind === 'all';
    sending.current = true;
    setSaving(true);
    setSendFeedback(null);
    try {
      if (!navigator.onLine) {
        setSendFeedback({ text: 'Sem conexão. Reconecte-se para registrar o comunicado.', error: true });
        return;
      }
      const payload = {
        titulo: titulo.trim(),
        descricao: descricao.trim(),
        para: review.kind === 'user' ? review.uid : undefined,
        paraTodos: broadcast,
        tipo,
        publico: broadcast ? 'Todos' : 'Direto',
      };
      const signature = JSON.stringify(payload);
      const savedAttempt = draft.attempts.find((attempt) => attempt.signature === signature);
      const notificationId = savedAttempt?.id ?? crypto.randomUUID();
      if (!savedAttempt) changeDraft({ attempts: [...draft.attempts, { signature, id: notificationId }].slice(-8) });
      const result = await createNotification(payload, notificationId);
      if (!result.data || result.error) throw new Error(result.error || 'Envio não registrado');
      handleClear();
      setSendFeedback({
        text: broadcast ? 'Comunicado para todos registrado na central.' : 'Notificação individual registrada na central.',
        error: false,
      });
    } catch {
      setSendFeedback({ text: 'Não foi possível registrar a notificação. O rascunho continua nesta tela.', error: true });
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
        <section className="notifications-admin">
          <header className="notifications-admin-hero">
            <div className="notifications-admin-hero-copy">
              <h2>Comunicados</h2>
              <p className="subtle">
                Envie um aviso para um usuário ou para todas as contas.
              </p>
            </div>
            <div className="notifications-admin-hero-stats">
              <div className="notifications-admin-stat is-primary">
                <span>Total</span>
                <strong>{loading ? '...' : totalCount}</strong>
                <small>Envios registrados</small>
              </div>
              <div className="notifications-admin-stat">
                <span>Ultimos 7 dias</span>
                <strong>{loading ? '...' : recentCount}</strong>
                <small>Campanhas recentes</small>
              </div>
              <div className="notifications-admin-stat">
                <span>Para todos</span>
                <strong>{loading ? '...' : broadcastCount}</strong>
                <small>Comunicados amplos</small>
              </div>
              <div className="notifications-admin-stat">
                <span>Diretos</span>
                <strong>{loading ? '...' : directCount}</strong>
                <small>Usuario unico</small>
              </div>
            </div>
          </header>

          {!hasPremium && (
            <div className="card" style={{ marginBottom: 18, border: '1px solid rgba(90, 169, 255, 0.35)' }}>
              <h3 style={{ marginBottom: 8 }}>Recurso premium</h3>
              <p className="subtle" style={{ marginBottom: 10 }}>
                O painel inteligente de notificacoes e o auto-disparo com IA sao exclusivos do Premium.
                Assine para liberar campanhas segmentadas por alunos, personais e academias.
              </p>
              <a className="button secondary" href="/profile/subscription">
                Ir para assinatura
              </a>
            </div>
          )}

          <div className="notifications-admin-grid">
            <div className="notifications-admin-column notifications-admin-main">
              <div
                className="notifications-admin-card notifications-admin-compose"
                style={{ animationDelay: '0.05s' }}
              >
                <div className="notifications-admin-card-header">
                  <div>
                    <h3>Nova notificação</h3>
                  </div>
                </div>
                <form className="notifications-admin-form" onSubmit={handleReview}>
                  <fieldset
                    className="notifications-admin-fields"
                    disabled={!hasPremium || saving || review !== null}
                  >
                    <label className="notifications-admin-field">
                      Título
                      <input
                        className="notifications-admin-input"
                        type="text"
                        value={titulo}
                        onChange={(event) => changeDraft({ titulo: event.target.value })}
                        placeholder="Ex: Treino liberado hoje"
                      />
                    </label>

                  <label className="notifications-admin-field">
                    Mensagem
                    <textarea
                      className="notifications-admin-textarea"
                      rows={4}
                      value={descricao}
                      onChange={(event) => changeDraft({ descricao: event.target.value })}
                      placeholder="Explique rapidamente o que muda ou qual acao o usuario precisa tomar."
                    />
                  </label>

                  <div className="notifications-admin-row">
                    <div className="notifications-admin-field">
                      <span>Campanha</span>
                      <div className="notifications-admin-chips" role="group" aria-label="Campanha">
                        {campaignOptions.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={`notifications-admin-chip ${tipo === option.value ? 'is-active' : ''}`}
                            aria-pressed={tipo === option.value}
                            onClick={() => changeDraft({ tipo: option.value })}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="notifications-admin-field">
                      <span>Destinatário</span>
                      <div className="notifications-admin-toggle" role="group" aria-label="Destinatário">
                        <button
                          type="button"
                          className={paraTodos ? 'is-active' : ''}
                          aria-pressed={paraTodos}
                          onClick={() => changeDraft({ paraTodos: true })}
                        >
                          Para todos
                        </button>
                        <button
                          type="button"
                          className={!paraTodos ? 'is-active' : ''}
                          aria-pressed={!paraTodos}
                          onClick={() => changeDraft({ paraTodos: false })}
                        >
                          Um usuário
                        </button>
                      </div>
                    </div>
                  </div>

                  {!paraTodos && <label className="notifications-admin-field">
                    UID do destinatário
                    <input
                      className="notifications-admin-input"
                      type="text"
                      value={para}
                      onChange={(event) => changeDraft({ para: event.target.value })}
                      required
                      placeholder="Cole o UID do usuário"
                    />
                    <span className="notifications-admin-hint">
                      Abra a opção Mensagem na lista de usuários para preencher este campo automaticamente.
                    </span>
                  </label>}

                  {!review && <div className="notifications-admin-actions">
                    <button className="button" type="submit" disabled={saving || !hasPremium || !titulo.trim() || !descricao.trim() || (!paraTodos && !para.trim())}>
                      {saving ? 'Conferindo destinatário…' : 'Revisar envio'}
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      onClick={handleClear}
                      disabled={saving || !hasPremium}
                    >
                      Limpar
                    </button>
                  </div>}
                  </fieldset>
                  {review && (
                    <section className="card notifications-admin-review" aria-labelledby="notification-review-heading">
                      <h4 id="notification-review-heading" tabIndex={-1} ref={reviewHeading}>Confirme o destinatário</h4>
                      {review.kind === 'all' ? (
                        <p>Este aviso aparecerá na central de todas as contas.</p>
                      ) : (
                        <p><strong>{review.name}</strong> · {review.email || review.uid}</p>
                      )}
                      <div className="notifications-admin-actions">
                        <button className="button" type="button" disabled={saving} onClick={() => void handleSend()}>
                          {saving ? 'Enviando…' : review.kind === 'all' ? 'Confirmar envio para todos' : 'Confirmar envio individual'}
                        </button>
                        <button className="button secondary" type="button" disabled={saving} onClick={() => {
                          setReview(null);
                          setSendFeedback(null);
                        }}>Voltar à edição</button>
                      </div>
                    </section>
                  )}
                  {sendFeedback && <p role={sendFeedback.error ? 'alert' : 'status'}>{sendFeedback.text}</p>}
                </form>
              </div>

              <div
                className="notifications-admin-card notifications-admin-table"
                style={{ animationDelay: '0.2s' }}
              >
                <div className="notifications-admin-table-header">
                  <div>
                    <h3>Historico de envios</h3>
                    <p className="subtle">Ultimas notificacoes registradas no sistema.</p>
                  </div>
                  <div className="notifications-admin-table-actions">
                    <input
                      className="notifications-admin-input"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Buscar por titulo, mensagem ou publico"
                    />
                    <div className="notifications-admin-toggle">
                      <button
                        type="button"
                        className={tableScope === 'all' ? 'is-active' : ''}
                        onClick={() => setTableScope('all')}
                      >
                        Todas
                      </button>
                      <button
                        type="button"
                        className={tableScope === 'broadcast' ? 'is-active' : ''}
                        onClick={() => setTableScope('broadcast')}
                      >
                        Para todos
                      </button>
                      <button
                        type="button"
                        className={tableScope === 'direct' ? 'is-active' : ''}
                        onClick={() => setTableScope('direct')}
                      >
                        Diretos
                      </button>
                    </div>
                  </div>
                </div>
                  {historyError && <p role="alert">Não foi possível atualizar o histórico de envios.</p>}
                  {(!historyError || filteredRows.length > 0) && <DataTable
                  rows={filteredRows}
                  columns={[
                    {
                      key: 'titulo',
                      label: 'Titulo',
                      render: (row) => (
                        <div className="notifications-admin-title">
                          <strong>{row.titulo || 'Notificacao'}</strong>
                          <span>{row.paraTodos ? 'Para todos' : row.para ? 'Individual' : 'Destinatário indisponível'}</span>
                        </div>
                      ),
                    },
                    {
                      key: 'descricao',
                      label: 'Mensagem',
                      render: (row) => (
                        <span className="notifications-admin-table-desc">{row.descricao || '-'}</span>
                      ),
                    },
                    {
                      key: 'tipo',
                      label: 'Campanha',
                      render: (row) => (
                        <span className="notifications-admin-tag">{row.tipo || 'Sistema'}</span>
                      ),
                    },
                    {
                      key: 'data',
                      label: 'Data',
                      render: (row) => formatDate(row.date || row.data),
                    },
                  ]}
                  emptyMessage={loading ? 'Consultando histórico…' : 'Nenhuma notificação encontrada.'}
                />}
              </div>
            </div>

            <div className="notifications-admin-column notifications-admin-side">
              <div
                className="notifications-admin-card notifications-admin-ai"
                style={{ animationDelay: '0.1s' }}
              >
                <div className="notifications-admin-card-header">
                  <div>
                    <h3>Automação de comunicados</h3>
                    <p className="subtle">
                      Configure os envios automáticos e acompanhe o próximo horário informado pelo serviço.
                    </p>
                  </div>
                </div>

                {settings.loading && <p role="status">Consultando preferências…</p>}
                {settings.error && (
                  <p role="alert">Não foi possível consultar as preferências. <button className="button secondary" type="button" onClick={settings.refresh}>Tentar novamente</button></p>
                )}
                {!settings.online && <p role="status">Reconecte-se para salvar alterações na automação.</p>}
                <div className="notifications-admin-switches">
                  <label className="notifications-admin-switch">
                    <span className="notifications-admin-switch-control">
                      <input
                        type="checkbox"
                        checked={assistantEnabled}
                        onChange={(event) => changeAssistantPreferences(event.target.checked, assistantSmart)}
                        disabled={!hasPremium || settingsUnavailable || savingSettings}
                      />
                      <span className="notifications-admin-switch-slider" />
                    </span>
                    <span className="notifications-admin-switch-text">
                      <strong>Habilitar assistente na nuvem</strong>
                    </span>
                  </label>
                  <label className={`notifications-admin-switch ${assistantEnabled ? '' : 'is-disabled'}`}>
                    <span className="notifications-admin-switch-control">
                      <input
                        type="checkbox"
                        checked={assistantSmart}
                        onChange={(event) => changeAssistantPreferences(assistantEnabled, event.target.checked)}
                        disabled={!assistantEnabled || !hasPremium || settingsUnavailable || savingSettings}
                      />
                      <span className="notifications-admin-switch-slider" />
                    </span>
                    <span className="notifications-admin-switch-text">
                      <strong>Enviar comunicados automaticamente</strong>
                      <span className="subtle">
                        O serviço pode enviar avisos diários a alunos, personais e academias.
                      </span>
                    </span>
                  </label>
                </div>
                <div className="notifications-admin-actions">
                  <button className="button secondary" type="button"
                    disabled={!hasPremium || settingsUnavailable || !settings.online || !settingsChanged || savingSettings}
                    onClick={() => void saveAssistantPreferences()}>
                    {savingSettings ? 'Salvando…' : 'Salvar preferências'}
                  </button>
                </div>
                {settingsFeedback && <p role={settingsFeedback.error ? 'alert' : 'status'}>{settingsFeedback.text}</p>}

                {!hasPremium && (
                  <p className="subtle" style={{ marginTop: 10 }}>
                    Premium necessario para ativar automacao e campanhas com IA.
                  </p>
                )}

                <div className="notifications-admin-drafts">
                  <div className="notifications-admin-drafts-header">
                    <strong>Modelos de comunicado</strong>
                    <span className="subtle">Escolha um modelo para preencher o formulário.</span>
                  </div>
                  <div className="notifications-admin-drafts-grid">
                    {assistantDrafts.map((draft) => (
                      <button
                        key={draft.id}
                        type="button"
                        className="notifications-admin-draft"
                        onClick={() => handleApplyDraft(draft)}
                        disabled={!hasPremium || saving || review !== null}
                      >
                        <div className="notifications-admin-draft-copy">
                          <strong>{draft.titulo}</strong>
                          <p className="subtle">{draft.descricao}</p>
                          <span className="notifications-admin-draft-meta">
                            {draft.publico} - {draft.tipo}
                          </span>
                        </div>
                        <span className="notifications-admin-draft-tag">{draft.foco}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {!settingsUnavailable && savedSmart && (
                  <div className="notifications-admin-smart">
                    <div className="notifications-admin-smart-header">
                      <strong>Envio automático configurado</strong>
                      <span
                        className={`notifications-admin-smart-badge ${smartStatus === 'running' ? 'is-live' : ''}`}
                      >
                        {smartStatusLabel}
                      </span>
                    </div>
                    <p className="subtle">
                      {nextAutoAt
                        ? `Proximo ciclo: ${smartState?.nextAudience || 'Publico'} (${smartState?.nextObjective || 'engajamento'})`
                        : 'Aguardando o backend calcular a proxima janela de envio.'}
                    </p>
                    {nextAutoAt && (
                      <div className="notifications-admin-smart-line">
                        <span>{formatSmartTime(nextAutoAt)}</span>
                        <span>{smartState?.nextTitle || 'Campanha inteligente'}</span>
                      </div>
                    )}
                    {lastAutoAt && (
                      <div className="notifications-admin-smart-line is-muted">
                        <span>Ultimo disparo</span>
                        <span>{formatSmartTime(lastAutoAt)}</span>
                      </div>
                    )}
                    {smartState?.lastAudience && (
                      <div className="notifications-admin-smart-line is-muted">
                        <span>Publico</span>
                        <span>{smartState.lastAudience}</span>
                      </div>
                    )}
                    {smartState?.lastError && (
                      <div className="notifications-admin-smart-line is-muted">
                        <span>Ultimo erro</span>
                        <span>{smartState.lastError}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div
                className="notifications-admin-card notifications-admin-preview"
                style={{ animationDelay: '0.15s' }}
              >
                <div className="notifications-admin-card-header">
                  <div>
                    <h3>Prévia do aviso</h3>
                  </div>
                </div>
                <div className="notifications-admin-preview-card">
                  <span className="notifications-admin-preview-type">{tipo || 'Sistema'}</span>
                  <h4>{titulo || 'Título da notificação'}</h4>
                  <p>{descricao || 'Mensagem da notificação'}</p>
                  <div className="notifications-admin-preview-meta">
                    <span>{paraTodos ? 'Para todas as contas' : 'Envio individual'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
  );
}
