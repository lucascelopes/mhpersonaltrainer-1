'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import DataTable from '@/components/data/DataTable';
import AdminUserSheet, { type AdminUserSheetSeed } from '@/components/admin/AdminUserSheet';
import DirectoryResults from '@/components/admin/DirectoryResults';
import { formatDate, useCollectionData } from '@/lib/firestoreHooks';
import { useAdminAccountStatus } from '@/components/admin/useAdminAccountStatus';
import { getAdminDirectoryRole, normalizeDirectorySearch, type AdminDirectoryRole, type DirectoryAccount } from '@/lib/adminDirectoryRole';
import styles from './page.module.css';

interface RawUserRow extends DirectoryAccount {
  id: string;
  display_name?: string;
  displayName?: string;
  email?: string;
  created_time?: any;
  createdTime?: any;
  last_active_time?: any;
  lastActiveTime?: any;
  acessoSuspenso?: boolean | string | number;
}

interface UserRow {
  id: string;
  displayName: string;
  email: string;
  role: AdminDirectoryRole;
  status: 'ativo' | 'suspenso';
  createdTime?: any;
  lastActiveTime?: any;
}

const toBool = (value: any) => value === true || value === 'true' || value === 1;
const roleLabel = (role: UserRow['role']) => {
  if (role === 'admin') return 'Admin';
  if (role === 'academy') return 'Academia';
  if (role === 'personal') return 'Personal';
  return 'Aluno';
};

export default function AdminUsersPage() {
  return (
    <AdminGate>
      <Suspense fallback={<p className="card" role="status">Buscando usuários…</p>}>
        <AdminUsersContent />
      </Suspense>
    </AdminGate>
  );
}

