'use client';

import { useEffect, useState } from 'react';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import DataTable from '@/components/data/DataTable';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { fetchUserWorkouts } from '@/lib/services/workouts';
import { getCachedUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';
import { useAuth } from '@/lib/auth';

export default function ArchivedWorkoutsPage() {
  const { user } = useAuth();
  const { userId } = useUserScope();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const cachedRows = user?.uid && userId ? getCachedUserWorkouts(user.uid, userId, true)?.items : null;

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!userId) {
        setRows([]);
        setLoading(false);
        return;
      }
      const cached = user?.uid ? getCachedUserWorkouts(user.uid, userId, true) : null;
      if (cached) setRows(cached.items);
      setLoading(!cached);
      const result = await fetchUserWorkouts(userId, true);
      if (!active) return;
      setRows(result.data || cached?.items || []);
      setLoading(false);
    };

    const unsubscribe = user?.uid && userId
      ? subscribeUserWorkouts(user.uid, userId, true, (items) => { if (active) setRows(items); })
      : () => {};
    load();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, user?.uid]);

  return (
    <PageShell
      title="Treinos arquivados"
      description="Historico completo de treinos antigos e ciclos."
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      <UserScopePicker />
      <div className="card">
        <h3>Treinos finalizados</h3>
        {loading && !cachedRows ? (
          <p className="subtle" style={{ marginTop: 8 }}>
            Carregando treinos...
          </p>
        ) : (
          <DataTable
            rows={loading && cachedRows ? cachedRows : rows}
            columns={[
              { key: 'nomeDoTreino', label: 'Treino' },
              { key: 'updatedAt', label: 'Atualizado em', render: (row) => formatDate(row.updatedAt) },
            ]}
            emptyMessage="Nenhum treino arquivado."
          />
        )}
      </div>
    </PageShell>
  );
}
