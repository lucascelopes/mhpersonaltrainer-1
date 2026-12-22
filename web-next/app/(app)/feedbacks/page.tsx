'use client';

import { useEffect, useState } from 'react';
import PageShell from '@/components/PageShell';
import DataTable from '@/components/data/DataTable';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/firestoreHooks';
import { fetchFeedbacksByPersonalCode, fetchFeedbacksByUser } from '@/lib/services/feedback';
import { getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import type { FeedbackItem } from '@/lib/types/feedback';

const feedbackScope = (user: { professorAccount?: boolean; codigoPersonal?: number | string }) =>
  user.professorAccount && user.codigoPersonal ? `feedback:personal:${user.codigoPersonal}` : 'feedback:self';

export default function FeedbacksPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<FeedbackItem[]>(() => user?.uid ? getCachedMemoryList<FeedbackItem>(user.uid, feedbackScope(user)) || [] : []);
  const [rowsOwner, setRowsOwner] = useState(user?.uid || '');
  const [loading, setLoading] = useState(() => !(user?.uid && getCachedMemoryList(user.uid, feedbackScope(user))));

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!user?.uid) {
        setRows([]);
        setRowsOwner('');
        setLoading(false);
        return;
      }
      const scope = feedbackScope(user);
      const cached = getCachedMemoryList<FeedbackItem>(user.uid, scope);
      setRows(cached || []);
      setRowsOwner(user.uid);
      setLoading(!cached);
      const isPersonal = Boolean(user.professorAccount);
      const result = isPersonal && user.codigoPersonal
        ? await fetchFeedbacksByPersonalCode(user.codigoPersonal)
        : await fetchFeedbacksByUser(user.uid);
      if (!active) return;
      if (result.data) {
        setRows(result.data);
        rememberMemoryList(user.uid, scope, result.data);
      }
      setLoading(false);
    };
    load();
    return () => {
      active = false;
    };
  }, [user?.uid, user?.professorAccount, user?.codigoPersonal]);

  return (
    <PageShell
      title="Feedbacks"
      description="Acompanhe feedbacks enviados por alunos."
      breadcrumbs={[{ label: 'Painel', href: '/app' }]}
    >
      <div className="card">
        {loading || rowsOwner !== (user?.uid || '') ? (
          <p className="subtle">Carregando feedbacks...</p>
        ) : (
          <DataTable
            rows={rows}
            columns={[
              { key: 'yourName', label: 'Aluno' },
              { key: 'nomeDoTreino', label: 'Treino' },
              { key: 'estrela', label: 'Nota' },
              { key: 'horaDeTermino', label: 'Data', render: (row) => formatDate(row.horaDeTermino) },
              { key: 'comentarioDoAluno', label: 'Comentario' },
            ]}
            emptyMessage="Nenhum feedback encontrado."
          />
        )}
      </div>
    </PageShell>
  );
}
