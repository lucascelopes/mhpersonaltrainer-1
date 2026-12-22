'use client';

import Link from 'next/link';
import PageShell from '@/components/PageShell';
import ProfileInfoEditor from '@/components/profile/ProfileInfoEditor';
import { useAuth } from '@/lib/auth';
import styles from './page.module.css';

export default function ProfileEditAdvancedPage() {
  const { role } = useAuth();
  return (
    <PageShell title="Informações adicionais" breadcrumbs={[{ label: 'Perfil', href: '/profile' }]}>
      <div className={styles.layout}>
        <ProfileInfoEditor additionalFields />
        <section className={`card ${styles.card}`}>
          <h2>Preferências</h2>
          <nav className={styles.preferenceLinks} aria-label="Configurações de preferência">
            <Link className="button secondary" href="/profile/language">Idioma</Link>
            <Link className="button secondary" href="/profile/notifications">Notificações</Link>
            {role === 'aluno' && <Link className="button secondary" href="/personal/change-code">Vínculo com personal</Link>}
          </nav>
        </section>
      </div>
    </PageShell>
  );
}
