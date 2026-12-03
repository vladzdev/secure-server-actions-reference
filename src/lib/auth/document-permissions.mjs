/**
 * Static organization roles used by this reference implementation.
 * Better Auth stores a member's assigned roles as a comma-separated string.
 * @type {Readonly<Record<string, readonly ('read' | 'update' | 'delete')[]>>}
 */
export const documentRolePermissions = Object.freeze({
  owner: Object.freeze(['read', 'update', 'delete']),
  admin: Object.freeze(['read', 'update', 'delete']),
  editor: Object.freeze(['read', 'update']),
  member: Object.freeze(['read']),
});

/**
 * @param {string | string[] | null | undefined} roleValue
 * @param {'read' | 'update' | 'delete'} action
 */
export function hasDocumentPermission(roleValue, action) {
  const assignedRoles = Array.isArray(roleValue)
    ? roleValue
    : typeof roleValue === 'string'
      ? roleValue.split(',')
      : [];

  return assignedRoles
    .filter((role) => typeof role === 'string')
    .map((role) => role.trim())
    .filter(Boolean)
    .some((role) => (
      Object.hasOwn(documentRolePermissions, role) &&
      documentRolePermissions[role].includes(action)
    ));
}
