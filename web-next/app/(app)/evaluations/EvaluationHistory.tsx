'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { useAuth } from '@/lib/auth';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import {
  getEvaluationStatusColor,
  getEvaluationStatusLabel,
  getEvaluationTypeLabel,
} from '@/lib/services/evaluations';
import { getEvaluationDate, isEvaluationType, resolveEvaluationStatus } from '@/lib/evaluationStatus';
import { confirmLinkedStudent } from '@/lib/services/firestoreService';
import { adminStudentBreadcrumb, readAdminStudentId } from '@/lib/adminStudentScope';
import type { EvaluationType } from '@/lib/types/evaluation';
import styles from './evaluationMobile.module.css';

interface EvaluationRow {
  id: string;
  createdAt?: any;
  data?: any;
  status?: string;
  date?: any;
  prazoResposta?: unknown;
  dataLimite?: unknown;
  dateForAvaliacaoPostural?: unknown;
}

type FilterId = 'all' | EvaluationType;

const filterOptions: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'online', label: 'Online' },
  { id: 'postural', label: 'Postural' },
  { id: 'personalizada', label: 'Personalizada' },
  { id: 'fisica', label: 'Física' },
];

const evaluationAreas = [
  { title: 'Avaliação online', text: 'Medidas e observações', href: '/evaluations/online' },
  { title: 'Avaliação postural', text: 'Fotos e recomendações', href: '/evaluations/postural' },
  { title: 'Avaliação personalizada', text: 'Questionários e devolutivas', href: '/evaluations/personalizada' },
  { title: 'Avaliação física', text: 'Medidas e composição corporal', href: '/evaluations/fisica' },
];

const assistantPrompts = [
  { label: 'Rascunho de avaliação postural', prompt: 'Ajude a organizar uma avaliação postural para aluno iniciante.' },
  { label: 'Rascunho de avaliação física', prompt: 'Ajude a montar uma avaliação física com foco em força.' },
  { label: 'Perguntas para questionário', prompt: 'Prepare perguntas para uma avaliação personalizada.' },
];

