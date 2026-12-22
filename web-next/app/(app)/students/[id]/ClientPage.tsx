'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import PageShell from '@/components/PageShell';
import AiInsightsPanel from '@/components/AiInsightsPanel';
import { useAuth } from '@/lib/auth';
import { formatDate, STUDENT_PROFILE_SYNC_TIMEOUT_MS, useDocumentData } from '@/lib/firestoreHooks';
import { readDirectoryDate } from '@/lib/adminOverview';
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
  photoUrl?: string;
  personal_photo_url?: string;
  personalPhotoUrl?: string;
  phone_number?: string;
  phoneNumber?: string;
  cidade?: string;
  cidadeAtual?: string;
  city?: string;
  estado?: string;
  uf?: string;
  state?: string;
  objetivoNoApp?: string;
  alunoDesde?: any;
  personalVinculadoEm?: unknown;
  created_time?: any;
  createdTime?: any;
  last_active_time?: any;
  lastActiveTime?: any;
  acessoSuspenso?: boolean | string | number;
  codigoPersonal?: string | number;
}

export default function StudentDetailPage({ params }: { params: { id: string } }) {
  const { user, role } = useAuth();
  const pathname = usePathname();
  if (role !== 'personal' && role !== 'professor' && role !== 'admin') {
    const academy = role === 'academy';
    return (
      <PageShell title="Ficha do aluno">
        <div className="card">
          <p>Esta ficha é usada pelo personal e pela administração.</p>
          <Link className="button secondary" href={academy ? '/academy/students' : '/profile'}>
            {academy ? 'Ver alunos da academia' : 'Abrir meu perfil'}
          </Link>
        </div>
      </PageShell>
    );
  }
  const studentId = exportedRouteId(pathname, '/students', params.id);
  return <StudentProfile key={JSON.stringify([user?.uid, studentId])} studentId={studentId} />;
}

