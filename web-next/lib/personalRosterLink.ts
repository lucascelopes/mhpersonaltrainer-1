export function hasDirectPersonalLink(data: Record<string, unknown>, personalId: string): boolean {
  if (!personalId) return false;

  const reference = data.personalAccount;
  const referencePath = `users/${personalId}`;
  const legacyLink = typeof reference === 'string' ? reference.trim() : '';
  const referenceId = reference && typeof reference === 'object' && 'id' in reference ? reference.id : undefined;
  const path = reference && typeof reference === 'object' && 'path' in reference ? reference.path : undefined;
  const linkedId = data.personalAccountId;

  if ((linkedId && linkedId !== personalId) || (referenceId && referenceId !== personalId) ||
      (path && path !== referencePath) ||
      (legacyLink && ![personalId, referencePath, `/${referencePath}`].includes(legacyLink))) return false;

  return linkedId === personalId || referenceId === personalId || path === referencePath;
}
