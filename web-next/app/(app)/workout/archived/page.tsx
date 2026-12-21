'use client';

import { useEffect, useState } from 'react';
import PageShell from '@/components/PageShell';
import UserScopePicker from '@/components/data/UserScopePicker';
import DataTable from '@/components/data/DataTable';
import { useUserScope, formatDate } from '@/lib/firestoreHooks';
import { refreshUserWorkoutsNow } from '@/lib/services/workouts';
import { getCachedUserWorkouts, subscribeUserWorkouts } from '@/lib/userWorkoutsCache';
import { useAuth } from '@/lib/auth';
import type { UserWorkout } from '@/lib/types/workout';

type ArchiveState = {
  scope: string;
  rows: UserWorkout[];
  loading: boolean;
  error: boolean;
};

export default function ArchivedWorkoutsPage() {
  const { user } = useAuth();
  const { userId } = useUserScope();
  const viewerId = user?.uid || '';
  const scope = viewerId && userId ? JSON.stringify([viewerId, userId]) : '';
  const [state, setState] = useState<ArchiveState | null>(null);
  const [retry, setRetry] = useState(0);
  const cached = scope ? getCachedUserWorkouts(viewerId, userId, true) : null;
  const current = state?.scope === scope ? state : null;
  const rows = current?.rows ?? cached?.items ?? [];
  const loading = Boolean(scope) && (current?.loading ?? !cached);
  const error = current?.error ?? false;

  useEffect(() => {
    if (!scope) return;
    let active = true;
    const previous = getCachedUserWorkouts(viewerId, userId, true);
    setState({ scope, rows: previous?.items || [], loading: !previous, error: false });
    const unsubscribe = subscribeUserWorkouts(viewerId, userId, true, (items) => {
      if (active) setState({ scope, rows: items, loading: false, error: false });
    });
    const fail = () => {
      if (active) setState({ scope, rows: viewerId === userId ? previous?.items || [] : [], loading: false, error: true });
    };
    void refreshUserWorkoutsNow(userId, true).then((result) => {
      if (!active) return;
      if (result.data) setState({ scope, rows: result.data, loading: false, error: false });
      else fail();
    }, fail);
    const reconnect = () => setRetry((value) => value + 1);
    window.addEventListener('online', reconnect);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', reconnect);
    };
  }, [scope, viewerId, userId, retry]);

  return (
    <PageShell
      title="Treinos arquivados"
      description="Histórico de treinos antigos e ciclos."
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      <UserScopePicker />
      <div className="card">
        <h3>Treinos finalizados</h3>
        {!scope ? (
          <p className="subtle">Selecione um cadastro para consultar os treinos arquivados.</p>
        ) : loading && !rows.length ? (
          <p className="subtle" role="status">Consultando treinos arquivados…</p>
        ) : null}
        {error && (
          <div role="status">
            <p className="subtle">Não foi possível atualizar os treinos arquivados.</p>
            <button type="button" className="button secondary" onClick={() => setRetry((value) => value + 1)}>
              Tentar novamente
            </button>
          </div>
        )}
        {(rows.length > 0 || Boolean(scope) && !loading && !error) && (
          <DataTable
            rows={rows}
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
