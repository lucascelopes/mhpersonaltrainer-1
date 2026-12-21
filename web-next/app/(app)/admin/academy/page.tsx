'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  collection,
  collectionGroup,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/firestoreHooks';
import { useAdminDashboardData } from '@/lib/hooks/useAdminDashboardData';
import { getFirebaseDb } from '@/lib/services/firebase';
import { firestoreService, type PersonalProfile } from '@/lib/services/firestoreService';
import { formatCurrency } from '@/lib/services/payments';
import { fetchAllSupportTickets } from '@/lib/services/support';
import type { PaymentRecord } from '@/lib/types/finance';
import type { SupportTicket } from '@/lib/types/support';
import { getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import styles from './page.module.css';

type EntryCounts = {
  total: number | null;
  personals: number | null;
  alunos: number | null;
  academias: number | null;
  admins: number | null;
};

const isEnabledFlag = (value: unknown) => value === true || value === 'true' || value === 1;
const formatSampleValue = (value: number, available: boolean) => available ? formatCurrency(value) : '—';

const mapPayment = (id: string, data: any): PaymentRecord => ({
  id,
  valorDaCombranca: Number(data.valorDaCombranca) || 0,
  todoDiaDoMes: data.todoDiaDoMes,
  descricao: data.descricao || 'Cobrança',
  pago: isEnabledFlag(data.Pago ?? data.pago),
  repetirPMes: data.repetirPMes,
  diaDoPagamento: data.diaDoPagamento ?? data.todoDiaDoMes,
  datas: (data.datas || []).map((item: any) => (item?.toDate ? item.toDate() : new Date(item))),
  checkoutUrl: data.checkoutUrl || data.checkout_url,
  stripeSessionId: data.stripeSessionId || data.stripe_session_id,
  stripePaymentIntentId: data.stripePaymentIntentId || data.paymentIntentId,
  stripeStatus: data.stripeStatus || data.status,
});

const getPaymentDate = (payment: PaymentRecord) => {
  if (!payment.datas?.length) return null;
  const last = payment.datas[payment.datas.length - 1];
  if (!last) return null;
  const date = last instanceof Date ? last : new Date(last);
  return Number.isNaN(date.getTime()) ? null : date;
};

export default function AcademyPortalPage() {
  const { role, user } = useAuth();
  return <AcademyPortalContent key={`${role || ''}:${user?.uid || ''}`} />;
}

function AcademyPortalContent() {
  const { role, user } = useAuth();
  const ownerUid = user?.uid || '';
  const { overview, loading, error } = useAdminDashboardData(true);
  const [personals, setPersonals] = useState<PersonalProfile[]>(() => ownerUid && role === 'admin' ? getCachedMemoryList<PersonalProfile>(ownerUid, 'admin-personals') || [] : []);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(() => ownerUid && role === 'admin' ? getCachedMemoryList<SupportTicket>(ownerUid, 'admin-support') || [] : []);
  const [payments, setPayments] = useState<PaymentRecord[]>(() => ownerUid && role === 'admin' ? getCachedMemoryList<PaymentRecord>(ownerUid, 'admin-payments') || [] : []);
  const [financeError, setFinanceError] = useState('');
  const [supportError, setSupportError] = useState(false);
  const [personalsError, setPersonalsError] = useState(false);
  const [entries, setEntries] = useState<EntryCounts>(() => ownerUid && role === 'admin' ? getCachedMemoryList<EntryCounts>(ownerUid, 'admin-entries')?.[0] || {
    total: null,
    personals: null,
    alunos: null,
    academias: null,
    admins: null,
  } : { total: null, personals: null, alunos: null, academias: null, admins: null });
  const [entriesError, setEntriesError] = useState('');
  const [loadingEntries, setLoadingEntries] = useState(false);
  const [loadingPayments, setLoadingPayments] = useState(() => !getCachedMemoryList(ownerUid, 'admin-payments'));
  const [loadingSupport, setLoadingSupport] = useState(() => !getCachedMemoryList(ownerUid, 'admin-support'));
  const [loadingPersonals, setLoadingPersonals] = useState(() => !getCachedMemoryList(ownerUid, 'admin-personals'));

  useEffect(() => {
    if (role !== 'admin') return;
    let active = true;
    const cached = getCachedMemoryList<PersonalProfile>(ownerUid, 'admin-personals');
    setPersonals(cached || []);
    setLoadingPersonals(cached === null);
    setPersonalsError(false);
    firestoreService
      .fetchPersonals(8, { throwOnError: true })
      .then((data) => {
        if (!active) return;
        setPersonals(data);
        rememberMemoryList(ownerUid, 'admin-personals', data);
      })
      .catch(() => {
        if (active) setPersonalsError(true);
      })
      .finally(() => {
        if (active) setLoadingPersonals(false);
      });
    return () => {
      active = false;
    };
  }, [role, ownerUid]);

  useEffect(() => {
    if (role !== 'admin') return;
    let active = true;
    const cached = getCachedMemoryList<SupportTicket>(ownerUid, 'admin-support');
    setSupportTickets(cached || []);
    setLoadingSupport(cached === null);
    setSupportError(false);
    fetchAllSupportTickets()
      .then((result) => {
        if (!active) return;
        if (result.data) {
          setSupportTickets(result.data);
          rememberMemoryList(ownerUid, 'admin-support', result.data);
        } else setSupportError(true);
      })
      .finally(() => {
        if (active) setLoadingSupport(false);
      });
    return () => {
      active = false;
    };
  }, [role, ownerUid]);

  useEffect(() => {
    if (role !== 'admin') return;
    let active = true;
    const cached = getCachedMemoryList<PaymentRecord>(ownerUid, 'admin-payments');
    setPayments(cached || []);
    setLoadingPayments(cached === null);
    setFinanceError('');
    const loadPayments = async () => {
      try {
        const db = getFirebaseDb();
        const ref = collectionGroup(db, 'pagamentos');
        const snapshot = await getDocs(query(ref, limit(200)));
        if (!active) return;
        const data = snapshot.docs.map((docItem) => mapPayment(docItem.ref.path, docItem.data()));
        setPayments(data);
        rememberMemoryList(ownerUid, 'admin-payments', data);
      } catch {
        if (!active) return;
        setFinanceError('Não foi possível atualizar as cobranças.');
      } finally {
        if (active) setLoadingPayments(false);
      }
    };
    loadPayments();
    return () => {
      active = false;
    };
  }, [role, ownerUid]);

  useEffect(() => {
    if (role !== 'admin') return;
    let active = true;
    const cached = getCachedMemoryList<EntryCounts>(ownerUid, 'admin-entries')?.[0];
    if (cached) setEntries(cached);
    setLoadingEntries(!cached);
    setEntriesError('');
    const loadEntries = async () => {
      try {
        const db = getFirebaseDb();
        const usersRef = collection(db, 'users');
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const snapshot = await getDocs(query(
          usersRef,
          where('created_time', '>=', startOfMonth),
          where('created_time', '<', startOfNextMonth)
        ));
        if (!active) return;
        let total = 0;
        let personalsCount = 0;
        let adminsCount = 0;
        let academiasCount = 0;
        let alunosCount = 0;
        snapshot.forEach((docItem) => {
          const data = docItem.data();
          total += 1;
          if (isEnabledFlag(data.admin)) {
            adminsCount += 1;
          } else if (isEnabledFlag(data.academyAccount)) {
            academiasCount += 1;
          } else if (isEnabledFlag(data.professorAccount)) {
            personalsCount += 1;
          } else {
            alunosCount += 1;
          }
        });
        const nextEntries = {
          total,
          personals: personalsCount,
          alunos: alunosCount,
          academias: academiasCount,
          admins: adminsCount,
        };
        setEntries(nextEntries);
        rememberMemoryList(ownerUid, 'admin-entries', [nextEntries]);
      } catch (err: any) {
        if (!active) return;
        setEntriesError(err.message || 'Erro ao carregar cadastros.');
      } finally {
        if (active) setLoadingEntries(false);
      }
    };
    loadEntries();
    return () => {
      active = false;
    };
  }, [role, ownerUid]);

  const totalUsers = overview?.totalUsers ?? '—';
  const totalPersonals = overview?.totalPersonals ?? '—';
  const totalAlunos = overview?.totalAlunos ?? '—';
  const hasPayments = !loadingPayments && (!financeError || payments.length > 0);
  const hasSupport = !loadingSupport && (!supportError || supportTickets.length > 0);

  const recentAlunos = useMemo(
    () => (overview?.recentUsers || []).filter((user) => user.role === 'aluno').slice(0, 6),
    [overview?.recentUsers]
  );

  const paymentSummary = useMemo(() => {
    const paid = payments.filter((item) => item.pago);
    const pending = payments.filter((item) => !item.pago);
    const totalPaid = paid.reduce((sum, item) => sum + (item.valorDaCombranca || 0), 0);
    const totalPending = pending.reduce((sum, item) => sum + (item.valorDaCombranca || 0), 0);
    const ticketMedio = paid.length ? totalPaid / paid.length : 0;
    const recentPayments = [...payments]
      .sort((a, b) => (getPaymentDate(b)?.getTime() || 0) - (getPaymentDate(a)?.getTime() || 0))
      .slice(0, 6);
    return {
      totalPaid,
      totalPending,
      ticketMedio,
      recentPayments,
    };
  }, [payments]);

  const supportSummary = useMemo(() => {
    const total = supportTickets.length;
    const abertas = supportTickets.filter((ticket) => !ticket.resposta).length;
    const alta = supportTickets.filter((ticket) => ticket.priority === 'Alta').length;
    const recente = supportTickets.slice(0, 5);
    return { total, abertas, alta, recente };
  }, [supportTickets]);

  return (
    <PageShell
      title="Academias"
      breadcrumbs={[{ label: 'Admin', href: '/admin' }]}
    >
      <AdminGate>
        {error && (
          <div className="card" style={{ marginBottom: 24 }}>
            <p style={{ color: '#c0392b' }}>{error}</p>
          </div>
        )}

        <div className={`academy-panel ${styles.portal}`}>
          <section className="academy-hero-card">
            <div className="academy-hero-content">
              <h2>Cadastros de academias</h2>
              <p className="subtle">
                Consulte os cadastros e o status de acesso no diretório de usuários.
              </p>
              <div className="academy-hero-actions">
                <Link className="button" href="/admin/users?role=academy">
                  Ver academias cadastradas
                </Link>
                <Link className="button secondary" href="/admin/support">
                  Ver chamados
                </Link>
              </div>
            </div>
            <div className="academy-hero-metrics">
              <div>
                <span>Academias cadastradas no mês</span>
                <strong>{loadingEntries ? '…' : entries.academias ?? '—'}</strong>
              </div>
              <div>
                <span>Personais na plataforma</span>
                <strong>{loading ? '...' : totalPersonals}</strong>
              </div>
              <div>
                <span>Usuários na plataforma</span>
                <strong>{loading ? '...' : totalUsers}</strong>
              </div>
            </div>
          </section>

          <section className="academy-kpi-grid">
            <div className="academy-kpi-card">
              <span>Recebido (amostra)</span>
              <strong>{formatSampleValue(paymentSummary.totalPaid, hasPayments)}</strong>
              <small>{loadingPayments ? 'Consultando cobranças…' : 'Amostra de até 200 cobranças'}</small>
            </div>
            <div className="academy-kpi-card">
              <span>Pendente (amostra)</span>
              <strong>{formatSampleValue(paymentSummary.totalPending, hasPayments)}</strong>
              <small>Valores aguardando confirmação</small>
            </div>
            <div className="academy-kpi-card">
              <span>Ticket médio da amostra</span>
              <strong>{formatSampleValue(paymentSummary.ticketMedio, hasPayments && payments.some((payment) => payment.pago))}</strong>
              <small>Baseado nos pagamentos pagos</small>
            </div>
            <div className="academy-kpi-card">
              <span>Cadastros do mês</span>
              <strong>{loadingEntries ? '...' : entries.total ?? '--'}</strong>
              <small>Cadastros desde o início do mês</small>
            </div>
          </section>

          <section className="academy-grid">
            <div className="card academy-section">
              <div className="academy-section-header">
                <div>
                  <h3>Amostra de cobranças da plataforma</h3>
                  <p className="subtle">Até 200 registros. Consulte o financeiro para ver as cobranças por usuário.</p>
                </div>
                <Link href="/financeiro" className="personal-link">
                  Ver financeiro
                </Link>
              </div>
              {financeError && <p className="academy-error" role="alert">{financeError}{payments.length > 0 ? ' A amostra exibida pode estar desatualizada.' : ''}</p>}
              <div className="academy-list">
                {paymentSummary.recentPayments.length ? (
                  paymentSummary.recentPayments.map((payment) => (
                    <div key={payment.id} className="academy-list-item">
                      <div>
                        <strong>{payment.descricao || 'Cobrança'}</strong>
                        <span>
                          {getPaymentDate(payment) ? formatDate(getPaymentDate(payment)) : 'Data não informada'}
                        </span>
                      </div>
                      <div className="academy-list-meta">
                        <span className={`academy-pill ${payment.pago ? 'is-paid' : 'is-pending'}`}>
                          {payment.pago ? 'Pago' : 'Pendente'}
                        </span>
                        <strong>{formatCurrency(payment.valorDaCombranca || 0)}</strong>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="subtle">
                    {loadingPayments ? 'Consultando cobranças…' : financeError ? 'Cobranças indisponíveis.' : 'Nenhuma cobrança encontrada.'}
                  </p>
                )}
              </div>
            </div>

            <div className="card academy-section">
              <div className="academy-section-header">
                <div>
                  <h3>Cadastros do mês</h3>
                  <p className="subtle">Novos cadastros por perfil.</p>
                </div>
                <Link href="/admin/users" className="personal-link">
                  Ver usuários
                </Link>
              </div>
              {entriesError && <p className="academy-error">{entriesError}</p>}
              <div className="academy-entry-grid">
                <div>
                  <span>Alunos</span>
                  <strong>{loadingEntries ? '...' : entries.alunos ?? '--'}</strong>
                </div>
                <div>
                  <span>Personais</span>
                  <strong>{loadingEntries ? '...' : entries.personals ?? '--'}</strong>
                </div>
                <div>
                  <span>Academias</span>
                  <strong>{loadingEntries ? '...' : entries.academias ?? '--'}</strong>
                </div>
                <div>
                  <span>Admins</span>
                  <strong>{loadingEntries ? '...' : entries.admins ?? '--'}</strong>
                </div>
                <div>
                  <span>Total</span>
                  <strong>{loadingEntries ? '...' : entries.total ?? '--'}</strong>
                </div>
              </div>
              <div className="academy-list">
                {overview?.recentUsers?.length ? (
                  overview.recentUsers.slice(0, 6).map((user) => (
                    <div key={user.id} className="academy-list-item">
                      <div>
                        <strong>{user.name}</strong>
                        <span>{user.email || 'E-mail não informado'}</span>
                      </div>
                      <div className="academy-list-meta">
                        <span className="academy-pill">{user.role}</span>
                        <strong>{user.createdAt ? formatDate(user.createdAt) : '-'}</strong>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="subtle">{loading ? 'Carregando...' : 'Nenhum cadastro recente.'}</p>
                )}
              </div>
            </div>
          </section>

          <section className="academy-grid">
            <div className="card academy-section">
              <div className="academy-section-header">
                <div>
                  <h3>Personais na plataforma</h3>
                </div>
                <Link href="/admin/users?role=personal" className="personal-link">
                  Ver todos
                </Link>
              </div>
              {personalsError && <p className="academy-error" role="alert">Não foi possível atualizar a lista de personais.</p>}
              <div className="academy-list">
                {personals.length ? (
                  personals.map((personal) => (
                    <div key={personal.id} className="academy-list-item">
                      <div>
                        <strong>{personal.displayName}</strong>
                        <span>
                          {personal.cidade ? `${personal.cidade}${personal.estado ? ` / ${personal.estado}` : ''}` : 'Cidade não informada'}
                        </span>
                      </div>
                      <div className="academy-list-meta">
                        <span className="academy-pill">Código {personal.codigoPersonal ?? '--'}</span>
                        <strong>{personal.servicos?.length || 0} serviços</strong>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="subtle">
                    {loadingPersonals ? 'Consultando personais…' : personalsError ? 'Lista de personais indisponível.' : 'Nenhum personal encontrado.'}
                  </p>
                )}
              </div>
            </div>

            <div className="card academy-section">
              <div className="academy-section-header">
                <div>
                  <h3>Alunos recentes</h3>
                  <p className="subtle">Últimos alunos cadastrados.</p>
                </div>
                <Link href="/admin/users?role=aluno" className="personal-link">
                  Ver alunos
                </Link>
              </div>
              <div className="academy-list">
                {recentAlunos.length ? (
                  recentAlunos.map((aluno) => (
                    <div key={aluno.id} className="academy-list-item">
                      <div>
                        <strong>{aluno.name}</strong>
                        <span>{aluno.email || 'E-mail não informado'}</span>
                      </div>
                      <div className="academy-list-meta">
                        <span className="academy-pill">Aluno</span>
                        <strong>{aluno.createdAt ? formatDate(aluno.createdAt) : '-'}</strong>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="subtle">{loading ? 'Carregando...' : 'Nenhum aluno recente.'}</p>
                )}
              </div>
            </div>
          </section>

          <section className="academy-grid">
            <div className="card academy-section">
              <div className="academy-section-header">
                <div>
                  <h3>Chamados de suporte</h3>
                </div>
                <Link href="/admin/support" className="personal-link">
                  Ver fila de atendimento
                </Link>
              </div>
              {supportError && <p className="academy-error" role="alert">Não foi possível atualizar os chamados.{supportTickets.length > 0 ? ' A lista exibida pode estar desatualizada.' : ''}</p>}
              <div className="academy-support-grid">
                <div>
                  <span>Chamados</span>
                  <strong>{hasSupport ? supportSummary.total : '—'}</strong>
                </div>
                <div>
                  <span>Em aberto</span>
                  <strong>{hasSupport ? supportSummary.abertas : '—'}</strong>
                </div>
                <div>
                  <span>Alta prioridade</span>
                  <strong>{hasSupport ? supportSummary.alta : '—'}</strong>
                </div>
              </div>
              <div className="academy-list">
                {supportSummary.recente.length ? (
                  supportSummary.recente.map((ticket) => (
                    <div key={ticket.id} className="academy-list-item">
                      <div>
                        <strong>{ticket.titulo}</strong>
                        <span>{ticket.categoria || 'Sem categoria'}</span>
                      </div>
                      <div className="academy-list-meta">
                        <span className="academy-pill">{ticket.priority || 'Baixa'}</span>
                        <strong>{ticket.data ? formatDate(ticket.data) : '-'}</strong>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="subtle">
                    {loadingSupport ? 'Consultando chamados…' : supportError ? 'Chamados indisponíveis.' : 'Nenhum chamado encontrado.'}
                  </p>
                )}
              </div>
            </div>

            <div className="card academy-section">
              <div className="academy-section-header">
                <div>
                  <h3>Atalhos da administração</h3>
                </div>
              </div>
              <div className="academy-actions-grid">
                <Link href="/admin/users" className="academy-action-card">
                  <strong>Gerenciar usuários</strong>
                  <span>Permissões, bloqueios e acesso.</span>
                </Link>
                <Link href="/financeiro" className="academy-action-card">
                  <strong>Fluxo financeiro</strong>
                  <span>Pagamentos, repasses e cobranças.</span>
                </Link>
                <Link href="/workouts" className="academy-action-card">
                  <strong>Treinos da base</strong>
                  <span>Biblioteca e padrões de treino.</span>
                </Link>
                <Link href="/admin/support" className="academy-action-card">
                  <strong>Central de suporte</strong>
                  <span>Consulte e responda aos chamados.</span>
                </Link>
              </div>
              <div className="academy-split-list">
                <div>
                  <span>Personais cadastrados</span>
                  <strong>{loading ? '...' : totalPersonals}</strong>
                </div>
                <div>
                  <span>Alunos cadastrados</span>
                  <strong>{loading ? '...' : totalAlunos}</strong>
                </div>
                <div>
                  <span>Novos personais no mês</span>
                  <strong>{loadingEntries ? '...' : entries.personals ?? '--'}</strong>
                </div>
                <div>
                  <span>Novos alunos no mês</span>
                  <strong>{loadingEntries ? '...' : entries.alunos ?? '--'}</strong>
                </div>
              </div>
            </div>
          </section>
        </div>
      </AdminGate>
    </PageShell>
  );
}
