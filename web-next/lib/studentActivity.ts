const dayKey = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

export function daysSinceStudentAccess(value?: Date, today = new Date()): number | null {
  if (!value || !Number.isFinite(value.getTime()) || value > today) return null;
  return (dayKey(today) - dayKey(value)) / 86400000;
}

export function formatStudentAccess(value?: Date, today = new Date()): string {
  const days = daysSinceStudentAccess(value, today);
  if (days === null) return 'Sem acesso registrado';
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  return `Há ${days} dias`;
}
