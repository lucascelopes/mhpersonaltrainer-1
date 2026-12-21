/** Keep post-auth navigation on this app, even when the redirect query is user supplied. */
export function internalAuthRedirect(value: string | null, fallback: string): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}

export function loginLinkWithRedirect(href: string, destination: string | null): string {
  const redirect = internalAuthRedirect(destination, '');
  if (!redirect) return href;
  return `${href}${href.includes('?') ? '&' : '?'}redirect=${encodeURIComponent(redirect)}`;
}
