'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { storage } from '@/lib/firebaseClient';
import { formatDate, useDocumentData } from '@/lib/firestoreHooks';
import { forgetLibrarySnapshot, getDocumentTitle, getLibraryDocumentMetadata, useDocumentScope, type DocumentRow } from '../../useDocumentScope';
import styles from '../../documentsWorkspace.module.css';

const imageFormats = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

function documentUrl(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function isPortalStorageUrl(url: URL) {
  const { projectId, storageBucket } = storage.app.options;
  const emulator = process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === 'true' &&
    projectId === 'demo-mhportal-qa' && url.origin === 'http://127.0.0.1:9197';
  if (!emulator && url.origin !== 'https://firebasestorage.googleapis.com') return false;
  const bucket = /^\/v0\/b\/([^/]+)\/o\/.+/.exec(url.pathname)?.[1];
  return Boolean(bucket && (
    bucket === storageBucket ||
    (projectId && (bucket === `${projectId}.appspot.com` || bucket === `${projectId}.firebasestorage.app`))
  ));
}

function DocumentPreview({ url, title }: { url: string; title: string }) {
  const id = useId();
  const [opened, setOpened] = useState(false);
  const [file, setFile] = useState<{ src: string; image: boolean } | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!opened) return;
    const request = new AbortController();
    let objectUrl: string | undefined;

    async function load() {
      try {
        const response = await fetch(url, {
          signal: request.signal,
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        });
        if (!response.ok) throw new Error('File unavailable');
        const mime = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
        const image = Boolean(mime && imageFormats.has(mime));
        if (!image && mime !== 'application/pdf') {
          setMessage('Use “Abrir arquivo em nova aba” para acessar este formato.');
          return;
        }
        if (!image && !navigator.pdfViewerEnabled) {
          setMessage('Para ver o PDF neste navegador, use “Abrir arquivo em nova aba”.');
          return;
        }
        const blob = await response.blob();
        if (!image && !(await blob.slice(0, 5).text()).startsWith('%PDF-')) {
          throw new Error('Invalid PDF');
        }
        if (request.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([blob], { type: mime }));
        setFile({ src: objectUrl, image });
      } catch {
        if (!request.signal.aborted) setMessage('Não foi possível carregar a prévia. Você ainda pode abrir o arquivo em nova aba.');
      }
    }

    void load();
    return () => {
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [opened, url]);

  function togglePreview() {
    setFile(null);
    setMessage('');
    setOpened(!opened);
  }

  return (
    <>
      <div className={styles.previewActions}>
        <button className="button secondary" type="button" aria-expanded={opened} aria-controls={id} onClick={togglePreview}>
          {opened ? 'Fechar prévia' : 'Ver prévia'}
        </button>
        <a href={url} className="button" target="_blank" rel="noopener noreferrer">Abrir arquivo em nova aba</a>
      </div>
      <div id={id} hidden={!opened}>
        {opened && (
          message ? <p role="status">{message}</p>
            : !file ? <p role="status">Abrindo prévia…</p>
            : file.image
              ? <img className={styles.documentImage} src={file.src} alt={title} onError={() => setMessage('Não foi possível exibir a imagem. Abra o arquivo em nova aba.')} />
              : <iframe className={styles.documentPdf} src={file.src} title={`Prévia de ${title}`} />
        )}
      </div>
    </>
  );
}

export default function DocumentViewPage({ params }: { params: { id: string } }) {
  const { user, userId, isStudent, isPersonal, roster, scopeQuery } = useDocumentScope();
  const pathname = usePathname();
  const documentId = exportedRouteId(pathname, '/documents/view', params.id);
  const backUrl = (isStudent ? '/documents/aluno' : '/documents') + scopeQuery;
  const { data, loading, error, online, hasSnapshot, refresh } = useDocumentData<DocumentRow>(userId && documentId ? ['users', userId, 'arquivos', documentId] : []);
  const ownerUid = user?.uid || '';
  const hint = useMemo(() => ownerUid && userId && documentId
    ? getLibraryDocumentMetadata(ownerUid, userId, documentId)
    : null, [ownerUid, userId, documentId]);
  const denied = Boolean(error && 'code' in error && (error.code === 'permission-denied' || error.code === 'unauthenticated'));
  const removed = hasSnapshot && !data && !error;
  const metadata = denied || removed ? null
    : data ? { title: getDocumentTitle(data), date: data.createdAt ?? data.data } : hint;
  const url = [data?.url, data?.arquivos, data?.fotos].map(documentUrl).find(Boolean);
  const title = metadata?.title || 'Documento';

  useEffect(() => {
    if (ownerUid && userId && (denied || removed && hint)) forgetLibrarySnapshot(ownerUid, userId);
  }, [denied, hint, ownerUid, removed, userId]);

  useEffect(() => {
    if (!error || denied) return;
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [error, denied, refresh]);

  return (
    <div className={styles.documentDetail}>
      <PageShell title={title} breadcrumbs={[{ label: 'Documentos', href: backUrl }]}>
        <section className={`card ${styles.documentCard}`}>
          {!userId ? (
            <p role="status">{isPersonal && roster.loading ? 'Buscando o aluno…' : 'Abra o documento pela biblioteca do aluno.'}</p>
          ) : (
            <>
              {metadata?.date && <p className="subtle">Data do documento: {formatDate(metadata.date)}</p>}
              {error || !online ? (
                <div className={styles.syncNotice}>
                  <p role="status">{!online ? 'Reconecte-se para abrir o arquivo.' : denied ? 'Sua conta não tem acesso a este documento.' : 'Não foi possível atualizar este documento.'}</p>
                  {online && !denied && <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>}
                </div>
              ) : loading ? (
                <p role="status">{metadata ? 'Consultando o arquivo…' : 'Buscando documento…'}</p>
              ) : data ? (
                url ? (
                  isPortalStorageUrl(url) ? <DocumentPreview key={url.href} url={url.href} title={title} />
                    : <div className={styles.previewActions}><a href={url.href} className="button" target="_blank" rel="noopener noreferrer">Abrir arquivo em nova aba</a></div>
                ) : <p className="subtle">O arquivo não está disponível neste registro.</p>
              ) : <p role="status">Documento não encontrado.</p>}
            </>
          )}
          <div className={styles.previewActions}><Link href={backUrl} className="button secondary">Voltar à biblioteca</Link></div>
        </section>
      </PageShell>
    </div>
  );
}