function StudentProfile({ studentId }: { studentId: string }) {
  const { user, role } = useAuth();
  const router = useRouter();
  const { data, loading, error, online, refresh, serverConfirmed, timedOut } = useDocumentData<StudentDoc>(['users', studentId], STUDENT_PROFILE_SYNC_TIMEOUT_MS);
  const isPersonal = role === 'personal' || role === 'professor';
  const accessDenied = error && 'code' in error && error.code === 'permission-denied';
  const [personalPhotoFile, setPersonalPhotoFile] = useState<File | null>(null);
  const [personalPhotoPreview, setPersonalPhotoPreview] = useState<string | null>(null);
  const [personalPhotoError, setPersonalPhotoError] = useState('');
  const [personalPhotoSuccess, setPersonalPhotoSuccess] = useState('');
  const [personalPhotoSaving, setPersonalPhotoSaving] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const actionPending = useRef(false);
  const actionsId = useId();
  const actionsButton = useRef<HTMLButtonElement>(null);
  const photoInputId = useId();
  const photoInput = useRef<HTMLInputElement>(null);
  const photoUpload = useRef<{ file: File; path: string; url?: string } | null>(null);
  const photoUpdating = useRef(false);

  const name = data?.display_name?.trim() || data?.displayName?.trim() || data?.email?.split('@')[0] || 'Aluno';
  const suspended = data?.acessoSuspenso;
  const status = suspended === true || suspended === 'true' || suspended === 1 ? 'inativo' : 'ativo';
  const linkedAt = readDirectoryDate(data?.personalVinculadoEm);
  const enrolledAt = data?.alunoDesde;
  const createdAt = data?.created_time ?? data?.createdTime;
  const lastActive = data?.last_active_time ?? data?.lastActiveTime;
  const personalPhotoUrl = data?.personal_photo_url || data?.personalPhotoUrl;
  const originalPhoto = data?.photo_url || data?.photoUrl;
  const profilePhoto = personalPhotoUrl || originalPhoto;
  const photoPreviewSrc = personalPhotoPreview || profilePhoto;
  const location = [data?.cidade || data?.cidadeAtual || data?.city, data?.estado || data?.uf || data?.state].filter(Boolean).join(' / ');
  const studentQuery = `studentId=${encodeURIComponent(studentId)}`;
  const statusLabel = status === 'ativo' ? 'Acesso ativo' : 'Acesso suspenso';

  const handleOpenChat = async () => {
    if (!user?.uid || !data) return;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('mh:open-chat', {
          detail: {
            userId: studentId,
            name,
            photoUrl: originalPhoto,
          },
        })
      );
    }
  };

  const handleToggleStatus = async () => {
    if (!isPersonal || !user?.uid || !data || !serverConfirmed || error || actionPending.current) return;
    const isInactive = status === 'inativo';
    if (!isInactive) {
      const confirmed = window.confirm('Desativar o acesso deste aluno ao MHPersonal?');
      if (!confirmed) return;
    }
    actionPending.current = true;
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
      setActionMessage(isInactive ? 'Acesso do aluno reativado.' : 'Acesso do aluno desativado.');
    } catch (err: any) {
      setActionError(err?.message || 'Erro ao atualizar status.');
    } finally {
      actionPending.current = false;
      setActionLoading(false);
    }
  };

  const handleRemoveStudent = async () => {
    if (!isPersonal || !user?.uid || !data || !serverConfirmed || error || actionPending.current) return;
    const confirmed = window.confirm('Desvincular este aluno? A conta e o histórico dele serão preservados.');
    if (!confirmed) return;
    actionPending.current = true;
    setActionLoading(true);
    setActionError('');
    setActionMessage('');
    try {
      await firestoreService.removeStudentFromPersonal(user.uid, studentId);
      router.replace('/students');
    } catch (err: any) {
      setActionError(err?.code === 'permission-denied'
        ? 'Não foi possível confirmar este vínculo. Atualize a ficha antes de tentar novamente.'
        : err?.message || 'Não foi possível desvincular o aluno.');
    } finally {
      actionPending.current = false;
      setActionLoading(false);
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

  const clearPhotoSelection = () => {
    setPersonalPhotoFile(null);
    photoUpload.current = null;
    if (photoInput.current) photoInput.current.value = '';
  };

  const handleSavePersonalPhoto = async () => {
    if (!isPersonal || !user?.uid || !data || !personalPhotoFile || !serverConfirmed || error || photoUpdating.current) return;
    photoUpdating.current = true;
    setPersonalPhotoSaving(true);
    setPersonalPhotoError('');
    setPersonalPhotoSuccess('');
    try {
      let target = photoUpload.current;
      if (target?.file !== personalPhotoFile) {
        const fileName = personalPhotoFile.name.replace(/[^a-z0-9._-]/gi, '_');
        target = { file: personalPhotoFile, path: `users/${studentId}/personal-photo/${user.uid}/${Date.now()}-${fileName}` };
        photoUpload.current = target;
      }
      if (!target.url) {
        const upload = await uploadBytes(ref(storage, target.path), personalPhotoFile);
        target.url = await getDownloadURL(upload.ref);
      }
      await updateDoc(doc(db, 'users', studentId), {
        personal_photo_url: target.url,
        personalPhotoUrl: deleteField(),
        personal_photo_updated_at: serverTimestamp(),
        personal_photo_updated_by: user.uid,
      });
      setPersonalPhotoSuccess('Foto personalizada salva.');
      clearPhotoSelection();
    } catch (err) {
      setPersonalPhotoError(photoUpload.current?.url
        ? 'A foto foi enviada, mas a ficha não foi atualizada. Tente salvar novamente.'
        : getStorageErrorMessage(err, 'Não foi possível enviar a foto. Tente novamente.'));
    } finally {
      photoUpdating.current = false;
      setPersonalPhotoSaving(false);
    }
  };

  const handleRemovePersonalPhoto = async () => {
    if (!isPersonal || !user?.uid || !data || !personalPhotoUrl || !serverConfirmed || error || photoUpdating.current) return;
    photoUpdating.current = true;
    setPersonalPhotoSaving(true);
    setPersonalPhotoError('');
    setPersonalPhotoSuccess('');
    try {
      await updateDoc(doc(db, 'users', studentId), {
        personal_photo_url: deleteField(),
        personalPhotoUrl: deleteField(),
        personal_photo_updated_at: serverTimestamp(),
        personal_photo_updated_by: user.uid,
      });
      setPersonalPhotoSuccess('Foto personalizada removida.');
    } catch {
      setPersonalPhotoError('Não foi possível remover a foto. Tente novamente.');
    } finally {
      photoUpdating.current = false;
      setPersonalPhotoSaving(false);
    }
  };

  return (
    <PageShell title="Ficha do aluno" breadcrumbs={[{ label: 'Alunos', href: '/students' }]}>
      {loading && <p className="subtle" role="status">Abrindo ficha…</p>}
      {!loading && !data && (
        <section className={`card ${styles.unavailable}`}>
          <h2>{!online ? 'Você está sem conexão' : accessDenied ? 'Ficha sem acesso' : timedOut ? 'A ficha está demorando para abrir' : error ? 'Não foi possível abrir a ficha' : 'Aluno não encontrado'}</h2>
          <p className="subtle" role={error ? 'alert' : 'status'}>
            {!online
              ? 'A ficha será consultada quando a conexão voltar.'
              : accessDenied && isPersonal
                ? 'Se o aluno aparece pelo código antigo, envie seu convite para que ele confirme o vínculo na própria conta.'
                : accessDenied
                  ? 'Sua conta não tem acesso a esta ficha.'
                  : timedOut
                    ? 'O Firebase ainda está consultando o cadastro. Você também pode tentar novamente.'
                    : error
                      ? 'Tente consultar a ficha novamente ou volte para a lista de alunos.'
                      : 'Abra a lista de alunos para conferir o cadastro.'}
          </p>
          <div className={styles.recoveryActions}>
            {online && error && !accessDenied && (
              <button type="button" className="button primary" onClick={refresh}>Tentar novamente</button>
            )}
            {online && accessDenied && isPersonal && (
              <Link className="button primary" href="/students#convite">Abrir convite</Link>
            )}
            <Link className="button secondary" href="/students">Voltar para Alunos</Link>
          </div>
        </section>
      )}
      {!loading && data && (
        <div className={`student-profile ${styles.profile}`}>
          {online && !serverConfirmed && !error && <p className="subtle" role="status">Atualizando ficha…</p>}
          {(!online || error) && (
            <div className={`card ${styles.notice}`}>
              <p role={online ? 'alert' : 'status'}>{online
                ? 'Não foi possível atualizar a ficha. Você está vendo os últimos dados disponíveis.'
                : 'Sem conexão. Você está vendo os últimos dados disponíveis.'}</p>
              {online && <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>}
            </div>
          )}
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
              {isPersonal && status === 'inativo' && (
                <button type="button" className="button primary" onClick={handleToggleStatus}
                  disabled={actionLoading || !serverConfirmed || Boolean(error)}>
                  Reativar aluno
                </button>
              )}
              <Link href={`/workout/create?${studentQuery}`} className="button">Criar treino</Link>
              <Link href={`/evaluations/create?${studentQuery}`} className="button secondary">Nova avaliação</Link>
              {isPersonal && (
                <>
                  <button type="button" className="button secondary" onClick={handleOpenChat}>Conversar</button>
                  <div
                    className="student-profile-actions-menu"
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget)) setActionMenuOpen(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && actionMenuOpen) {
                        setActionMenuOpen(false);
                        actionsButton.current?.focus();
                      }
                    }}
                  >
                    <button
                      ref={actionsButton}
                      type="button"
                      className="button ghost"
                      aria-controls={actionsId}
                      aria-expanded={actionMenuOpen}
                      disabled={actionLoading || !serverConfirmed || Boolean(error)}
                      onClick={() => setActionMenuOpen((prev) => !prev)}
                    >
                      Mais ações
                    </button>
                    <div id={actionsId} className={`student-profile-actions-popover ${styles.popover}`} hidden={!actionMenuOpen}>
                      {status === 'ativo' && <button
                        type="button"
                        className="button ghost sm is-warning"
                        onClick={() => {
                          setActionMenuOpen(false);
                          actionsButton.current?.focus();
                          void handleToggleStatus();
                        }}
                      >
                        Desativar acesso
                      </button>}
                      <button
                        type="button"
                        className="button ghost sm is-danger"
                        onClick={() => {
                          setActionMenuOpen(false);
                          actionsButton.current?.focus();
                          void handleRemoveStudent();
                        }}
                      >
                        Desvincular aluno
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
              <div><dt>Telefone</dt><dd>{data.phone_number || data.phoneNumber || '—'}</dd></div>
              <div><dt>Cidade</dt><dd>{location || '—'}</dd></div>
              <div><dt>Objetivo</dt><dd>{data.objetivoNoApp || '—'}</dd></div>
              <div>
                <dt>{linkedAt ? 'Vinculado desde' : enrolledAt ? 'Aluno desde' : 'Cadastro'}</dt>
                <dd>{formatDate(linkedAt || enrolledAt || createdAt)}</dd>
              </div>
              <div><dt>Último acesso</dt><dd>{formatDate(lastActive)}</dd></div>
            </dl>
          </section>

          <div className={styles.content}>
            <div className="student-profile-main">
              <div className="portal-card student-profile-card student-profile-actions-card">
                <div className="student-profile-section-header">
                  <div>
                    <h3>Acompanhamento</h3>
                  </div>
                </div>
                <div className={styles.shortcuts}>
                  <Link
                    href={`/workouts?${studentQuery}`}
                    className="student-profile-action"
                  >
                    Treinos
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
                  {isPersonal && (
                    <Link href={`/financeiro/personal?${studentQuery}`} className="student-profile-action">
                      Financeiro
                      <span>Cobranças e faturas.</span>
                    </Link>
                  )}
                  <Link
                    href={`/schedule/create?${studentQuery}`}
                    className="student-profile-action"
                  >
                    Agendar horário
                    <span>Crie um compromisso para este aluno.</span>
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
                <div className={styles.photoPreview}>
                  <div className={styles.avatar} aria-hidden="true">
                    {photoPreviewSrc ? (
                      <img src={photoPreviewSrc} alt="" />
                    ) : (
                      <span>{name.charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="student-profile-photo-info">
                    <strong>
                      {personalPhotoFile ? 'Prévia da nova foto' : personalPhotoUrl ? 'Foto personalizada ativa' : 'Sem foto personalizada'}
                    </strong>
                    {personalPhotoFile && <span className="subtle">{personalPhotoFile.name}</span>}
                  </div>
                </div>
                {isPersonal ? (
                  <>
                    <label htmlFor={photoInputId}>Escolher imagem</label>
                    <input
                      id={photoInputId}
                      ref={photoInput}
                      className="student-profile-file"
                      type="file"
                      accept="image/*"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        setPersonalPhotoError('');
                        setPersonalPhotoSuccess('');
                        if (file.type && !file.type.startsWith('image/')) {
                          clearPhotoSelection();
                          setPersonalPhotoError('Escolha um arquivo de imagem.');
                          return;
                        }
                        photoUpload.current = null;
                        setPersonalPhotoFile(file);
                      }}
                      disabled={personalPhotoSaving}
                    />
                    <div className="student-profile-photo-actions">
                      <button
                        className="button"
                        type="button"
                        onClick={handleSavePersonalPhoto}
                        disabled={!personalPhotoFile || personalPhotoSaving || !serverConfirmed || Boolean(error)}
                      >
                        {personalPhotoSaving ? 'Salvando...' : 'Salvar foto'}
                      </button>
                      {personalPhotoFile ? (
                        <button className="button secondary" type="button" disabled={personalPhotoSaving} onClick={() => {
                          clearPhotoSelection();
                          setPersonalPhotoError('');
                        }}>Descartar prévia</button>
                      ) : personalPhotoUrl && (
                        <button
                          className="button secondary"
                          type="button"
                          onClick={handleRemovePersonalPhoto}
                          disabled={personalPhotoSaving || !serverConfirmed || Boolean(error)}
                        >
                          Remover foto
                        </button>
                      )}
                    </div>
                    {!online && <p className="subtle" role="status">Reconecte-se para alterar a foto.</p>}
                  </>
                ) : (
                  <p className="subtle">Somente o personal pode enviar uma foto personalizada.</p>
                )}
                {personalPhotoError && <p className="student-profile-error" role="alert">{personalPhotoError}</p>}
                {personalPhotoSuccess && <p className="student-profile-success" role="status">{personalPhotoSuccess}</p>}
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
