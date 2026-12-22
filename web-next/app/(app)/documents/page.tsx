'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CaretRight, FileText } from '@phosphor-icons/react';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { normalizeDirectorySearch } from '@/lib/adminDirectoryRole';
import { getDocumentLibraryFilter, rememberDocumentLibraryFilter } from '@/lib/firestoreSnapshotCache';
import { getEvaluationDate } from '@/lib/evaluationStatus';
import { adminStudentBreadcrumb } from '@/lib/adminStudentScope';
import { getDocumentTitle, useDocumentScope, type DocumentRow } from './useDocumentScope';
import styles from './documentsWorkspace.module.css';

export default function DocumentsPage() {
  const router = useRouter();
  const { user, userId, isStudent, isPersonal, isAdmin, roster, linkedStudent, scopeQuery, adminTarget, hasAdminScope, setAdminScope } = useDocumentScope();
  const { data, loading, error, online, hasSnapshot, refresh } = useCollectionData<DocumentRow>(userId ? ['users', userId, 'arquivos'] : []);
  const searchId = useId();
  const ownerUid = user?.uid || '';
  const scope = JSON.stringify([ownerUid, userId]);
  const [filter, setFilter] = useState<{ scope: string; value: string } | null>(null);
  const value = filter?.scope === scope ? filter.value : getDocumentLibraryFilter(ownerUid, userId);
  const term = normalizeDirectorySearch(value);
  const documents = useMemo(() => [...data].sort((left, right) =>
    (getEvaluationDate(right.createdAt ?? right.data)?.getTime() ?? 0) -
    (getEvaluationDate(left.createdAt ?? left.data)?.getTime() ?? 0)
  ), [data]);
  const visibleDocuments = term ? documents.filter((row) => normalizeDirectorySearch(getDocumentTitle(row)).includes(term)) : documents;
  const denied = Boolean(error && 'code' in error && ['permission-denied', 'unauthenticated'].includes(String(error.code)));
  const changeFilter = (next: string) => {
    setFilter({ scope, value: next });
    rememberDocumentLibraryFilter(ownerUid, userId, next);
  };

  useEffect(() => {
    if (!error || denied) return;
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [error, denied, refresh]);

  const uploadHref = '/documents/upload' + scopeQuery;

  return (
    <PageShell
      title={isStudent ? 'Meus arquivos' : 'Documentos'}
      description={isStudent ? 'Consulte os arquivos compartilhados com você e os que adicionou.' : 'Consulte e envie arquivos para o aluno selecionado.'}
      breadcrumbs={adminTarget ? [adminStudentBreadcrumb(adminTarget)]
        : isPersonal && userId ? [{ label: 'Ficha do aluno', href: `/students/${encodeURIComponent(userId)}` }] : undefined}
    >
      <div className={styles.workspace}>
        {isAdmin && (hasAdminScope ? <Link href="/documents" className="button secondary" onClick={() => setAdminScope('')}>Trocar aluno</Link> : <UserScopePicker />)}
        <section className="card">
          <div className={`${styles.toolbar}${isStudent ? ' ' + styles.studentToolbar : ''}`}>
            {isPersonal ? (
              <label>
                Aluno
                <select
                  value={userId}
                  disabled={!roster.students.length}
                  onChange={(event) => router.replace(event.target.value ? '/documents?studentId=' + encodeURIComponent(event.target.value) : '/documents')}
                >
                  <option value="">Selecione um aluno</option>
                  {roster.students.map((student) => (
                    <option key={student.id} value={student.uid || student.id}>
                      {student.nome}{student.email ? ' · ' + student.email : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : isAdmin ? <h2>Biblioteca de documentos</h2> : null}
            {userId && <Link href={uploadHref} className="button">{isStudent ? 'Adicionar arquivo' : 'Enviar documento'}</Link>}
          </div>
          {isPersonal && roster.loading && !roster.students.length && <p className="subtle" role="status">Buscando alunos…</p>}
          {isPersonal && roster.error && (
            <p className="subtle" role="status">{roster.error} <button className="button secondary sm" type="button" onClick={roster.retry}>Atualizar lista</button></p>
          )}
          {isPersonal && roster.hasUnconfirmedLinks && <p className="subtle">Cadastros com vínculo antigo precisam confirmar o vínculo para compartilhar documentos.</p>}
          {linkedStudent && <h2>Arquivos de {linkedStudent.nome}</h2>}
          {userId && !online && (
            <p className={styles.syncNotice} role="status">
              {documents.length ? 'Sem conexão. Exibindo os últimos documentos consultados.' : 'Reconecte-se para consultar os documentos.'}
            </p>
          )}
          {userId && online && error && (
            <div className={styles.syncNotice} role="status">
              <p>{denied ? 'Sua conta não tem acesso a esta biblioteca.' : 'Não foi possível atualizar os documentos.'}</p>
              {!denied && <button type="button" className="button secondary sm" onClick={refresh}>Atualizar documentos</button>}
            </div>
          )}
          {userId && (documents.length > 1 || value) && !denied && (
            <div className={styles.search}>
              <label htmlFor={searchId}>Buscar documentos pelo nome</label>
              <div>
                <input id={searchId} type="search" maxLength={120} value={value} onChange={(event) => changeFilter(event.target.value)} />
                {value && <button type="button" className="button secondary sm" onClick={() => changeFilter('')}>Limpar busca</button>}
              </div>
            </div>
          )}
          {!userId ? (
            (!(isPersonal && roster.loading) && <p className="subtle">Escolha um aluno para consultar os arquivos.</p>)
          ) : visibleDocuments.length > 0 ? (
            <ul className={styles.list} aria-label="Documentos">
              {visibleDocuments.map((row) => (
                <li key={row.id}>
                  <Link
                    className={styles.row}
                    href={'/documents/view/' + encodeURIComponent(row.id) + scopeQuery}
                    aria-label={'Abrir ' + getDocumentTitle(row)}
                  >
                    <span className={styles.fileIcon}><FileText size={20} aria-hidden="true" /></span>
                    <div>
                      <strong>{getDocumentTitle(row)}</strong>
                      <p className="subtle">{formatDate(row.createdAt ?? row.data)}</p>
                    </div>
                    <CaretRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : loading ? <p role="status">Consultando documentos…</p>
            : documents.length > 0 && term ? <p role="status">Nenhum documento corresponde à busca.</p>
            : online && !error && hasSnapshot && <p role="status">{isStudent ? 'Você ainda não tem arquivos disponíveis.' : 'Nenhum documento cadastrado para este aluno.'}</p>}
        </section>
      </div>
    </PageShell>
  );
}
