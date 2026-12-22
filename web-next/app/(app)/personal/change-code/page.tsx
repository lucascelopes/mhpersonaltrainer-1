'use client';

import Link from 'next/link';
import PageShell from '@/components/PageShell';
import PersonalInviteCodeForm from '@/components/PersonalInviteCodeForm';
import { useAuth } from '@/lib/auth';

export default function PersonalChangeCodePage() {
  const { role, user } = useAuth();
  const isPersonal = role === 'personal' || role === 'professor';

  return (
    <PageShell title={isPersonal ? 'Código de convite' : 'Vínculo com personal'}
      breadcrumbs={[{ label: 'Painel', href: '/app' }]}
    >
      <div className="card">
        {isPersonal ? (
          <>
            {user?.codigoPersonal && <p>Seu código de convite é <strong>{user.codigoPersonal}</strong>.</p>}
            <Link className="button" href="/students#convite">Abrir convites em Alunos</Link>
          </>
        ) : role === 'aluno' ? (
          <>
            {user?.codigoPersonal && <p className="subtle">Código no seu cadastro: {user.codigoPersonal}.</p>}
            <p>Consulte o convite para conferir o nome do personal antes de confirmar o vínculo.</p>
            <PersonalInviteCodeForm buttonClassName="button" />
          </>
        ) : <p>O vínculo por convite está disponível para contas de aluno.</p>}
      </div>
    </PageShell>
  );
}
