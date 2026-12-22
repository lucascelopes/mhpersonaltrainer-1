'use client';

import { useMemo } from 'react';
import { summarizeAdminDirectory, type AdminDirectoryRow, type AdminOverview } from '@/lib/adminOverview';
import { useAuth } from '@/lib/auth';
import { useCollectionData } from '@/lib/firestoreHooks';

interface AdminDashboardData {
  overview: AdminOverview | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useAdminDashboardData(enabled = true): AdminDashboardData {
  const { user, role } = useAuth();
  const canLoad = Boolean(enabled && user?.uid && role === 'admin');
  const { data, hasSnapshot, loading, error, refresh } =
    useCollectionData<AdminDirectoryRow>(canLoad ? ['users'] : []);
  const overview = useMemo(() => canLoad && hasSnapshot ? summarizeAdminDirectory(data) : null,
    [canLoad, hasSnapshot, data]);

  return {
    overview,
    loading: canLoad && loading,
    error: canLoad ? error?.message || null : null,
    refresh,
  };
}
