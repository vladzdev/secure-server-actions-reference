/** @typedef {{ organizationId: string, documentId: string, title: string }} UpdateDocumentInput */

/**
 * Parse only fields that are part of this operation. Identity and role are
 * deliberately not accepted from FormData.
 *
 * @param {FormData} formData
 * @returns {{ ok: true, value: UpdateDocumentInput } | { ok: false }}
 */
export function parseUpdateDocumentForm(formData) {
  const rawOrganizationId = formData.get('organizationId');
  const rawDocumentId = formData.get('documentId');
  const rawTitle = formData.get('title');

  if (
    typeof rawOrganizationId !== 'string' ||
    typeof rawDocumentId !== 'string' ||
    typeof rawTitle !== 'string'
  ) {
    return { ok: false };
  }

  const organizationId = rawOrganizationId.trim();
  const documentId = rawDocumentId.trim();
  const title = rawTitle.trim();

  if (
    organizationId.length < 1 || organizationId.length > 128 ||
    documentId.length < 1 || documentId.length > 128 ||
    Array.from(title).length < 1 || Array.from(title).length > 120
  ) {
    return { ok: false };
  }

  return {
    ok: true,
    value: { organizationId, documentId, title },
  };
}

/**
 * Shared command used by the Next.js Server Action and the executable tests.
 * The caller supplies the authenticated identity from a trusted server source.
 *
 * @param {{
 *   formData: FormData,
 *   getCurrentUserId: () => Promise<string | null>,
 *   updateDocument: (input: UpdateDocumentInput & { userId: string }) => Promise<boolean>
 * }} dependencies
 */
/**
 * @returns {Promise<
 *   | { ok: true }
 *   | { ok: false, code: 'INVALID_INPUT' }
 *   | { ok: false, code: 'UNAUTHENTICATED' }
 *   | { ok: false, code: 'NOT_FOUND_OR_FORBIDDEN' }
 * >}
 */
export async function runUpdateDocumentCommand(dependencies) {
  const parsed = parseUpdateDocumentForm(dependencies.formData);
  if (!parsed.ok) return { ok: false, code: 'INVALID_INPUT' };

  const userId = await dependencies.getCurrentUserId();
  if (!userId) return { ok: false, code: 'UNAUTHENTICATED' };

  const updated = await dependencies.updateDocument({
    ...parsed.value,
    userId,
  });

  if (!updated) {
    return { ok: false, code: 'NOT_FOUND_OR_FORBIDDEN' };
  }

  return { ok: true };
}
