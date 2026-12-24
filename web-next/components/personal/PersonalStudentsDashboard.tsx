'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { readStudentListFilters, rememberStudentListFilters, type StudentListStatus } from '@/lib/studentListFilters';
import { formatStudentAccess } from '@/lib/studentActivity';
import type { PersonalInviteSetupIssue } from '@/lib/services/personalInvite';
import './PersonalStudentsDashboard.css';

export type PersonalStudentRow = {
  id: string;
  name: string;
  email?: string;
  photoUrl?: string;
  status?: string;
  createdAt?: Date;
  lastActive?: Date;
  vinculoDireto?: boolean;
};

type PersonalStudentsDashboardProps = {
  students: PersonalStudentRow[];
  ownerUid: string;
  personalCode: string;
  inviteLink: string;
  inviteLoading: boolean;
  inviteOnline: boolean;
  inviteIssue?: PersonalInviteSetupIssue;
  onRetryInvite: () => void;
  loading: boolean;
  initialQuery: string | null;
  onCopyLink: () => void;
  onCopyMessage: () => void;
  feedback: string;
  actionId: string;
  actionMessage: string;
  actionError: string;
  onToggleStatus: (student: PersonalStudentRow) => void;
  loadError: string | null;
  onRetry: () => void;
};

const normalizeSearch = (value: string) =>
  value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

function getInitials(value?: string | null) {
  const names = value?.trim().split(/\s+/).filter(Boolean) || [];
  return (names.slice(0, 2).map((name) => name[0]).join('') || 'MH').toUpperCase();
}

function statusFor(student: PersonalStudentRow) {
  if (student.status === 'inativo') return { label: 'Inativo', tone: 'attention' };
  if (needsLinkConfirmation(student)) return { label: 'Vínculo a confirmar', tone: 'new' };
  return { label: 'Ativo', tone: 'good' };
}

const needsLinkConfirmation = (student: PersonalStudentRow) =>
  student.vinculoDireto === false || student.status === 'pendente';

const matchesStatus = {
  todos: () => true,
  ativos: (student: PersonalStudentRow) => student.status === 'ativo' && !needsLinkConfirmation(student),
  atencao: (student: PersonalStudentRow) => student.status === 'inativo',
  novos: needsLinkConfirmation,
};

