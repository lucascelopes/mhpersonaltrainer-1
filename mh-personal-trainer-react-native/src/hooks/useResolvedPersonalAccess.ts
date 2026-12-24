import { useMemo } from 'react';
import { useAuthStore } from '../store/authStore';

export function useResolvedPersonalAccess() {
  const { role, isLoading } = useAuthStore();

  return useMemo(() => {
    const isPersonal = !isLoading && (role === 'admin' || role === 'personal' || role === 'professor');

    return {
      isPersonal,
      isChecking: isLoading,
    };
  }, [isLoading, role]);
}
