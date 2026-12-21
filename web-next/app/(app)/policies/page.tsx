import Link from 'next/link';
import PageShell from '@/components/PageShell';

export default function PoliciesPage() {
  return (
    <PageShell
      title="Termos e privacidade"
      breadcrumbs={[{ label: 'Configurações', href: '/settings' }]}
    >
      <div className="grid two">
        <Link href="/terms" className="card">
          <h2>Termos de uso</h2>
          <p className="subtle">Condições de uso da plataforma, da conta e da assinatura.</p>
        </Link>
        <Link href="/privacy" className="card">
          <h2>Política de privacidade</h2>
          <p className="subtle">Informações sobre a coleta e o uso de dados pessoais.</p>
        </Link>
      </div>
    </PageShell>
  );
}
