'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { formatDate, useDocumentData } from '@/lib/firestoreHooks';
import { getDocumentTitle, useDocumentScope, type DocumentRow } from '../../useDocumentScope';

export default function DocumentViewPage({ params }: { params: { id: string } }) {
  const { userId, isStudent, isPersonal, roster, scopeQuery } = useDocumentScope();
  const pathname = usePathname();
  const documentId = pathname.split('/').filter(Boolean).at(-1) || params.id;
  const backUrl = (isStudent ? '/documents/aluno' : '/documents') + scopeQuery;
  const { data, loading, error } = useDocumentData<DocumentRow>(userId ? ['users', userId, 'arquivos', documentId] : []);
  const url = [data?.url, data?.arquivos, data?.fotos].find((candidate) =>
    typeof candidate === 'string' && /^https?:\/\//i.test(candidate),
  );

  return (
    <PageShell
      title={data ? getDocumentTitle(data) : 'Documento'}
      breadcrumbs={[{ label: 'Documentos', href: backUrl }]}
    >
      <section className="card">
        {!userId ? (
          <p role="status">{isPersonal && roster.loading ? 'Buscando o aluno…' : 'Abra o documento pela biblioteca do aluno.'}</p>
        ) : error ? (
          <p role="alert">Não foi possível carregar este documento. Tente novamente.</p>
        ) : loading ? (
          <p role="status">Buscando documento…</p>
        ) : data ? (
          <>
            <p className="subtle">Data do documento: {formatDate(data.createdAt ?? data.data)}</p>
            {url ? <a href={url} className="button" target="_blank" rel="noreferrer">Abrir arquivo em nova aba</a>
              : <p className="subtle">O arquivo não está disponível neste registro.</p>}
          </>
        ) : (
          <p role="status">Documento não encontrado.</p>
        )}
        <p><Link href={backUrl} className="button secondary">Voltar à biblioteca</Link></p>
      </section>
    </PageShell>
  );
}
