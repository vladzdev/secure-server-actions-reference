import { updateDocumentAction } from '@/app/actions/documents';

export default function HomePage() {
  return (
    <main className="page">
      <section className="panel">
        <p className="eyebrow">Reference implementation</p>
        <h1>Tenant-scoped document update</h1>
        <p>Submit an organization ID and document ID. The server derives the user from the Better Auth session and checks the membership before updating.</p>
        <form action={updateDocumentAction} className="form">
          <label>Organization ID<input name="organizationId" required maxLength={128} /></label>
          <label>Document ID<input name="documentId" required maxLength={128} /></label>
          <label>New title<input name="title" required maxLength={120} /></label>
          <button type="submit">Update document</button>
        </form>
        <p className="note">The form values are selectors, not proof of access. A valid Better Auth session and membership are required.</p>
      </section>
    </main>
  );
}
