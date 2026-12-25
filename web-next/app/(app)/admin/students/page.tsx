'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import DirectoryResults from '@/components/admin/DirectoryResults';
import DataTable from '@/components/data/DataTable';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { getAdminDirectoryRole, normalizeDirectorySearch, type DirectoryAccount } from '@/lib/adminDirectoryRole';
import styles from './page.module.css';

interface UserRow extends DirectoryAccount {
  id: string;
  display_name?: string;
  displayName?: string;
  email?: string;
  acessoSuspenso?: boolean | string | number;
  created_time?: any;
  createdTime?: any;
}

const toBool = (value: any) => value === true || value === 'true' || value === 1;

export default function AdminStudentsPage() {
  return (
    <AdminGate>
      <AdminStudents />
    </AdminGate>
  );
}

function AdminStudents() {
  const { data, loading, error, hasSnapshot, online, refresh } = useCollectionData<UserRow>(['users']);
  const [search, setSearch] = useState('');
  const students = useMemo(() => data.flatMap((user) => {
    if (getAdminDirectoryRole(user) !== 'aluno') return [];

    return [{
      ...user,
      displayName: user.displayName || user.display_name || user.email?.split('@')[0] || 'Aluno sem nome',
      accessLabel: toBool(user.acessoSuspenso) ? 'Suspenso' : 'Ativo',
      createdTime: user.created_time || user.createdTime,
    }];
  }), [data]);
  const filteredStudents = useMemo(() => {
    const term = normalizeDirectorySearch(search);
    if (!term) return students;
    return students.filter((student) => normalizeDirectorySearch(`${student.displayName} ${student.email || ''}`).includes(term));
  }, [search, students]);

  return (
    <PageShell
      title="Gerenciamento de alunos"
      description="Consulte nome, e-mail, acesso e data de cadastro dos alunos."
      breadcrumbs={[{ label: 'Admin', href: '/admin' }]}
    >
        <div className={`card ${styles.card}`}>
          {loading ? <p role="status">Carregando alunos...</p> : null}
          {!online || error ? (
            <div className={styles.notice}>
              {online ? (
                <>
                  <p role="alert">{hasSnapshot
                    ? 'Não foi possível atualizar os alunos. Consulte a última lista salva.'
                    : 'Não foi possível carregar os alunos.'}</p>
                  <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
                </>
              ) : (
                <p role="status">{hasSnapshot
                  ? 'Sem conexão. Você está vendo a última lista de alunos salva.'
                  : 'Sem conexão. Reconecte-se para carregar os alunos.'}</p>
              )}
            </div>
          ) : null}
          {hasSnapshot ? (
            <>
              <div className={styles.toolbar}>
                <p className={styles.count}>{filteredStudents.length} de {students.length} alunos</p>
                <label className={styles.searchLabel}>
                  Buscar aluno
                  <input
                    className={styles.searchInput}
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Nome ou e-mail"
                  />
                </label>
              </div>
              {filteredStudents.length ? (
                <DirectoryResults rows={filteredStudents} key={normalizeDirectorySearch(search)}>
                {(visibleStudents) => (
                <>
                  <div className={styles.desktop}>
                    <DataTable
                      rows={visibleStudents}
                      columns={[
                        { key: 'displayName', label: 'Aluno', render: (row) => (
                          <Link className={styles.rowLink} href={`/admin/student/${encodeURIComponent(row.id)}`}>
                            {row.displayName}
                          </Link>
                        ) },
                        { key: 'email', label: 'Email' },
                        { key: 'accessLabel', label: 'Acesso' },
                        { key: 'createdTime', label: 'Criado em', render: (row) => formatDate(row.createdTime) },
                      ]}
                    />
                  </div>
                  <ul className={styles.mobileList} aria-label="Alunos cadastrados">
                    {visibleStudents.map((student) => (
                      <li key={student.id}>
                        <article className={styles.mobileCard}>
                          <h3>{student.displayName}</h3>
                          <dl className={styles.fields}>
                            <div className={`${styles.field} ${styles.wide}`}>
                              <dt>Email</dt>
                              <dd>{student.email || 'Não informado'}</dd>
                            </div>
                            <div className={styles.field}>
                              <dt>Acesso</dt>
                              <dd>{student.accessLabel}</dd>
                            </div>
                            <div className={styles.field}>
                              <dt>Criado em</dt>
                              <dd>{formatDate(student.createdTime)}</dd>
                            </div>
                          </dl>
                          <Link
                            className={styles.cardLink}
                            href={`/admin/student/${encodeURIComponent(student.id)}`}
                            aria-label={`Ver ficha de ${student.displayName}`}
                          >
                            Ver ficha do aluno
                          </Link>
                        </article>
                      </li>
                    ))}
                  </ul>
                </>
                )}
                </DirectoryResults>
              ) : (
                <p className={styles.empty} role="status">
                  {students.length ? 'Nenhum aluno corresponde à busca.' : 'Nenhum aluno cadastrado.'}
                </p>
              )}
            </>
          ) : null}
        </div>
    </PageShell>
  );
}