function AdminUsersContent() {
  const { data, loading, error, hasSnapshot, online, refresh } = useCollectionData<RawUserRow>(['users']);
  const searchParams = useSearchParams();
  const requestedSearch = searchParams.get('search') || '';
  const [search, setSearch] = useState(requestedSearch);
  const requestedRole = searchParams.get('role');
  const initialRole = requestedRole === 'personal' || requestedRole === 'admin' ||
    requestedRole === 'academy' || requestedRole === 'aluno' ? requestedRole : 'all';
  const [roleFilter, setRoleFilter] = useState<'all' | UserRow['role']>(initialRole);
  useEffect(() => { setSearch(requestedSearch); }, [requestedSearch]);
  useEffect(() => { setRoleFilter(initialRole); }, [initialRole]);
  const [accessFilter, setAccessFilter] = useState<'all' | UserRow['status']>('all');
  const { savingId, feedback, canChangeStatus, changeStatus } = useAdminAccountStatus();
  const [sheetUser, setSheetUser] = useState<AdminUserSheetSeed | null>(null);

  const rows = useMemo<UserRow[]>(() => {
    return data.map((item) => {
      const email = item.email || '';
      const displayName =
        item.displayName || item.display_name || (email ? email.split('@')[0] : 'Usuário');
      const role = getAdminDirectoryRole(item);
      const status = toBool(item.acessoSuspenso) ? 'suspenso' : 'ativo';
      return {
        id: item.id,
        displayName,
        email,
        role,
        status,
        createdTime: item.created_time || item.createdTime,
        lastActiveTime: item.last_active_time || item.lastActiveTime,
      };
    });
  }, [data]);

  const filteredRows = useMemo(() => {
    const term = normalizeDirectorySearch(search);
    return rows.filter((row) => {
      if (roleFilter !== 'all' && row.role !== roleFilter) return false;
      if (accessFilter !== 'all' && row.status !== accessFilter) return false;
      if (!term) return true;
      return (
        normalizeDirectorySearch(row.displayName).includes(term) ||
        normalizeDirectorySearch(row.email).includes(term) ||
        normalizeDirectorySearch(row.id).includes(term)
      );
    });
  }, [rows, search, roleFilter, accessFilter]);

  const counts = useMemo(() => {
    const base = { total: rows.length, admins: 0, academias: 0, personals: 0, alunos: 0, suspensos: 0 };
    rows.forEach((row) => {
      if (row.role === 'admin') base.admins += 1;
      if (row.role === 'academy') base.academias += 1;
      if (row.role === 'personal') base.personals += 1;
      if (row.role === 'aluno') base.alunos += 1;
      if (row.status === 'suspenso') base.suspensos += 1;
    });
    return base;
  }, [rows]);

  const handleToggleStatus = (row: UserRow) =>
    changeStatus({ id: row.id, name: row.displayName, suspended: row.status === 'suspenso' });

  const openUserSheet = (row: UserRow) => {
    setSheetUser({
      id: row.id,
      name: row.displayName,
      email: row.email,
      role: row.role,
      status: row.status,
    });
  };

  return (
    <PageShell
      title="Usuários"
      description="Visão completa de cadastros, perfis e status."
      breadcrumbs={[{ label: 'Admin', href: '/admin' }]}
      actions={[{ label: 'Gerenciar alunos', href: '/admin/manage-students' }]}
    >
      {!online || error ? (
        <div className="card">
          {online ? (
            <>
              <p role="alert">{hasSnapshot
                ? 'Não foi possível atualizar os usuários. Consulte a última lista salva.'
                : 'Não foi possível carregar os usuários.'}</p>
              <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
            </>
          ) : (
            <p role="status">{hasSnapshot
              ? 'Sem conexão. Você está vendo a última lista de usuários salva.'
              : 'Sem conexão. Reconecte-se para carregar os usuários.'}</p>
          )}
        </div>
      ) : null}
      {loading ? (
        <p className="card" role="status">Buscando usuários…</p>
      ) : hasSnapshot && (
      <>
        <div className={`grid admin-users-summary ${styles.summary}`}>
          <div className="card">
            <h3>Total</h3>
            <p className="subtle" style={{ marginTop: 8 }}>{counts.total}</p>
          </div>
          <div className="card">
            <h3>Admins</h3>
            <p className="subtle" style={{ marginTop: 8 }}>{counts.admins}</p>
          </div>
          <div className="card">
            <h3>Academias</h3>
            <p className="subtle" style={{ marginTop: 8 }}>{counts.academias}</p>
          </div>
          <div className="card">
            <h3>Personals</h3>
            <p className="subtle" style={{ marginTop: 8 }}>{counts.personals}</p>
          </div>
          <div className="card">
            <h3>Alunos</h3>
            <p className="subtle" style={{ marginTop: 8 }}>{counts.alunos}</p>
          </div>
          <div className="card">
            <h3>Suspensos</h3>
            <p className="subtle" style={{ marginTop: 8 }}>{counts.suspensos}</p>
          </div>
        </div>

        <div className="card" style={{ marginTop: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <h3>Usuários cadastrados</h3>
              <p className="subtle" style={{ marginTop: 6 }}>
                Pesquise por nome, e-mail ou UID.
              </p>
            </div>
            <div className={styles.filters}>
              <input
                className={styles.searchInput}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Buscar usuário por nome, e-mail ou UID"
                placeholder="Buscar usuário"
              />
              <select
                className={styles.roleSelect}
                aria-label="Filtrar por perfil"
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value as typeof roleFilter)}
              >
                <option value="all">Todos os perfis</option>
                <option value="admin">Admin</option>
                <option value="academy">Academia</option>
                <option value="personal">Personal</option>
                <option value="aluno">Aluno</option>
              </select>
              <select
                className={styles.roleSelect}
                aria-label="Filtrar por acesso"
                value={accessFilter}
                onChange={(event) => setAccessFilter(event.target.value as typeof accessFilter)}
              >
                <option value="all">Todos os acessos</option>
                <option value="ativo">Ativos</option>
                <option value="suspenso">Suspensos</option>
              </select>
            </div>
          </div>
          <p className="subtle" style={{ marginTop: 12 }}>
            {filteredRows.length} de {rows.length} {rows.length === 1 ? 'usuário' : 'usuários'}.
          </p>
          {feedback && (
            <p className="subtle" role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>
          )}
          <DirectoryResults rows={filteredRows} key={JSON.stringify([normalizeDirectorySearch(search), roleFilter, accessFilter])}>
          {(visibleRows) => (<>
          <div className={`admin-users-desktop ${styles.desktop}`}>
            <DataTable
              rows={visibleRows}
              columns={[
                {
                  key: 'displayName',
                  label: 'Usuário',
                  render: (row) => (
                    <div>
                      <strong>{row.displayName}</strong>
                      <p className="subtle" style={{ marginTop: 4 }}>{row.email || row.id}</p>
                    </div>
                  ),
                },
                { key: 'role', label: 'Perfil', render: (row) => roleLabel(row.role) },
                { key: 'status', label: 'Acesso', render: (row) => row.status === 'suspenso' ? 'Suspenso' : 'Ativo' },
                { key: 'createdTime', label: 'Criado em', render: (row) => formatDate(row.createdTime) },
                { key: 'lastActiveTime', label: 'Último acesso', render: (row) => formatDate(row.lastActiveTime) },
                {
                  key: 'actions',
                  label: 'Ações',
                  render: (row) => (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="button secondary sm" onClick={(event) => {
                        event.stopPropagation();
                        openUserSheet(row);
                      }}>
                        Ver perfil
                      </button>
                      <Link
                        href={`/notifications/admin?userId=${row.id}`}
                        className="button secondary sm"
                        onClick={(event) => event.stopPropagation()}
                      >
                        Mensagem
                      </Link>
                      {canChangeStatus(row.id) && <button
                        type="button"
                        className={`button ${row.status === 'suspenso' ? 'secondary' : 'danger'} sm`}
                        onClick={(event) => {
                          event.stopPropagation();
                          handleToggleStatus(row);
                        }}
                        disabled={Boolean(savingId)}
                      >
                        {savingId === row.id ? 'Salvando…' : row.status === 'suspenso' ? 'Reativar' : 'Suspender'}
                      </button>}
                    </div>
                  ),
                },
              ]}
              emptyMessage="Nenhum usuário encontrado."
              onRowClick={openUserSheet}
            />
          </div>
          {visibleRows.length ? (
            <ul className={`admin-users-mobile-list ${styles.mobileList}`} aria-label="Usuários cadastrados">
              {visibleRows.map((row) => (
                <li key={row.id}>
                  <article className="admin-users-mobile-card">
                    <header className="admin-users-mobile-header">
                      <div className="admin-users-mobile-identity">
                        <h4>{row.displayName}</h4>
                        <p>{row.email || row.id}</p>
                      </div>
                      <span className={`admin-users-mobile-status${row.status === 'suspenso' ? ' is-suspended' : ''}`}>
                        {row.status === 'suspenso' ? 'Suspenso' : 'Ativo'}
                      </span>
                    </header>
                    <dl className="admin-users-mobile-fields">
                      <div>
                        <dt>Perfil</dt>
                        <dd>{roleLabel(row.role)}</dd>
                      </div>
                      <div>
                        <dt>Criado em</dt>
                        <dd>{formatDate(row.createdTime)}</dd>
                      </div>
                      <div className="is-wide">
                        <dt>Último acesso</dt>
                        <dd>{formatDate(row.lastActiveTime)}</dd>
                      </div>
                    </dl>
                    <div className="admin-users-mobile-actions">
                      <button type="button" className="button secondary sm" onClick={() => openUserSheet(row)}>
                        Ver perfil
                      </button>
                      <Link href={`/notifications/admin?userId=${row.id}`} className="button secondary sm">
                        Mensagem
                      </Link>
                      {canChangeStatus(row.id) && <button
                        type="button"
                        className={`button ${row.status === 'suspenso' ? 'secondary' : 'danger'} sm`}
                        onClick={() => handleToggleStatus(row)}
                        disabled={Boolean(savingId)}
                      >
                        {savingId === row.id ? 'Salvando…' : row.status === 'suspenso' ? 'Reativar' : 'Suspender'}
                      </button>}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`subtle admin-users-mobile-empty ${styles.mobileEmpty}`}>Nenhum usuário encontrado.</p>
          )}
          </>)}
          </DirectoryResults>
        </div>
        <AdminUserSheet
          open={Boolean(sheetUser?.id)}
          userId={sheetUser?.id || null}
          seed={sheetUser}
          onClose={() => setSheetUser(null)}
          onSelectUser={(userId) => setSheetUser({ id: userId })}
        />
      </>
      )}
    </PageShell>
  );
}
