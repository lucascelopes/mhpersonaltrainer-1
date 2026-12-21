'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { doc, getDocFromServer } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, type StorageReference } from 'firebase/storage';
import { db, storage } from '@/lib/firebaseClient';
import { createUserDocument } from '@/lib/services/documents';
import { firestoreService } from '@/lib/services/firestoreService';
import { useDocumentScope } from '../useDocumentScope';
import styles from '../documentsWorkspace.module.css';

export default function DocumentsUploadPage() {
  const { userId, user, isPersonal: isTrainer, isAdmin, isStudent, roster, scopeQuery } = useDocumentScope();
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ id: string; scope: string; label: string } | null>(null);
  const pending = useRef(false);
  const uploaded = useRef<{ file: File; targetId: string; documentId: string; ref: StorageReference; url?: string } | null>(null);

  const requestedId = pickedId ?? userId;
  const student = roster.students.find((item) => (item.uid || item.id) === requestedId);
  const targetId = isTrainer ? student?.uid || student?.id || ''
    : isAdmin ? requestedId.trim()
    : user?.uid || '';
  const targetScope = (isTrainer || isAdmin) && targetId ? '?studentId=' + encodeURIComponent(targetId) : '';
  const listPath = isStudent ? '/documents/aluno' : '/documents';
  const listUrl = listPath + (targetScope || scopeQuery);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current || !user || saved) return;
    if (!targetId || targetId.includes('/') || !title.trim() || !file) {
      setError('Informe o destinatário, o nome do documento e selecione um arquivo.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      let label = 'seus arquivos';
      if (isTrainer) {
        const currentRoster = await firestoreService.getAlunosDoPersonal(user.uid, { throwOnError: true });
        const recipient = currentRoster.find((item) => (item.uid || item.id) === targetId && item.vinculoDireto === true);
        if (!recipient) {
          roster.retry();
          setError('Esse aluno não está mais vinculado à sua conta. Selecione outro aluno.');
          return;
        }
        label = recipient.nome;
      } else if (isAdmin) {
        const recipient = (await getDocFromServer(doc(db, 'users', targetId))).data();
        if (!recipient) {
          setError('Não encontramos uma conta com esse UID.');
          return;
        }
        label = recipient.displayName || recipient.display_name || 'o destinatário';
      }
      let transfer = uploaded.current;
      if (!transfer || transfer.file !== file || transfer.targetId !== targetId) {
        const fileName = file.name.replace(/[\\/]/g, '_');
        const documentId = crypto.randomUUID();
        const object = ref(storage, 'users/' + targetId + '/documents/' + documentId + '-' + fileName);
        const upload = await uploadBytes(object, file);
        transfer = { file, targetId, documentId, ref: upload.ref };
        uploaded.current = transfer;
      }
      transfer.url ??= await getDownloadURL(transfer.ref);
      const result = await createUserDocument(targetId, { nome: title.trim(), arquivos: transfer.url }, transfer.documentId);
      if (result.error || !result.data) {
        setError('O arquivo foi carregado, mas não apareceu na biblioteca. Tente salvar novamente.');
        return;
      }
      setSaved({ id: result.data.id, scope: targetScope, label });
      uploaded.current = null;
    } catch {
      setError('Não foi possível concluir o envio. O arquivo e o título foram mantidos para uma nova tentativa.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <PageShell
      title={isStudent ? 'Adicionar arquivo' : 'Enviar documento'}
      description={isStudent ? 'Adicione um documento à sua biblioteca.' : 'Escolha quem vai receber o documento.'}
      breadcrumbs={[{ label: 'Documentos', href: listUrl }]}
    >
      <div className={styles.workspace}>
        {saved ? (
          <section className="card">
            <h2 role="status">Documento salvo</h2>
            <p>{isStudent ? 'O arquivo está na sua biblioteca.' : 'O arquivo está disponível para ' + saved.label + '.'}</p>
            <div className={styles.toolbar}>
              <Link className="button" href={'/documents/view/' + encodeURIComponent(saved.id) + saved.scope}>Ver documento</Link>
              <Link className="button secondary" href={listPath + saved.scope}>Voltar à biblioteca</Link>
            </div>
          </section>
        ) : (
          <form className="card documents-upload-form" onSubmit={submit}>
            {isTrainer && (
              <label className="documents-upload-label">
                Aluno
                <select className="documents-upload-input" value={targetId} required disabled={saving || !roster.students.length} onChange={(event) => setPickedId(event.target.value)}>
                  <option value="">Selecione um aluno</option>
                  {roster.students.map((item) => <option key={item.id} value={item.uid || item.id}>{item.nome}{item.email ? ' · ' + item.email : ''}</option>)}
                </select>
              </label>
            )}
            {isTrainer && roster.loading && !roster.students.length && <p role="status">Buscando alunos…</p>}
            {isTrainer && roster.error && <p role="status">{roster.error} <button type="button" className="button secondary sm" onClick={roster.retry}>Atualizar lista</button></p>}
            {isTrainer && roster.hasUnconfirmedLinks && <p>Cadastros com vínculo antigo precisam confirmar o vínculo para receber documentos.</p>}
            {isTrainer && !roster.loading && !roster.error && !roster.students.length && <p>Nenhum aluno vinculado. <Link href="/students">Ver alunos</Link></p>}
            {isAdmin && (
              <label className="documents-upload-label">
                UID do destinatário
                <input required className="documents-upload-input" value={requestedId} disabled={saving} onChange={(event) => setPickedId(event.target.value)} />
              </label>
            )}
            <label className="documents-upload-label">
              Nome do documento
              <input required className="documents-upload-input" value={title} disabled={saving} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className={'documents-upload-label documents-upload-drop' + (file ? ' has-file' : '')}>
              <input type="file" aria-label="Selecionar arquivo" required disabled={saving} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              <div>
                <strong>{file?.name || 'Selecionar arquivo'}</strong>
                {file && <span>{(file.size / (1024 * 1024)).toFixed(2)} MB</span>}
              </div>
            </label>
            {error && <p className="documents-upload-error" role="alert">{error}</p>}
            <div className="documents-upload-actions">
              <button className="button" type="submit" disabled={saving || !targetId || !file || !title.trim()}>
                {saving ? 'Salvando…' : isStudent ? 'Adicionar à biblioteca' : 'Enviar documento'}
              </button>
            </div>
          </form>
        )}
      </div>
    </PageShell>
  );
}
