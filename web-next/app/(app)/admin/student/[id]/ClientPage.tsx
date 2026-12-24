'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import { useAdminAccountStatus } from '@/components/admin/useAdminAccountStatus';
import { formatDate, STUDENT_PROFILE_SYNC_TIMEOUT_MS, useDocumentData } from '@/lib/firestoreHooks';
import { getAdminDirectoryRole, type DirectoryAccount } from '@/lib/adminDirectoryRole';
import styles from './page.module.css';

type StudentDoc = DirectoryAccount & {
  id: string;
  display_name?: string;
  displayName?: string;
  email?: string;
  phone_number?: string;
  phoneNumber?: string;
  cidade?: string;
  city?: string;
  cidadeAtual?: string;
  estado?: string;
  uf?: string;
  state?: string;
  objetivoNoApp?: string;
  created_time?: unknown;
  createdTime?: unknown;
  alunoDesde?: unknown;
  last_active_time?: unknown;
  lastActiveTime?: unknown;
  acessoSuspenso?: boolean | string | number;
};

const isTrue = (value: boolean | string | number | undefined) =>
  value === true || value === 'true' || value === 1;

export default function AdminStudentDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const studentId = exportedRouteId(pathname, '/admin/student', params.id);

  return (
    <PageShell
      title="Ficha do aluno"
      breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Alunos', href: '/admin/students' }]}
    >
      <AdminGate>
        <StudentDetails key={studentId} studentId={studentId} />
      </AdminGate>
    </PageShell>
  );
}

function StudentDetails({ studentId }: { studentId: string }) {
  const { data, loading, error, online, refresh } = useDocumentData<StudentDoc>(['users', studentId], STUDENT_PROFILE_SYNC_TIMEOUT_MS);
  const { savingId, feedback, canChangeStatus, changeStatus } = useAdminAccountStatus();
  const accessDenied = error && 'code' in error && error.code === 'permission-denied';
  const isStudent = data && getAdminDirectoryRole(data) === 'aluno';
  const name = data?.displayName || data?.display_name || data?.email?.split('@')[0] || 'Aluno sem nome';
  const joinedAt = data?.alunoDesde || data?.created_time || data?.createdTime;
  const location = [data?.cidade || data?.city || data?.cidadeAtual, data?.estado || data?.uf || data?.state]
    .filter(Boolean).join(' · ');
  const studentQuery = `?studentId=${encodeURIComponent(studentId)}`;
  const suspended = isTrue(data?.acessoSuspenso);

  return (
    <>
        {loading ? (
          <div className={styles.state} role="status">Carregando ficha do aluno...</div>
        ) : (error || !online) && !data ? (
          <div className={styles.state} role="alert">
            <p>{!online
              ? 'A ficha será consultada quando a conexão voltar.'
              : accessDenied ? 'Sua conta não tem acesso a esta ficha.' : 'Não foi possível abrir a ficha.'}</p>
            {online && !accessDenied && <button className="button secondary" type="button" onClick={refresh}>Tentar novamente</button>}
            <Link href="/admin/students" className={styles.stateLink}>Ver alunos</Link>
          </div>
        ) : !data ? (
          <div className={styles.state} role="status">
            <h2>Aluno não encontrado</h2>
            <p>Confira a lista de alunos cadastrados.</p>
            <Link href="/admin/students" className={styles.stateLink}>Ver alunos</Link>
          </div>
        ) : !isStudent ? (
          <div className={styles.state} role="status">
            <h2>Este perfil não é de aluno</h2>
            <p>Consulte o diretório de usuários para ver outros tipos de conta.</p>
            <Link href="/admin/users" className={styles.stateLink}>Ver usuários</Link>
          </div>
        ) : (
          <div className={styles.content}>
            {!online && <p className="subtle" role="status">Exibindo a última versão disponível da ficha.</p>}
            {online && error && (
              <div className={styles.state} role="status">
                <p>Não foi possível atualizar a ficha. Os dados exibidos são da última consulta.</p>
                <button className="button secondary" type="button" onClick={refresh}>Tentar novamente</button>
              </div>
            )}
            <section className={styles.hero} aria-labelledby="student-name">
              <div className={styles.avatar} aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</div>
              <div className={styles.heroText}>
                <h2 id="student-name">{name}</h2>
                <p>{data.email || 'E-mail não informado'}</p>
              </div>
              <div className={styles.access}>
                <span className={`${styles.status} ${suspended ? styles.suspended : styles.active}`}>
                  {suspended ? 'Acesso suspenso' : 'Acesso ativo'}
                </span>
                {canChangeStatus(studentId) && (
                  <button
                    type="button"
                    className={`button ${suspended ? 'primary' : 'secondary'}`}
                    disabled={!online || Boolean(error) || Boolean(savingId)}
                    onClick={() => void changeStatus({ id: studentId, name, suspended })}
                  >
                    {savingId ? 'Salvando…' : suspended ? 'Reativar aluno' : 'Suspender acesso'}
                  </button>
                )}
              </div>
            </section>
            {feedback?.id === studentId && (
              <div className={styles.state} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</div>
            )}

            <nav className={styles.shortcuts} aria-label="Acompanhamento do aluno">
              <Link className="button secondary" href={'/workouts' + studentQuery}>Treinos</Link>
              <Link className="button secondary" href={'/evaluations' + studentQuery}>Avaliações</Link>
              <Link className="button secondary" href={'/documents' + studentQuery}>Documentos</Link>
              <Link className="button secondary" href={'/progress' + studentQuery}>Progresso</Link>
              <Link className="button secondary" href={'/schedule/create' + studentQuery}>Agendar horário</Link>
            </nav>

            <section className={styles.card} aria-labelledby="registration-title">
              <h3 id="registration-title">Dados de cadastro</h3>
              <dl className={styles.fields}>
                <div><dt>Telefone</dt><dd>{data.phone_number || data.phoneNumber || 'Não informado'}</dd></div>
                <div><dt>Localidade</dt><dd>{location || 'Não informada'}</dd></div>
                <div><dt>Objetivo</dt><dd>{data.objetivoNoApp || 'Não informado'}</dd></div>
                <div><dt>Cadastro</dt><dd>{formatDate(joinedAt)}</dd></div>
                <div><dt>Última atividade</dt><dd>{formatDate(data.last_active_time || data.lastActiveTime)}</dd></div>
              </dl>
            </section>
          </div>
        )}
    </>
  );
}
