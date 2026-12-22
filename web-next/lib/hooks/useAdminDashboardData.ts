'use client';

import { useCallback, useEffect, useState } from 'react';
import { firestoreService, type AdminOverview } from '@/lib/services/firestoreService';
import { useAuth } from '@/lib/auth';
import { getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';

const CACHE_SCOPE = 'admin-overview';

interface AdminDashboardData {
  overview: AdminOverview | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useAdminDashboardData(enabled = true): AdminDashboardData {
  const { user, role } = useAuth();
  const [snapshot, setSnapshot] = useState<{ uid: string; overview: AdminOverview | null }>(() => ({
    uid: user?.uid || '',
    overview: user?.uid && role === 'admin' ? getCachedMemoryList<AdminOverview>(user.uid, CACHE_SCOPE)?.[0] || null : null,
  }));
  const cached = user?.uid && role === 'admin' ? getCachedMemoryList<AdminOverview>(user.uid, CACHE_SCOPE)?.[0] || null : null;
  const overview = role === 'admin' ? (snapshot.uid === user?.uid ? snapshot.overview || cached : cached) : null;
  const [loading, setLoading] = useState(enabled && !cached);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    if (!enabled || !user?.uid || role !== 'admin') {
      setLoading(false);
      return;
    }

    try {
      const previous = getCachedMemoryList<AdminOverview>(user.uid, CACHE_SCOPE)?.[0] || null;
      setSnapshot({ uid: user.uid, overview: previous });
      setLoading(!previous);
      setError(null);
      const data = await firestoreService.getAdminOverview();
      rememberMemoryList(user.uid, CACHE_SCOPE, [data]);
      setSnapshot({ uid: user.uid, overview: data });
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar dados do admin.');
    } finally {
      setLoading(false);
    }
  }, [enabled, user?.uid, role]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  return {
    overview,
    loading: Boolean(enabled && !overview && loading),
    error,
    refresh: fetchOverview,
  };
}
