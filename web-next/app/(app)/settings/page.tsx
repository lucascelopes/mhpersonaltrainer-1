import PageShell from '@/components/PageShell';
import Link from 'next/link';

export default function SettingsPage() {
  return (
    <PageShell
      title="Configurações"
      description="Dados do perfil, notificações e informações de privacidade."
    >
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
        <Link href="/profile/edit" className="card">
          <h3>Editar perfil</h3>
          <p className="subtle" style={{ marginTop: 8 }}>Altere nome, telefone, cidade e bio.</p>
        </Link>
        <Link href="/settings/notifications" className="card">
          <h3>Notificações</h3>
          <p className="subtle" style={{ marginTop: 8 }}>Personalize alertas e lembretes.</p>
        </Link>
        <Link href="/policies" className="card">
          <h3>Termos e privacidade</h3>
          <p className="subtle" style={{ marginTop: 8 }}>Consulte os termos de uso e a política de privacidade.</p>
        </Link>
      </div>
    </PageShell>
  );
}
