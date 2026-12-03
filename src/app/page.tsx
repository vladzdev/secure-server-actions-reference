import { DocumentForm } from '@/app/document-form';

export default function HomePage() {
  return (
    <main className="page">
      <section className="panel">
        <p className="eyebrow">Reference implementation</p>
        <h1>Tenant-scoped document update</h1>
        <p>
          Choose an organization and document. The server resolves your identity,
          checks the membership, and updates only a document owned by that organization.
        </p>
        <DocumentForm />
        <p className="note">
          The form values identify the requested resource; they do not grant access.
        </p>
      </section>
    </main>
  );
}
