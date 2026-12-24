'use client';

import { useMemo } from 'react';
import { useCollectionData } from '@/lib/firestoreHooks';
import { mapFeedback } from '@/lib/services/feedback';
import type { FeedbackItem } from '@/lib/types/feedback';

export function useStudentFeedback(studentId?: string) {
  const { data, loading, error, hasSnapshot, online, refresh } = useCollectionData<FeedbackItem>(['users', studentId, 'feedback']);
  const feedbacks = useMemo(() => data
    .map((item) => mapFeedback(item.id, item, `users/${studentId}/feedback/${item.id}`))
    .sort((a, b) => (b.horaDeTermino?.getTime() || 0) - (a.horaDeTermino?.getTime() || 0)), [data, studentId]);

  return { feedbacks, loading, error, hasSnapshot, online, refresh };
}
