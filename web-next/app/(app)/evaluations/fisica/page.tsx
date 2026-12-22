'use client';

import { useState } from 'react';
import PageShell from '@/components/PageShell';
import PhysicalEvaluationEditor from '@/components/PhysicalEvaluationEditor';
import DataTable from '@/components/data/DataTable';
import { useAuth } from '@/lib/auth';
import { formatDate, useCollectionData, useUserScope } from '@/lib/firestoreHooks';

export default function PhysicalEvaluationPage() {
  const { role } = useAuth();
  const { userId } = useUserScope();
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState('');
  const { data } = useCollectionData<{ id: string; createdAt?: unknown; status?: string; porcentualDeGordura?: number; [key: string]: unknown }>(['users', role === 'professor' ? target : userId, 'avaliacoesFisicas']);
  return <PageShell title="Avaliação física" description="Calcule e acompanhe a composição corporal." breadcrumbs={[{ label: 'Avaliações', href: '/evaluations' }]}>
    {role === 'aluno' ? <p>As avaliações compartilhadas pelo personal aparecem abaixo.</p> : <PhysicalEvaluationEditor onTarget={setTarget} onSaved={() => setRevision(v => v + 1)} />}
    <section className="card" data-revision={revision}><h3>Histórico</h3><DataTable rows={data} columns={[
      { key: 'createdAt', label: 'Data', render: row => formatDate(row.createdAt) },
      { key: 'porcentualDeGordura', label: 'Gordura (%)' },
      { key: 'status', label: 'Status' },
    ]} emptyMessage="Nenhuma avaliação física encontrada." />
    {data.map(row => <details key={row.id}><summary>Dados da avaliação {row.id}</summary><dl>{Object.entries(row).filter(([key, value]) => key !== 'id' && value != null).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl></details>)}
    </section>
  </PageShell>;
}
