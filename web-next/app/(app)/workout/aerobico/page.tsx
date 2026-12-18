'use client';

import { useEffect, useState } from 'react';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import DataTable from '@/components/data/DataTable';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { fetchAerobicWorkouts } from '@/lib/services/workouts';
import { useAuth } from '@/lib/auth';
import AerobicEditor from '@/components/workout/AerobicEditor';

export default function AerobicoPage() {
  const { userId } = useUserScope();
  const { role } = useAuth();
  const [revision, setRevision] = useState(0);
  const [selectedOwner, setSelectedOwner] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const ownerId = role === 'professor' ? selectedOwner : userId;
      if (!ownerId) {
        setRows([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      const result = await fetchAerobicWorkouts(ownerId);
      if (!active) return;
      setRows(result.data || []);
      setLoading(false);
    };

    load();
    return () => {
      active = false;
    };
  }, [userId, role, selectedOwner, revision]);

  return (
    <PageShell
      title="Treino aerobico"
      description="Planos aerobicos para resistencia e condicionamento."
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      <UserScopePicker />
      {role !== 'aluno' && <AerobicEditor onSaved={owner => { setSelectedOwner(owner); setRevision(value => value + 1); }} />}
      <div className="card">
        <h3>Rotinas aerobicas</h3>
        {loading ? (
          <p className="subtle" style={{ marginTop: 8 }}>
            Carregando treinos...
          </p>
        ) : (
          <DataTable
            rows={rows}
            columns={[
              { key: 'treino', label: 'Treino' },
              { key: 'createdAt', label: 'Criado em', render: (row) => formatDate(row.createdAt) },
              { key: 'updatedAt', label: 'Atualizado', render: (row) => formatDate(row.updatedAt) },
            ]}
            emptyMessage="Nenhum treino aerobico encontrado."
          />
        )}
      </div>
    </PageShell>
  );
}
