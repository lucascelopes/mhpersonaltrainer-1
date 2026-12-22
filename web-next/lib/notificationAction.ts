import type { NotificationItem } from './types/notification';
import type { UserRole } from './types/user';

const evaluationTypes = {
  student_evaluation_online: 'online',
  student_evaluation_personalizada: 'personalizada',
  student_evaluation_postural: 'postural',
  student_evaluation_fisica: 'fisica',
} as const;

function documentId(value: unknown): string {
  return typeof value === 'string' && value.trim() && value.length <= 1500 &&
    value !== '.' && value !== '..' && !value.includes('/') ? value : '';
}

export function getNotificationAction(item: NotificationItem, ownerUid: string, role: UserRole | null) {
  if (item.securityEvent || item.paraTodos || item.para !== ownerUid) return null;

  if (role === 'aluno') {
    const workoutId = documentId(item.treinoId);
    const evaluationId = documentId(item.avOnlineId);
    if (workoutId) return { label: 'Abrir treino', href: `/workout/${encodeURIComponent(workoutId)}` };
    if (evaluationId) return { label: 'Abrir avaliação', href: `/evaluations/${encodeURIComponent(evaluationId)}?type=online` };
    return null;
  }
  if (role !== 'personal' && role !== 'professor') return null;

  const studentId = documentId(item.meta?.studentId);
  if (!studentId) return null;
  const parameters = new URLSearchParams({ studentId });
  if (item.eventType === 'student_workout_completed') {
    const workoutId = documentId(item.meta?.workoutId);
    return workoutId ? { label: 'Abrir treino', href: `/workout/${encodeURIComponent(workoutId)}?${parameters}` } : null;
  }
  if (item.eventType === 'student_feedback_created') {
    return { label: 'Ver feedbacks do aluno', href: `/feedbacks?${parameters}` };
  }
  const evaluationId = documentId(item.meta?.evaluationId);
  const event = item.eventType;
  if (evaluationId && event && Object.prototype.hasOwnProperty.call(evaluationTypes, event)) {
    parameters.set('type', evaluationTypes[event as keyof typeof evaluationTypes]);
    return { label: 'Abrir avaliação', href: `/evaluations/${encodeURIComponent(evaluationId)}?${parameters}` };
  }
  return null;
}
