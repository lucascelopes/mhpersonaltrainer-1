'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import PageShell from '@/components/PageShell';
import PersonalWorkspaceGate from '@/components/PersonalWorkspaceGate';
import DataTable from '@/components/data/DataTable';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { formatDate } from '@/lib/firestoreHooks';
import { daysSinceStudentAccess } from '@/lib/studentActivity';
import type { Aluno } from '@/lib/services/firestoreService';

type StatusFilter = 'todos' | 'ativo' | 'inativo' | 'pendente';
type ActivityFilter = 'todos' | 'ok' | 'atencao' | 'critico';

const normalize = (value?: string) => (value || '').toLowerCase().trim();

const statusLabel = (status: Aluno['status']) => {
  if (status === 'ativo') return 'Ativo';
  if (status === 'inativo') return 'Inativo';
  return 'Pendente';
};

const getStudentSignal = (aluno: Aluno) => {
  const inactivityDays = daysSinceStudentAccess(aluno.ultimoAcesso);
  if (aluno.status !== 'ativo') {
    return { label: 'Base inativa', tone: 'critico' as const };
  }
  if (inactivityDays === null || inactivityDays >= 30) {
    return { label: 'Sem acesso recente', tone: 'critico' as const };
  }
  if (inactivityDays >= 7) {
    return { label: 'Sem acesso na última semana', tone: 'atencao' as const };
  }
  return { label: 'Acesso recente', tone: 'ok' as const };
};

export default function PersonalSummaryPage() {
  return (
    <PersonalWorkspaceGate>
      <PersonalSummaryContent />
    </PersonalWorkspaceGate>
  );
}

