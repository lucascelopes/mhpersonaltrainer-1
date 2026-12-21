'use client';

import Link from 'next/link';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import { useAdminDashboardData } from '@/lib/hooks/useAdminDashboardData';
import styles from './page.module.css';

export default function AdminDashboardPage() {
  return (
    <PageShell
      title="Painel de cadastros"
      description="Consulte a base de usuários e acompanhe novos cadastros por período."
      breadcrumbs={[{ label: 'Admin', href: '/admin' }]}
    >
      <AdminGate><AccountsDashboard /></AdminGate>
    </PageShell>
  );
}

function AccountsDashboard() {
  const { overview, loading, error, refresh } = useAdminDashboardData();
  const totals = [
    { label: 'Usuários', value: overview?.totalUsers, href: '/admin/users' },
    { label: 'Alunos', value: overview?.totalAlunos, href: '/admin/students' },
    { label: 'Personais', value: overview?.totalPersonals, href: '/admin/users?role=personal' },
    { label: 'Academias', value: overview?.totalAcademies, href: '/admin/academy' },
    { label: 'Administradores', value: overview?.totalAdmins, href: '/admin/users?role=admin' },
  ];

  return (
    <div className={styles.dashboard}>
      {loading && <p className="subtle" role="status">Buscando cadastros…</p>}
      {error && (
        <div className={`card ${styles.notice}`}>
          <p role="alert">Não foi possível atualizar os dados de cadastro.</p>
          <button className="button secondary" type="button" onClick={() => void refresh()}>Tentar novamente</button>
        </div>
      )}
      <section className={`card ${styles.period}`}>
        <h2>Novos cadastros</h2>
        <dl>
          <div><dt>Últimos 7 dias</dt><dd>{overview?.signupCounts?.count7 ?? '—'}</dd></div>
          <div><dt>Últimos 30 dias</dt><dd>{overview?.signupCounts?.count30 ?? '—'}</dd></div>
        </dl>
        {overview && !overview.signupCounts && <p className="subtle" role="status">Contagens por período indisponíveis.</p>}
      </section>
      <section aria-labelledby="account-totals-heading" className={styles.accounts}>
        <h2 id="account-totals-heading">Cadastros na base</h2>
        <ul className={styles.cards}>
          {totals.map(({ label, value, href }) => (
            <li key={label}><Link href={href} className={`card ${styles.account}`}>
              <span>{label}</span>
              <strong>{value ?? '—'}</strong>
            </Link></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
