import PageShell from '@/components/PageShell';

export default function ProfileLanguagePage() {
  return (
    <PageShell title="Idioma" breadcrumbs={[{ label: 'Perfil', href: '/profile' }]}>
      <section className="card" aria-label="Idioma do portal">
        <h2>Português (Brasil)</h2>
        <p className="subtle">O portal web está disponível em português do Brasil.</p>
      </section>
    </PageShell>
  );
}