export default function EvaluationHistory({ focus, tools }: { focus?: EvaluationType; tools?: ReactNode }) {
  const { userId: defaultUserId } = useUserScope();
  const params = useSearchParams();
  const pathname = usePathname();
  const { role, user } = useAuth();
  const isStudent = role === 'aluno';
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const canCreate = isPersonal || isAdmin;
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '', true);
  const requestedStudentId = params.get('studentId')?.trim() || '';
  const personalId = isPersonal ? user?.uid || '' : '';
  const [confirmedStudent, setConfirmedStudent] = useState<{ personalId: string; id: string; nome: string } | null>(null);
  const rosterStudent = roster.students.find((student) => student.id === requestedStudentId);
  const selectedStudent = rosterStudent ??
    (confirmedStudent?.personalId === personalId && confirmedStudent.id === requestedStudentId ? confirmedStudent : null);

  useEffect(() => {
    if (!personalId || !requestedStudentId || rosterStudent) return;
    let active = true;
    confirmLinkedStudent(personalId, requestedStudentId).then((student) => {
      if (active && student) setConfirmedStudent({ personalId, ...student });
    }).catch(() => {
      // The roster can still complete the selection or display its retry control.
    });
    return () => { active = false; };
  }, [personalId, requestedStudentId, rosterStudent]);
  const hasAdminScope = isAdmin && params.has('studentId');
  const adminTarget = hasAdminScope ? readAdminStudentId(params.get('studentId')) : '';
  const userId = isPersonal ? selectedStudent?.id || ''
    : hasAdminScope ? adminTarget : defaultUserId;
  const linkScope = canCreate && userId ? `studentId=${encodeURIComponent(userId)}` : '';
  const scopedUrl = (href: string, type?: EvaluationType) => {
    const query = new URLSearchParams(linkScope);
    if (type) query.set('type', type);
    return query.size ? `${href}?${query}` : href;
  };
  const newEvaluationUrl = scopedUrl('/evaluations/create', focus);
  const online = useCollectionData<EvaluationRow>(['users', focus && focus !== 'online' ? '' : userId, 'avaliacaoOnline']);
  const postural = useCollectionData<EvaluationRow>(['users', focus && focus !== 'postural' ? '' : userId, 'avaliacaoPostural']);
  const personalizada = useCollectionData<EvaluationRow>(['users', focus && focus !== 'personalizada' ? '' : userId, 'avaliacaoPersonalizada']);
  const fisica = useCollectionData<EvaluationRow>(['users', focus && focus !== 'fisica' ? '' : userId, 'avaliacoesFisicas']);
  const filterParam = params.get('tipo');
  const selectedFilter = focus ?? (isEvaluationType(filterParam) ? filterParam : 'all');
  const historyQuery = new URLSearchParams();
  if (focus) historyQuery.set('origem', focus);
  else if (selectedFilter !== 'all') historyQuery.set('tipo', selectedFilter);
  const historyContext = historyQuery.size ? `&${historyQuery}` : '';
  const title = focus ? `Avaliação ${getEvaluationTypeLabel(focus).toLowerCase()}` : 'Avaliações';

  const evaluationItems = useMemo(() => {
    const collections: Array<{ type: EvaluationType; rows: EvaluationRow[] }> = [
      { type: 'online', rows: online.data },
      { type: 'postural', rows: postural.data },
      { type: 'personalizada', rows: personalizada.data },
      { type: 'fisica', rows: fisica.data },
    ];

    return collections
      .flatMap((collection) =>
        (collection.rows || []).map((row) => {
          const date = getEvaluationDate(row.date ?? row.data ?? row.dateForAvaliacaoPostural ?? row.createdAt);
          const deadline = getEvaluationDate(row.prazoResposta ?? row.dataLimite);
          const status = resolveEvaluationStatus(collection.type, row);
          const dateLabel = date ? formatDate(date) : 'Data não informada';
          const detail = deadline && status === 'pendente'
            ? `Prazo para responder: ${formatDate(deadline)}` : dateLabel;
          return {
            id: `${collection.type}-${row.id}`,
            type: collection.type,
            typeLabel: getEvaluationTypeLabel(collection.type),
            status,
            statusLabel: getEvaluationStatusLabel(status),
            statusColor: getEvaluationStatusColor(status),
            detail,
            date,
            href: `/evaluations/${encodeURIComponent(row.id)}?type=${collection.type}${linkScope ? `&${linkScope}` : ''}${historyContext}`,
          };
        })
      )
      .sort((a, b) => (b.date?.getTime?.() || 0) - (a.date?.getTime?.() || 0));
  }, [fisica.data, online.data, personalizada.data, postural.data, linkScope, historyContext]);

  const filteredEvaluations = useMemo(() => {
    if (selectedFilter === 'all') return evaluationItems;
    return evaluationItems.filter((item) => item.type === selectedFilter);
  }, [evaluationItems, selectedFilter]);

  const queried = { online, postural, personalizada, fisica };
  const allQueries = Object.values(queried);
  const relevant = selectedFilter === 'all' ? allQueries : [queried[selectedFilter]];
  const connected = online.online;
  const error = connected && relevant.some((query) => query.error);
  const known = Boolean(userId) && relevant.every((query) => query.serverConfirmed);
  const waiting = Boolean(userId) && connected && !error && !known && !filteredEvaluations.length;
  const retryHistory = () => relevant.forEach((query) => query.refresh());
  const allLoaded = Boolean(userId) && allQueries.every((query) => query.serverConfirmed);

  const syncNotice = userId && (!connected || error) && (
    <div className={styles.historySync} role="status">
      <p>{!connected
        ? filteredEvaluations.length ? 'Sem conexão. Exibindo as últimas avaliações consultadas.' : 'Reconecte-se para consultar as avaliações.'
        : 'Não foi possível atualizar todas as avaliações.'}</p>
      {connected && <button type="button" className="button secondary sm" onClick={retryHistory}>Atualizar avaliações</button>}
    </div>
  );

  const setSelectedFilter = (next: FilterId) => {
    const query = new URLSearchParams(params.toString());
    if (next === 'all') query.delete('tipo');
    else query.set('tipo', next);
    const search = query.toString();
    window.history.replaceState(null, '', search ? `${pathname}?${search}` : pathname);
  };

  const selectStudent = (nextId: string) => {
    const query = new URLSearchParams(params.toString());
    if (nextId) query.set('studentId', nextId);
    else query.delete('studentId');
    const search = query.toString();
    window.history.replaceState(null, '', search ? `${pathname}?${search}` : pathname);
  };

  if (isStudent) {
    return (
      <section className="student-evaluations">
        <div className="student-eval-hero">
          <div>
            <h1>{focus ? title : 'Seu histórico de avaliações'}</h1>
            <p className="student-eval-sub">
              Acompanhe sua evolução e os registros enviados pelo personal.
            </p>
          </div>
        </div>

        {focus ? <Link href="/evaluations" className="student-inline-button">Ver todas as avaliações</Link> : (
          <div className="student-eval-filters">
            {filterOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={selectedFilter === option.id}
                className={`student-eval-chip${selectedFilter === option.id ? ' is-active' : ''}`}
                onClick={() => setSelectedFilter(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        <div className="student-eval-list" aria-busy={waiting}>
          {syncNotice}
          {!userId ? (
            <div className="student-empty-state">
              <p>Entre na sua conta para ver as avaliações.</p>
            </div>
          ) : filteredEvaluations.length ? (
            filteredEvaluations.map((item) => (
              <Link key={item.id} href={item.href} className="student-eval-item">
                <div className="student-eval-icon" data-type={item.type}>
                  {item.typeLabel.charAt(0)}
                </div>
                <div className="student-eval-body">
                  <div className="student-eval-title-row">
                    <strong>Avaliação {item.typeLabel.toLowerCase()}</strong>
                    <span
                      className="student-eval-status"
                      style={{ backgroundColor: `${item.statusColor}1F`, color: item.statusColor }}
                    >
                      {item.statusLabel}
                    </span>
                  </div>
                  <div className="student-eval-meta">
                    <span className="student-eval-date">{item.detail}</span>
                  </div>
                </div>
                <span className="student-eval-arrow">›</span>
              </Link>
            ))
          ) : waiting ? (
            <p className="student-empty-state" role="status">Buscando avaliações…</p>
          ) : known ? (
            <div className="student-empty-state">
              <p>Nenhuma avaliação encontrada.</p>
              <Link href="/chat" className="student-inline-button">
                Falar com personal
              </Link>
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <PageShell
      title={title}
      description={focus ? 'Acompanhe os registros do aluno selecionado.' : 'Acompanhe o histórico e os resultados dos alunos.'}
      breadcrumbs={[
        ...(adminTarget ? [adminStudentBreadcrumb(adminTarget)] : []),
        ...(isPersonal && selectedStudent ? [{ label: 'Ficha do aluno', href: `/students/${encodeURIComponent(selectedStudent.id)}` }] : []),
        ...(focus ? [{ label: 'Avaliações', href: scopedUrl('/evaluations') }] : []),
      ]}
    >
      {canCreate && (
        <div className={styles.historyScope}>
          {hasAdminScope
            ? <Link href={focus ? `/evaluations/${focus}` : "/evaluations"} className="button secondary">Trocar aluno</Link>
            : <UserScopePicker />}
          {isPersonal && (
            <div className={`portal-card ${styles.historyRoster}`}>
              <label>
                Aluno
                <select
                  className="workout-input"
                  value={selectedStudent?.id || ''}
                  onChange={(event) => selectStudent(event.target.value)}
                  disabled={!selectedStudent && !roster.students.length}
                >
                  <option value="">Selecione um aluno</option>
                  {selectedStudent && !rosterStudent && <option value={selectedStudent.id}>{selectedStudent.nome}</option>}
                  {roster.students.map((student) => <option value={student.id} key={student.id}>{student.nome}{student.email ? ` · ${student.email}` : ''}</option>)}
                </select>
              </label>
              {roster.loading && !roster.students.length && <p className="subtle" role="status">Buscando alunos…</p>}
              {roster.hasUnconfirmedLinks && <p className="subtle">Cadastros com vínculo antigo precisam confirmar o vínculo para exibir avaliações.</p>}
              {roster.error && <p role="status">{roster.error} <button type="button" className="button secondary sm" onClick={roster.retry}>Atualizar lista</button></p>}
            </div>
          )}
          <div className={styles.historyActions}>
            <Link className="button" href={newEvaluationUrl}>Nova avaliação</Link>
            {userId && <Link className="button secondary" href={scopedUrl('/progress')}>Ver progresso</Link>}
          </div>
        </div>
      )}

      <div className="evaluations-layout">
        <section className={`portal-card evaluations-list-card ${styles.historyList}`} aria-labelledby="evaluation-history-title" aria-busy={waiting}>
          <div className="evaluations-card-header">
            <div>
              <h2 id="evaluation-history-title">{focus === 'personalizada' ? 'Questionários e respostas' : 'Histórico de avaliações'}</h2>
            </div>
            {userId && !focus && <Link href={scopedUrl('/evaluations/ultima')} className="button secondary sm">
              Ver resumo
            </Link>}
          </div>

          {!focus && userId && (
            <div className={styles.historyFilters} role="group" aria-label="Filtrar por tipo de avaliação">
              {filterOptions.map((option) => {
                const query = option.id === 'all' ? null : queried[option.id];
                const count = query
                  ? query.serverConfirmed ? query.data.length : null
                  : allLoaded ? evaluationItems.length : null;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`evaluation-chip${selectedFilter === option.id ? ' is-active' : ''}`}
                    aria-pressed={selectedFilter === option.id}
                    onClick={() => setSelectedFilter(option.id)}
                  >
                    {option.label}
                    {count !== null && <span className={styles.filterCount}>{count}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {syncNotice}
          {!userId ? (
            <div className="portal-empty">
              <strong>Selecione um aluno para ver o histórico.</strong>
            </div>
          ) : filteredEvaluations.length ? (
            <ul className="portal-list evaluations-list">
              {filteredEvaluations.map((item) => (
                <li key={item.id}>
                  <Link href={item.href} className="portal-list-item evaluations-item">
                    <div className="portal-avatar evaluations-icon" data-type={item.type}>
                      {item.typeLabel.charAt(0)}
                    </div>
                    <div className="portal-list-body">
                      <strong>{item.typeLabel}</strong>
                      <span>{item.detail}</span>
                    </div>
                    <span
                      className="portal-status evaluation-status"
                      style={{ backgroundColor: `${item.statusColor}1F`, color: item.statusColor }}
                    >
                      {item.statusLabel}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : waiting ? (
            <p className="subtle" role="status">Buscando avaliações…</p>
          ) : known ? (
            <div className="portal-empty">
              <strong>Nenhuma avaliação encontrada.</strong>
              {canCreate && <Link href={scopedUrl('/evaluations/create', selectedFilter === 'all' ? undefined : selectedFilter)}>Criar avaliação</Link>}
            </div>
          ) : null}
        </section>
        {!focus && canCreate && (
          <div className={styles.historyTools}>
            <details className="portal-card">
              <summary>Páginas por tipo de avaliação</summary>
              <div className={styles.shortcutList}>
                {evaluationAreas.map((area) => (
                  <Link key={area.href} href={scopedUrl(area.href)}>
                    <strong>{area.title}</strong>
                    <span>{area.text}</span>
                  </Link>
                ))}
              </div>
            </details>
            <details className="portal-card">
              <summary>Preparar rascunho com IA</summary>
              <div className={styles.shortcutList}>
                {assistantPrompts.map(({ label, prompt }) => (
                  <Link key={label} href={`/ai/assistant?prompt=${encodeURIComponent(prompt)}`}>{label}</Link>
                ))}
                <Link href="/ai/assistant">Abrir assistente</Link>
              </div>
            </details>
          </div>
        )}
        {canCreate && tools}
      </div>
    </PageShell>
  );
}
