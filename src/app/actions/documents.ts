'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';

import { updateDocumentForUser } from '@/data/documents';
import { auth } from '@/lib/auth';
import { runUpdateDocumentCommand } from '@/server/update-document-command.mjs';

export type UpdateDocumentActionState =
  | { status: 'idle' }
  | { status: 'success' }
  | {
      status: 'error';
      code: 'INVALID_INPUT' | 'UNAUTHENTICATED' | 'NOT_FOUND_OR_FORBIDDEN';
    };

export async function updateDocumentAction(
  _previousState: UpdateDocumentActionState,
  formData: FormData,
): Promise<UpdateDocumentActionState> {
  const result = await runUpdateDocumentCommand({
    formData,
    getCurrentUserId: async () => {
      const session = await auth.api.getSession({
        headers: await headers(),
      });

      return session?.user.id ?? null;
    },
    updateDocument: updateDocumentForUser,
  });

  if (!result.ok) {
    return { status: 'error', code: result.code };
  }

  revalidatePath('/');
  return { status: 'success' };
}
