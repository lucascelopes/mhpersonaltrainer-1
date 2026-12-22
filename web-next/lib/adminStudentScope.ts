export function readAdminStudentId(value: string | null): string {
  const id = value?.trim() || '';
  return id.includes('/') || id === '.' || id === '..' ? '' : id;
}

export function adminStudentBreadcrumb(id: string) {
  return { label: 'Ficha do aluno', href: `/admin/student/${encodeURIComponent(id)}` };
}