function PersonalSummaryContent() {
  const dashboard = useDashboardData();
  const hasRoster = dashboard.hasLoadedOnce && (!dashboard.error || dashboard.alunos.length > 0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('todos');

  const totalAlunos = dashboard.stats.totalAlunos ?? dashboard.alunos.length;
  const alunosAtivos =
    dashboard.stats.alunosAtivos ??
    dashboard.alunos.filter((aluno) => aluno.status === 'ativo').length;
  const alunosInativos = dashboard.alunos.filter((aluno) => aluno.status === 'inativo').length;
  const alunosPendentes = dashboard.alunos.filter((aluno) => aluno.status === 'pendente').length;
  const acessosHoje = dashboard.alunos.filter((aluno) => daysSinceStudentAccess(aluno.ultimoAcesso) === 0).length;
  const semEmail = dashboard.alunos.filter((aluno) => !normalize(aluno.email).includes('@')).length;

  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const novosNoMes = dashboard.alunos.filter((aluno) => {
    const since = aluno.personalVinculadoEm || aluno.alunoDesde;
    return since && since >= startOfMonth && since <= now;
  }).length;

  const alunosSemAcesso7 = dashboard.alunos.filter((aluno) => {
    const inactivityDays = daysSinceStudentAccess(aluno.ultimoAcesso);
    return inactivityDays === null || inactivityDays >= 7;
  }).length;

  const alunosSemAcesso30 = dashboard.alunos.filter((aluno) => {
    const inactivityDays = daysSinceStudentAccess(aluno.ultimoAcesso);
    return inactivityDays === null || inactivityDays >= 30;
  }).length;

  const taxaAtivos = totalAlunos > 0 ? Math.round((alunosAtivos / totalAlunos) * 100) : 0;
  const taxaAtividadeRecente =
    totalAlunos > 0 ? Math.max(0, Math.round(((totalAlunos - alunosSemAcesso7) / totalAlunos) * 100)) : 0;

  const priorityStudents = useMemo(() => {
    const score = (aluno: Aluno) => {
      const inactivityDays = daysSinceStudentAccess(aluno.ultimoAcesso);
      let points = 0;
      if (aluno.status !== 'ativo') points += 100;
      if (inactivityDays === null) points += 80;
      else if (inactivityDays >= 30) points += 70;
      else if (inactivityDays > 14) points += 45;
      else if (inactivityDays >= 7) points += 20;
      if (!normalize(aluno.email).includes('@')) points += 8;
      return points;
    };

    return [...dashboard.alunos]
      .sort((a, b) => score(b) - score(a))
      .slice(0, 6);
  }, [dashboard.alunos]);

  const filteredStudents = useMemo(() => {
    const query = normalize(search);
    return dashboard.alunos.filter((aluno) => {
      const bySearch =
        !query ||
        normalize(aluno.nome).includes(query) ||
        normalize(aluno.email).includes(query);
      const byStatus = statusFilter === 'todos' || aluno.status === statusFilter;
      const signal = getStudentSignal(aluno);
      const byActivity = activityFilter === 'todos' || signal.tone === activityFilter;
      return bySearch && byStatus && byActivity;
    });
  }, [dashboard.alunos, search, statusFilter, activityFilter]);

  const todayLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('pt-BR', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
      }).format(new Date()),
    []
  );

  return (
    <PageShell
      title="Resumo do personal"
      description="Acompanhe os cadastros e os últimos acessos dos seus alunos."
      breadcrumbs={[{ label: 'Painel', href: '/app' }]}
    >
      <section className="personal-summary-page">
        <div className="personal-summary-hero card">
          <div>
            <p className="personal-summary-eyebrow">Visao diaria</p>
            <h2>O que precisa da sua atencao hoje?</h2>
            <p className="subtle">
              {todayLabel}. Confira quem entrou recentemente e quem está há mais tempo sem acessar.
            </p>
          </div>
          <div className="personal-summary-hero-actions">
            <Link href="/students" className="button secondary sm">
              Gerir alunos
            </Link>
            <Link href="/schedule" className="button secondary sm">
              Abrir agenda
            </Link>
            <Link href="/workout/create" className="button sm">
              Criar treino
            </Link>
          </div>
        </div>

        {dashboard.error && (
          <div className="personal-summary-alert">
            <p role="status">{hasRoster
              ? 'Não foi possível atualizar o resumo. Mostrando os últimos dados disponíveis.'
              : 'Não foi possível consultar os alunos.'}</p>
            <button type="button" className="button secondary sm" onClick={() => void dashboard.refresh()}>
              Atualizar resumo
            </button>
          </div>
        )}
        {!hasRoster && !dashboard.error && <p className="subtle" role="status">Buscando alunos…</p>}
        {hasRoster && <>
        <div className="personal-summary-kpis">
          <article className="personal-summary-kpi card">
            <span>Total de alunos</span>
            <strong>{totalAlunos}</strong>
            <small>{alunosAtivos} ativos na base</small>
          </article>
          <article className="personal-summary-kpi card">
            <span>Alunos que acessaram hoje</span>
            <strong>{acessosHoje}</strong>
            <small>{alunosSemAcesso7} sem acesso na última semana</small>
          </article>
          <article className="personal-summary-kpi card">
            <span>Base ativa</span>
            <strong>{taxaAtivos}%</strong>
            <small>{alunosInativos} inativos e {alunosPendentes} pendentes</small>
          </article>
          <article className="personal-summary-kpi card">
            <span>Entrada no mes</span>
            <strong>{novosNoMes}</strong>
            <small>{semEmail} alunos sem email valido</small>
          </article>
        </div>

        <div className="personal-summary-questions">
          <article className="personal-summary-question card">
            <p className="personal-summary-question-title">Sem acesso na última semana</p>
            <strong>{alunosSemAcesso7} {alunosSemAcesso7 === 1 ? 'aluno' : 'alunos'}</strong>
          </article>
          <article className="personal-summary-question card">
            <p className="personal-summary-question-title">Sem acesso nos últimos 30 dias</p>
            <strong>{alunosSemAcesso30} {alunosSemAcesso30 === 1 ? 'aluno' : 'alunos'}</strong>
          </article>
          <article className="personal-summary-question card">
            <p className="personal-summary-question-title">Acessaram na última semana</p>
            <strong>{taxaAtividadeRecente}% dos alunos</strong>
          </article>
        </div>

        <div className="personal-summary-panels">
          <article className="personal-summary-priority card">
            <div className="personal-summary-panel-head">
              <div>
                <h3>Prioridades de acompanhamento</h3>
                <p className="subtle">Alunos ordenados por situação da conta e tempo sem acesso.</p>
              </div>
            </div>
            <ul className="personal-summary-priority-list">
              {priorityStudents.length ? (
                priorityStudents.map((aluno) => {
                  const inactivityDays = daysSinceStudentAccess(aluno.ultimoAcesso);
                  const signal = getStudentSignal(aluno);
                  return (
                    <li key={aluno.id} className="personal-summary-priority-item">
                      <div>
                        <strong>{aluno.nome}</strong>
                        <span>{inactivityDays === null ? 'Sem acesso registrado' : `${inactivityDays} dias sem acessar`}</span>
                      </div>
                      <div className="personal-summary-priority-badges">
                        <span className={`personal-summary-badge is-${aluno.status}`}>{statusLabel(aluno.status)}</span>
                        <span className={`personal-summary-signal is-${signal.tone}`}>{signal.label}</span>
                      </div>
                    </li>
                  );
                })
              ) : (
                <li className="personal-summary-priority-item is-empty">
                  <span className="subtle">Nenhum aluno para priorizar no momento.</span>
                </li>
              )}
            </ul>
          </article>

          <article className="personal-summary-distribution card">
            <div className="personal-summary-panel-head">
              <div>
                <h3>Composicao da base</h3>
                <p className="subtle">Distribuicao por status e atividade.</p>
              </div>
            </div>
            <div className="personal-summary-bars">
              <div>
                <span>Ativos</span>
                <div><i style={{ width: `${totalAlunos ? (alunosAtivos / totalAlunos) * 100 : 0}%` }} /></div>
                <strong>{alunosAtivos}</strong>
              </div>
              <div>
                <span>Inativos</span>
                <div><i style={{ width: `${totalAlunos ? (alunosInativos / totalAlunos) * 100 : 0}%` }} /></div>
                <strong>{alunosInativos}</strong>
              </div>
              <div>
                <span>Pendentes</span>
                <div><i style={{ width: `${totalAlunos ? (alunosPendentes / totalAlunos) * 100 : 0}%` }} /></div>
                <strong>{alunosPendentes}</strong>
              </div>
              <div>
                <span>Sem acesso no último mês</span>
                <div><i style={{ width: `${totalAlunos ? (alunosSemAcesso30 / totalAlunos) * 100 : 0}%` }} /></div>
                <strong>{alunosSemAcesso30}</strong>
              </div>
            </div>
          </article>
        </div>

        <article className="personal-summary-table card">
          <div className="personal-summary-panel-head">
            <div>
              <h3>Base completa de alunos</h3>
              <p className="subtle">Filtre por status, atividade e localize rapidamente quem atender primeiro.</p>
            </div>
            <span className="personal-summary-total">{filteredStudents.length} de {dashboard.alunos.length}</span>
          </div>

          <div className="personal-summary-filters">
            <label>
              Buscar aluno
              <input
                type="text"
                placeholder="Nome ou email"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              Status
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              >
                <option value="todos">Todos</option>
                <option value="ativo">Ativo</option>
                <option value="inativo">Inativo</option>
                <option value="pendente">Pendente</option>
              </select>
            </label>
            <label>
              Faixa de acesso
              <select
                value={activityFilter}
                onChange={(event) => setActivityFilter(event.target.value as ActivityFilter)}
              >
                <option value="todos">Todos</option>
                <option value="ok">Acesso recente</option>
                <option value="atencao">Sem acesso na última semana</option>
                <option value="critico">Acesso suspenso ou sem acesso recente</option>
              </select>
            </label>
          </div>

          <DataTable
            rows={filteredStudents}
            columns={[
              { key: 'nome', label: 'Aluno', render: (row) => <strong>{row.nome}</strong> },
              {
                key: 'email',
                label: 'Email',
                render: (row) => (
                  <span className={normalize(row.email).includes('@') ? '' : 'personal-summary-muted'}>
                    {normalize(row.email).includes('@') ? row.email : 'Nao informado'}
                  </span>
                ),
              },
              {
                key: 'status',
                label: 'Status',
                render: (row) => (
                  <span className={`personal-summary-badge is-${row.status}`}>{statusLabel(row.status)}</span>
                ),
              },
              {
                key: 'ultimoAcesso',
                label: 'Último acesso',
                render: (row) => {
                  const inactivityDays = daysSinceStudentAccess(row.ultimoAcesso);
                  if (inactivityDays === null) return 'Sem registro';
                  return `${formatDate(row.ultimoAcesso)} (${inactivityDays}d)`;
                },
              },
              {
                key: 'alunoDesde',
                label: 'Aluno desde',
                render: (row) => formatDate(row.alunoDesde),
              },
              {
                key: 'sinal',
                label: 'Sinal',
                render: (row) => {
                  const signal = getStudentSignal(row);
                  return (
                    <span className={`personal-summary-signal is-${signal.tone}`}>{signal.label}</span>
                  );
                },
              },
            ]}
            rowClassName={(row) => {
              const signal = getStudentSignal(row);
              return `personal-summary-row is-${signal.tone}`;
            }}
            emptyMessage="Nenhum aluno encontrado com esses filtros."
          />
        </article>
        </>}
      </section>
    </PageShell>
  );
}
