'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';

import { updateDocumentForUser } from '@/data/documents';
import { auth } from '@/lib/auth';
import { runUpdateDocumentCommand } from '@/server/update-document-command.mjs';

export async function updateDocumentAction(formData: FormData): Promise<void> {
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

  if (result.ok) {
    revalidatePath('/dashboard/documents');
  }
}