export default function PersonalStudentsDashboard({
  students,
  ownerUid,
  personalCode,
  inviteLink,
  inviteLoading,
  inviteOnline,
  inviteIssue,
  onRetryInvite,
  loading,
  initialQuery,
  onCopyLink,
  onCopyMessage,
  feedback,
  actionId,
  actionMessage,
  actionError,
  onToggleStatus,
  loadError,
  onRetry,
}: PersonalStudentsDashboardProps) {
  const [storedFilters] = useState(() => readStudentListFilters(ownerUid));
  const [filter, setFilter] = useState(initialQuery === null ? storedFilters.status : 'todos');
  const [query, setQuery] = useState(initialQuery ?? storedFilters.query);
  useEffect(() => rememberStudentListFilters(ownerUid, { query, status: filter }), [ownerUid, query, filter]);

  const visibleStudents = useMemo(() => {
    const term = normalizeSearch(query);
    return students.filter((student) => matchesStatus[filter](student) && (
      !term || normalizeSearch(student.name).includes(term) || normalizeSearch(student.email || '').includes(term)
    ));
  }, [filter, query, students]);
  const hasFilters = Boolean(query.trim()) || filter !== 'todos';
  const listIsLoading = loading && !students.length;
  const canShowTotals = !listIsLoading && (!loadError || students.length > 0);
  const clearFilters = () => { setQuery(''); setFilter('todos'); };
  const total = students.length;
  const active = students.filter(matchesStatus.ativos).length;
  const inactive = students.filter(matchesStatus.atencao).length;
  const pending = students.filter(matchesStatus.novos).length;
  const confirmed = total - pending;
  const weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const activityByDay = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((label, index) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    const count = students.filter((student) => student.lastActive && student.lastActive.toDateString() === date.toDateString()).length;
    return { label, count };
  });
  const maxActivity = Math.max(0, ...activityByDay.map((day) => day.count));

  const filters: Array<{ key: StudentListStatus; label: string; total: number }> = [
    { key: 'todos', label: 'Todos', total },
    { key: 'ativos', label: 'Ativos', total: active },
    { key: 'atencao', label: 'Inativos', total: inactive },
    { key: 'novos', label: 'Pendentes', total: pending },
  ];

  return (
    <div className="personal-students">
      <div className="personal-students-content">
        <section className="personal-students-heading">
          <div>
            <p>Gestão de alunos</p>
            <h1>Alunos</h1>
            <span>Acompanhe cada pessoa, plano e próximo passo.</span>
          </div>
          <div className="personal-students-heading-side">
            <div className="personal-students-metrics">
              <div><strong>{canShowTotals ? active : '—'}</strong><span>Alunos ativos</span></div>
              <div><strong>{canShowTotals ? inactive : '—'}</strong><span>Inativos</span></div>
              <div><strong>{canShowTotals ? pending : '—'}</strong><span>Pendentes</span></div>
            </div>
            <a href="#convite" className="personal-students-invite-top">Convidar aluno</a>
          </div>
        </section>

        <section className="personal-students-main-grid">
          <article className="personal-students-roster">
            <div className="personal-students-section-head">
              <div><h2>Lista de alunos</h2>{canShowTotals && <p>{total} {total === 1 ? 'aluno cadastrado' : 'alunos cadastrados'} na sua equipe.</p>}</div>
              <label className="personal-students-list-search"><span className="sr-only">Filtrar alunos</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou e-mail" /></label>
            </div>
            <div className="personal-students-filters" role="group" aria-label="Filtros de alunos">
              {filters.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={filter === item.key ? 'is-active' : ''}
                  aria-pressed={filter === item.key}
                  onClick={() => setFilter(item.key)}
                >
                  {item.label}{canShowTotals && <span>{item.total}</span>}
                </button>
              ))}
            </div>
            {loadError && (
              <div className="personal-students-action-feedback">
                <p role="alert">{loadError}</p>
                <button type="button" className="button secondary" onClick={onRetry}>Atualizar lista</button>
              </div>
            )}
            {actionError && <p className="personal-students-action-feedback" role="alert">{actionError}</p>}
            {actionMessage && <p className="personal-students-action-feedback" role="status">{actionMessage}</p>}
            {hasFilters && canShowTotals && (
              <div className="personal-students-filter-result">
                <p role="status">{visibleStudents.length} {visibleStudents.length === 1 ? 'aluno exibido' : 'alunos exibidos'}</p>
                <button type="button" className="button secondary" onClick={clearFilters}>Limpar filtros</button>
              </div>
            )}
            {listIsLoading ? <p className="personal-students-loading" role="status">Buscando alunos…</p> : visibleStudents.length ? (
              <div className="personal-students-table" role="table" aria-label="Lista de alunos">
                <div className="personal-students-table-header" role="row">
                  <span role="columnheader">Aluno</span><span role="columnheader">Último acesso</span><span role="columnheader">Status e ações</span>
                </div>
                {visibleStudents.map((student) => {
                  const status = statusFor(student);
                  const identity = (
                    <>
                      <i>{student.photoUrl ? <img src={student.photoUrl} alt="" /> : getInitials(student.name)}</i>
                      <em><strong>{student.name}</strong><small>{student.email}</small></em>
                    </>
                  );
                  return (
                    <div key={student.id} className="personal-students-row" role="row">
                      <div role="cell">
                        {needsLinkConfirmation(student) ? (
                          <div className="personal-students-person">
                            {identity}
                          </div>
                        ) : (
                          <Link href={`/students/${encodeURIComponent(student.id)}`} className="personal-students-person" aria-label={`Ver ficha de ${student.name}`}>
                            {identity}
                          </Link>
                        )}
                      </div>
                      <span role="cell" className="personal-students-activity">
                        <span className="personal-students-row-label">Último acesso</span>
                        <strong>{formatStudentAccess(student.lastActive)}</strong>
                      </span>
                      <div className="personal-students-row-actions" role="cell">
                        <span className={`personal-students-status is-${status.tone}`}>{status.label}</span>
                        {needsLinkConfirmation(student) && (
                          <>
                            {student.status === 'inativo' && <span className="personal-students-status is-new">Vínculo a confirmar</span>}
                            <a href="#convite" className="button secondary sm">Como confirmar vínculo</a>
                          </>
                        )}
                        {student.status !== 'pendente' && (
                          <button
                            type="button"
                            className="button secondary sm"
                            aria-label={`${student.status === 'inativo' ? 'Reativar' : 'Desativar'} ${student.name}`}
                            disabled={Boolean(actionId)}
                            onClick={() => onToggleStatus(student)}
                          >
                            {actionId === student.id ? 'Salvando…' : student.status === 'inativo' ? 'Reativar' : 'Desativar'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : !loadError && (
              <div className="personal-students-empty">
                <strong>{filter === 'novos' && !query.trim() ? 'Nenhum vínculo pendente.' : 'Nenhum aluno encontrado.'}</strong>
                {filter !== 'novos' || query.trim() ? (
                  <span>{total ? 'Ajuste a busca ou o filtro para ver sua equipe.' : 'Use o convite para adicionar seu primeiro aluno.'}</span>
                ) : null}
              </div>
            )}
          </article>

          <aside id="convite" className="personal-students-invite">
            <h2>Convidar ou confirmar vínculo</h2>
            <p>Compartilhe o link com o aluno. Quem já tem cadastro deve entrar com a própria conta e escolher “Vincular convite à minha conta”.</p>
            <div className="personal-students-code"><span>Seu código</span><strong>{personalCode || '--'}</strong>{canShowTotals && <small>{confirmed} {confirmed === 1 ? 'vínculo confirmado' : 'vínculos confirmados'}</small>}</div>
            {inviteLink ? (
              <>
                <label><span>Link de convite</span><input readOnly value={inviteLink} /></label>
                <button type="button" className="personal-students-copy primary" onClick={onCopyLink}>Copiar link</button>
                <button type="button" className="personal-students-copy secondary" onClick={onCopyMessage}>Copiar mensagem</button>
              </>
            ) : inviteLoading ? <p className="personal-students-feedback" role="status">Preparando seu convite…</p>
              : !inviteOnline ? <p className="personal-students-feedback" role="status">Reconecte-se para preparar o convite.</p>
              : (
                <>
                  <p className="personal-students-feedback" role="status">{inviteIssue?.message || 'Não foi possível preparar o convite.'}</p>
                  {inviteIssue?.retryable === false
                    ? <Link href="/support" className="button secondary">Abrir suporte</Link>
                    : <button type="button" className="personal-students-copy primary" onClick={onRetryInvite}>Tentar novamente</button>}
                </>
              )}
            {feedback ? <p className="personal-students-feedback" role="status">{feedback}</p> : null}
            {pending > 0 && (
              <div className="personal-students-tip">
                <strong>Alunos com cadastro antigo</strong>
                <span>O vínculo é confirmado quando o aluno abre o convite e aceita na própria conta.</span>
              </div>
            )}
          </aside>
        </section>

        {canShowTotals && <section className="personal-students-insights">
          <div className="personal-students-chart-copy"><h2>Último acesso dos alunos</h2><p>Distribuição dos acessos mais recentes nesta semana.</p></div>
          <div className="personal-students-chart" role="img" aria-label="Últimos acessos por dia nesta semana">
            {maxActivity ? activityByDay.map((day) => <div key={day.label}><i style={{ height: `${day.count ? Math.max(12, (day.count / maxActivity) * 92) : 0}%` }} /><span>{day.label}</span><small>{day.count || ''}</small></div>) : <div className="personal-students-chart-empty">Sem acessos registrados nesta semana.</div>}
          </div>
          <div className="personal-students-observations"><h2>Principais observações</h2><p>{active ? `${active} ${active === 1 ? 'aluno segue' : 'alunos seguem'} em acompanhamento ativo.` : 'Nenhum aluno ativo com vínculo confirmado.'}</p><p>{inactive ? `${inactive} ${inactive === 1 ? 'aluno está inativo' : 'alunos estão inativos'}.` : 'Nenhum aluno inativo.'}</p></div>
        </section>}
      </div>
    </div>
  );
}
