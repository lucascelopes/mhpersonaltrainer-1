'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CaretRight, FileText } from '@phosphor-icons/react';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { getEvaluationDate } from '@/lib/evaluationStatus';
import { getDocumentTitle, useDocumentScope, type DocumentRow } from './useDocumentScope';
import styles from './documentsWorkspace.module.css';

export default function DocumentsPage() {
  const router = useRouter();
  const { userId, isStudent, isPersonal, isAdmin, roster, linkedStudent, scopeQuery, adminTarget, setAdminScope } = useDocumentScope();
  const { data, loading, error, refresh } = useCollectionData<DocumentRow>(userId ? ['users', userId, 'arquivos'] : []);
  const documents = [...data].sort((left, right) =>
    (getEvaluationDate(right.createdAt ?? right.data)?.getTime() ?? 0) -
    (getEvaluationDate(left.createdAt ?? left.data)?.getTime() ?? 0)
  );
  const uploadHref = '/documents/upload' + scopeQuery;

  return (
    <PageShell
      title={isStudent ? 'Meus arquivos' : 'Documentos'}
      description={isStudent ? 'Consulte os arquivos compartilhados com você e os que adicionou.' : 'Consulte e envie arquivos para o aluno selecionado.'}
    >
      <div className={styles.workspace}>
        {isAdmin && (adminTarget ? <Link href="/documents" className="button secondary" onClick={() => setAdminScope('')}>Trocar aluno</Link> : <UserScopePicker />)}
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
          {error && (
            <div>
              <p role="status">Não foi possível atualizar os documentos.</p>
              <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
            </div>
          )}
          {!userId ? (
            (!(isPersonal && roster.loading) && <p className="subtle">Escolha um aluno para consultar os arquivos.</p>)
          ) : documents.length > 0 ? (
            <ul className={styles.list} aria-label="Documentos">
              {documents.map((row) => (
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
          ) : loading ? <p role="status">Buscando documentos…</p>
            : !error && <p role="status">{isStudent ? 'Você ainda não tem arquivos disponíveis.' : 'Nenhum documento cadastrado para este aluno.'}</p>}
        </section>
      </div>
    </PageShell>
  );
}
