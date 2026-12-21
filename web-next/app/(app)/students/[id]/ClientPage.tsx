'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import AiInsightsPanel from '@/components/AiInsightsPanel';
import { useAuth } from '@/lib/auth';
import { formatDate, useDocumentData } from '@/lib/firestoreHooks';
import { doc, updateDoc, serverTimestamp, deleteField } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/lib/firebaseClient';
import { getStorageErrorMessage } from '@/lib/services/firebaseErrors';
import { firestoreService } from '@/lib/services/firestoreService';
import styles from './page.module.css';

interface StudentDoc {
  id: string;
  display_name?: string;
  displayName?: string;
  email?: string;
  photo_url?: string;
  personal_photo_url?: string;
  phone_number?: string;
  cidade?: string;
  estado?: string;
  objetivoNoApp?: string;
  alunoDesde?: any;
  created_time?: any;
  last_active_time?: any;
  acessoSuspenso?: boolean | string | number;
  codigoPersonal?: string | number;
}

export default function StudentDetailPage({ params }: { params: { id: string } }) {
  const { user, role } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const studentId = exportedRouteId(pathname, '/students', params.id);
  const { data, loading, error } = useDocumentData<StudentDoc>(['users', studentId]);
  const isPersonal = role === 'personal' || role === 'professor';
  const [personalPhotoFile, setPersonalPhotoFile] = useState<File | null>(null);
  const [personalPhotoPreview, setPersonalPhotoPreview] = useState<string | null>(null);
  const [personalPhotoError, setPersonalPhotoError] = useState('');
  const [personalPhotoSuccess, setPersonalPhotoSuccess] = useState('');
  const [personalPhotoSaving, setPersonalPhotoSaving] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const actionsId = useId();
  const actionsButton = useRef<HTMLButtonElement>(null);

  const name = data?.display_name?.trim() || data?.displayName?.trim() || data?.email?.split('@')[0] || 'Aluno';
  const suspended = data?.acessoSuspenso;
  const status = suspended === true || suspended === 'true' || suspended === 1 ? 'inativo' : 'ativo';
  const createdAt = data?.alunoDesde ?? data?.created_time;
  const lastActive = data?.last_active_time;
  const personalPhotoUrl = data?.personal_photo_url;
  const personalPhotoDisplay = personalPhotoPreview || personalPhotoUrl || '';
  const profilePhoto = personalPhotoUrl || data?.photo_url;
  const studentQuery = `studentId=${encodeURIComponent(studentId)}`;
  const statusLabel = status === 'ativo' ? 'Ativo' : 'Inativo';

  const handleOpenChat = async () => {
    if (!user?.uid || !data) return;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('mh:open-chat', {
          detail: {
            userId: studentId,
            name,
            photoUrl: data.photo_url,
          },
        })
      );
    }
  };

  const handleToggleStatus = async () => {
    if (!isPersonal || !user?.uid || !data) return;
    const isInactive = status === 'inativo';
    if (!isInactive) {
      const confirmed = window.confirm('Desativar o acesso deste aluno ao MHPersonal?');
      if (!confirmed) return;
    }
    setActionLoading(true);
    setActionError('');
    setActionMessage('');
    try {
      await firestoreService.updateStudentStatus(
        studentId,
        isInactive,
        {
          actorRole: 'personal',
          personalId: user.uid,
          personalName: user.displayName,
        }
      );
      setActionMessage(isInactive ? 'Aluno ativado.' : 'Aluno desativado.');
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao atualizar status.');
    } finally {
      setActionLoading(false);
      setTimeout(() => setActionMessage(''), 2200);
    }
  };

  const handleRemoveStudent = async () => {
    if (!isPersonal || !user?.uid || !data) return;
    const confirmed = window.confirm('Remover este aluno da sua lista? A conta dele continuará ativa.');
    if (!confirmed) return;
    setActionLoading(true);
    setActionError('');
    setActionMessage('');
    try {
      await firestoreService.removeStudentFromPersonal(user.uid, studentId);
      setActionMessage('Aluno removido da sua lista.');
      router.push('/students');
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao remover aluno.');
    } finally {
      setActionLoading(false);
      setTimeout(() => setActionMessage(''), 2200);
    }
  };

  useEffect(() => {
    if (!personalPhotoFile) {
      setPersonalPhotoPreview(null);
      return;
    }
    const preview = URL.createObjectURL(personalPhotoFile);
    setPersonalPhotoPreview(preview);
    return () => {
      URL.revokeObjectURL(preview);
    };
  }, [personalPhotoFile]);

  const handleSavePersonalPhoto = async () => {
    if (!isPersonal || !user?.uid || !personalPhotoFile) return;
    setPersonalPhotoSaving(true);
    setPersonalPhotoError('');
    setPersonalPhotoSuccess('');
    try {
      const safeName = name.replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'aluno';
      const storageRef = ref(
        storage,
        `users/${studentId}/personal-photo/${user.uid}/${safeName}-${Date.now()}-${personalPhotoFile.name}`
      );
      const upload = await uploadBytes(storageRef, personalPhotoFile);
      const url = await getDownloadURL(upload.ref);
      await updateDoc(doc(db, 'users', studentId), {
        personal_photo_url: url,
        personal_photo_updated_at: serverTimestamp(),
        personal_photo_updated_by: user.uid,
      });
      setPersonalPhotoSuccess('Foto personalizada salva.');
      setPersonalPhotoFile(null);
    } catch (err: any) {
      setPersonalPhotoError(getStorageErrorMessage(err, 'Erro ao enviar foto.'));
    } finally {
      setPersonalPhotoSaving(false);
    }
  };

  const handleRemovePersonalPhoto = async () => {
    if (!isPersonal || !user?.uid || !personalPhotoUrl) return;
    setPersonalPhotoSaving(true);
    setPersonalPhotoError('');
    setPersonalPhotoSuccess('');
    try {
      await updateDoc(doc(db, 'users', studentId), {
        personal_photo_url: deleteField(),
        personal_photo_updated_at: serverTimestamp(),
        personal_photo_updated_by: user.uid,
      });
      setPersonalPhotoSuccess('Foto personalizada removida.');
    } catch (err: any) {
      setPersonalPhotoError(err.message || 'Erro ao remover foto.');
    } finally {
      setPersonalPhotoSaving(false);
    }
  };

  return (
    <PageShell title="Ficha do aluno" breadcrumbs={[{ label: 'Alunos', href: '/students' }]}>
      {loading && <div className="card"><p className="subtle" role="status">Buscando a ficha…</p></div>}
      {!loading && !data && (
        <div className="card">
          <p className="subtle" role={error ? 'alert' : 'status'}>
            {error ? 'Não foi possível abrir a ficha. Volte à lista de alunos e tente novamente.' : 'Aluno não encontrado.'}
          </p>
        </div>
      )}
      {!loading && data && (
        <div className={`student-profile ${styles.profile}`}>
          <section className={`portal-card ${styles.overview}`} aria-labelledby="student-name">
            <div className={styles.identity}>
              <div className={styles.avatar} aria-hidden="true">
                {profilePhoto ? <img src={profilePhoto} alt="" /> : name.charAt(0).toUpperCase()}
              </div>
              <div className={styles.identityText}>
                <h2 id="student-name">{name}</h2>
                <div className={styles.status}>
                  <span className={`students-status is-${status}`}>{statusLabel}</span>
                  {data.codigoPersonal && <span className="subtle">Personal {String(data.codigoPersonal)}</span>}
                </div>
                {data.email && <p className="subtle">{data.email}</p>}
              </div>
            </div>
            <div className={styles.actions}>
              <Link href={`/workout/create?${studentQuery}`} className="button">Criar treino</Link>
              <Link href={`/evaluations/create?${studentQuery}`} className="button secondary">Nova avaliação</Link>
              {isPersonal && (
                <>
                  <button type="button" className="button secondary" onClick={handleOpenChat}>Conversar</button>
                  <div className="student-profile-actions-menu" onKeyDown={(event) => {
                    if (event.key === 'Escape' && actionMenuOpen) {
                      setActionMenuOpen(false);
                      actionsButton.current?.focus();
                    }
                  }}>
                    <button
                      ref={actionsButton}
                      type="button"
                      className="button ghost"
                      aria-controls={actionsId}
                      aria-expanded={actionMenuOpen}
                      disabled={actionLoading}
                      onClick={() => setActionMenuOpen((prev) => !prev)}
                    >
                      Mais ações
                    </button>
                    <div id={actionsId} className={`student-profile-actions-popover ${styles.popover}`} hidden={!actionMenuOpen}>
                      <button
                        type="button"
                        className={`button ghost sm ${status === 'inativo' ? 'is-success' : 'is-warning'}`}
                        onClick={() => {
                          setActionMenuOpen(false);
                          actionsButton.current?.focus();
                          void handleToggleStatus();
                        }}
                      >
                        {status === 'inativo' ? 'Reativar aluno' : 'Desativar acesso'}
                      </button>
                      <button
                        type="button"
                        className="button ghost sm is-danger"
                        onClick={() => {
                          setActionMenuOpen(false);
                          actionsButton.current?.focus();
                          void handleRemoveStudent();
                        }}
                      >
                        Remover da lista
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
            {actionLoading && <p className="subtle" role="status">Atualizando a ficha…</p>}
            {(actionMessage || actionError) && (
              <p className={`student-profile-action-feedback ${actionError ? 'is-error' : ''}`} role={actionError ? 'alert' : 'status'}>
                {actionError || actionMessage}
              </p>
            )}
            <dl className={styles.metrics}>
              <div><dt>Telefone</dt><dd>{data.phone_number || '—'}</dd></div>
              <div><dt>Cidade</dt><dd>{[data.cidade, data.estado].filter(Boolean).join(' / ') || '—'}</dd></div>
              <div><dt>Objetivo</dt><dd>{data.objetivoNoApp || '—'}</dd></div>
              <div><dt>Aluno desde</dt><dd>{formatDate(createdAt)}</dd></div>
              <div><dt>Último acesso</dt><dd>{formatDate(lastActive)}</dd></div>
            </dl>
          </section>

          <div className="student-profile-grid">
            <div className="student-profile-main">
              <div className="portal-card student-profile-card student-profile-actions-card">
                <div className="student-profile-section-header">
                  <div>
                    <h3>Acompanhamento</h3>
                  </div>
                </div>
                <div className="student-profile-actions-grid">
                  <Link
                    href={`/workouts?${studentQuery}`}
                    className="student-profile-action"
                  >
                    Treinos do aluno
                    <span>Rotinas ativas e histórico.</span>
                  </Link>
                  <Link href={`/evaluations?${studentQuery}`} className="student-profile-action">
                    Avaliações
                    <span>Histórico e situação das avaliações.</span>
                  </Link>
                  <Link href={`/documents?${studentQuery}`} className="student-profile-action">
                    Documentos
                    <span>Arquivos, laudos e anexos.</span>
                  </Link>
                  <Link href={`/progress?${studentQuery}`} className="student-profile-action">
                    Progresso
                    <span>Treinos praticados, avaliações e medidas.</span>
                  </Link>
                  <Link
                    href={`/ai/assistant?prompt=${encodeURIComponent(
                      `Resumo rapido da evolucao do aluno ${name}.`
                    )}`}
                    className="student-profile-action"
                  >
                    Assistente IA
                    <span>Gere resumos e planos inteligentes.</span>
                  </Link>
                </div>
              </div>

              <AiInsightsPanel
                initialStudentId={studentId}
                studentLabel={name}
                lockStudent
                className="student-profile-ai"
              />
            </div>

            <div className="student-profile-side">
              <div className="portal-card student-profile-card student-profile-photo-card">
                <div className="student-profile-section-header">
                  <div>
                    <h3>Foto definida pelo personal</h3>
                    <p className="subtle">
                      Essa foto aparece na lista de alunos e no seu painel inicial.
                    </p>
                  </div>
                </div>
                <div className="student-profile-photo-preview">
                  <div className="student-profile-avatar-stack is-compact">
                    <div className="student-profile-avatar is-student">
                      {data.photo_url ? (
                        <img src={data.photo_url} alt={name} />
                      ) : (
                        <span>{name.charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="student-profile-avatar is-personal">
                      {personalPhotoDisplay ? (
                        <img src={personalPhotoDisplay} alt={`${name} personalizado`} />
                      ) : (
                        <span>{name.charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                  </div>
                  <div className="student-profile-photo-info">
                    <strong>
                      {personalPhotoDisplay ? 'Foto personalizada ativa' : 'Sem foto personalizada'}
                    </strong>
                    <span className="subtle">
                      {personalPhotoFile
                        ? `${personalPhotoFile.name} - ${(personalPhotoFile.size / 1024 / 1024).toFixed(2)} MB`
                        : 'Envie uma imagem para destacar este aluno.'}
                    </span>
                    <div className="student-profile-avatar-legend">
                      <span className="student-profile-avatar-dot is-personal">Personal</span>
                      <span className="student-profile-avatar-dot is-student">Aluno real</span>
                    </div>
                  </div>
                </div>
                {isPersonal ? (
                  <>
                    <input
                      className="student-profile-file"
                      type="file"
                      accept="image/*"
                      onChange={(event) => {
                        setPersonalPhotoFile(event.target.files?.[0] || null);
                        setPersonalPhotoError('');
                        setPersonalPhotoSuccess('');
                      }}
                      disabled={personalPhotoSaving}
                    />
                    <div className="student-profile-photo-actions">
                      <button
                        className="button"
                        type="button"
                        onClick={handleSavePersonalPhoto}
                        disabled={!personalPhotoFile || personalPhotoSaving}
                      >
                        {personalPhotoSaving ? 'Salvando...' : 'Salvar foto'}
                      </button>
                      {personalPhotoUrl && (
                        <button
                          className="button secondary"
                          type="button"
                          onClick={handleRemovePersonalPhoto}
                          disabled={personalPhotoSaving}
                        >
                          Remover foto
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="subtle">Somente o personal pode enviar uma foto personalizada.</p>
                )}
                {personalPhotoError && <p className="student-profile-error">{personalPhotoError}</p>}
                {personalPhotoSuccess && <p className="student-profile-success">{personalPhotoSuccess}</p>}
              </div>

              <details className={`portal-card ${styles.technical}`}>
                <summary>Identificador do aluno</summary>
                <p><code>{studentId}</code></p>
              </details>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
