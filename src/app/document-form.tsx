'use client';

import { useActionState } from 'react';

import {
  updateDocumentAction,
  type UpdateDocumentActionState,
} from '@/app/actions/documents';

const initialState: UpdateDocumentActionState = { status: 'idle' };

export function DocumentForm() {
  const [state, formAction, pending] = useActionState(
    updateDocumentAction,
    initialState,
  );

  return (
    <form action={formAction} className="form">
      <label>
        Organization ID
        <input name="organizationId" required maxLength={128} />
      </label>
      <label>
        Document ID
        <input name="documentId" required maxLength={128} />
      </label>
      <label>
        New title
        <input name="title" required maxLength={240} />
      </label>
      <button type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Update document'}
      </button>

      {state.status === 'success' ? (
        <p role="status">Document updated.</p>
      ) : null}

      {state.status === 'error' ? (
        <p role="alert">
          {state.code === 'UNAUTHENTICATED'
            ? 'Sign in before updating a document.'
            : state.code === 'INVALID_INPUT'
              ? 'Check the submitted values and try again.'
              : 'The document was not found or you do not have permission to update it.'}
        </p>
      ) : null}
    </form>
  );
}
