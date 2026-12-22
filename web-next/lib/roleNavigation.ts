const exactLinks = new Set(['/app', '/admin', '/academy', '/notifications']);

export function isRoleNavigationCurrent(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (exactLinks.has(href)) return false;
  if (href === '/workouts') return pathname.startsWith('/workout/') || pathname === '/start-workout';
  if (href === '/documents/aluno') return pathname.startsWith('/documents/');
  if (href === '/admin/students') return pathname.startsWith('/admin/student/');
  return pathname.startsWith(`${href}/`);
}
