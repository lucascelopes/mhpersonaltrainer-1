'use client';

import { useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { firestoreService } from '@/lib/services/firestoreService';

export function useAdminAccountStatus() {
  const { user, role } = useAuth();
  const pending = useRef<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; error: boolean; text: string } | null>(null);

  const canChangeStatus = (id: string) => role === 'admin' && Boolean(user?.uid) && id !== user?.uid;

  const changeStatus = async (account: { id: string; name: string; suspended: boolean }) => {
    const { id, name, suspended } = account;
    if (!canChangeStatus(id) || pending.current) return false;
    if (!suspended && !window.confirm(`Suspender o acesso de ${name} ao portal?`)) return false;

    pending.current = id;
    setSavingId(id);
    setFeedback(null);
    try {
      await firestoreService.updateStudentStatus(id, suspended);
      setFeedback({ id, error: false, text: suspended ? `Acesso de ${name} reativado.` : `Acesso de ${name} suspenso.` });
      return true;
    } catch {
      setFeedback({ id, error: true, text: `Não foi possível alterar o acesso de ${name}. Tente novamente.` });
      return false;
    } finally {
      pending.current = null;
      setSavingId(null);
    }
  };

  return { savingId, feedback, canChangeStatus, changeStatus };
}
