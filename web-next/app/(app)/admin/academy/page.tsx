'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/firestoreHooks';
import { useAdminDashboardData } from '@/lib/hooks/useAdminDashboardData';
import { firestoreService, type PersonalProfile } from '@/lib/services/firestoreService';
import { fetchAllSupportTickets } from '@/lib/services/support';
import type { SupportTicket } from '@/lib/types/support';
import { getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import styles from './page.module.css';

export default function AcademyPortalPage() {
  const { role, user } = useAuth();
  return <AcademyPortalContent key={`${role || ''}:${user?.uid || ''}`} />;
}

function AcademyPortalContent() {
  const { role, user } = useAuth();
  const ownerUid = user?.uid || '';
  const { overview, loading, error, refresh } = useAdminDashboardData(true);
  const [personals, setPersonals] = useState<PersonalProfile[]>(() => ownerUid && role === 'admin' ? getCachedMemoryList<PersonalProfile>(ownerUid, 'admin-personals') || [] : []);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(() => ownerUid && role === 'admin' ? getCachedMemoryList<SupportTicket>(ownerUid, 'admin-support') || [] : []);
  const [supportError, setSupportError] = useState(false);
  const [personalsError, setPersonalsError] = useState(false);
  const entries = overview?.monthSignups;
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

  const totalPersonals = overview?.totalPersonals ?? '—';
  const totalAlunos = overview?.totalAlunos ?? '—';
  const hasSupport = !loadingSupport && (!supportError || supportTickets.length > 0);

  const recentAlunos = overview?.recentStudents || [];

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
            <p className="academy-error" role="alert">Não foi possível atualizar o diretório de usuários.</p>
            <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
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
                <Link className="button secondary" href="/financeiro">
                  Consultar cobranças
                </Link>
              </div>
            </div>
            <div className="academy-hero-metrics">
              <div>
                <span>Academias cadastradas no mês</span>
                <strong>{loading ? '…' : entries?.academias ?? '—'}</strong>
              </div>
              <div>
                <span>Personais na plataforma</span>
                <strong>{loading ? '...' : totalPersonals}</strong>
              </div>
              <div>
                <span>Alunos na plataforma</span>
                <strong>{loading ? '…' : totalAlunos}</strong>
              </div>
            </div>
          </section>

          <section className="academy-grid">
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
              <div className="academy-entry-grid">
                <div>
                  <span>Alunos</span>
                  <strong>{loading ? '…' : entries?.alunos ?? '—'}</strong>
                </div>
                <div>
                  <span>Personais</span>
                  <strong>{loading ? '…' : entries?.personals ?? '—'}</strong>
                </div>
                <div>
                  <span>Academias</span>
                  <strong>{loading ? '…' : entries?.academias ?? '—'}</strong>
                </div>
                <div>
                  <span>Admins</span>
                  <strong>{loading ? '…' : entries?.admins ?? '—'}</strong>
                </div>
                <div>
                  <span>Total</span>
                  <strong>{loading ? '…' : entries?.total ?? '—'}</strong>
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
                  <p className="subtle">{loading ? 'Consultando cadastros…' : error ? 'Cadastros indisponíveis.' : 'Nenhum cadastro recente.'}</p>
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
                  <p className="subtle">{loading ? 'Consultando alunos…' : error ? 'Alunos indisponíveis.' : 'Nenhum aluno recente.'}</p>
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
          </section>

          <section className="card academy-section">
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
                <span>Valores e status das cobranças por usuário.</span>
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
          </section>
        </div>
      </AdminGate>
    </PageShell>
  );
}
