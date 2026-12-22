/** Firebase Hosting serves the exported placeholder while the browser keeps the requested address. */
export function exportedRouteId(pathname: string, route: string, fallback: string): string {
  const prefix = `${route}/`;
  if (!pathname.startsWith(prefix)) return fallback;
  const segment = pathname.slice(prefix.length).replace(/\/$/, '');
  if (!segment || segment.includes('/')) return fallback;
  try {
    const id = decodeURIComponent(segment);
    return id.includes('/') ? fallback : id;
  } catch {
    return fallback;
  }
}
