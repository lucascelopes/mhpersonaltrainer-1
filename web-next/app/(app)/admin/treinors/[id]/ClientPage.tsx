'use client';

import { exportedRouteId } from '@/lib/exportedRouteId';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import PageShell from '@/components/PageShell';
import AdminGate from '@/components/AdminGate';
import { useCollectionData } from '@/lib/firestoreHooks';
import { fetchExerciseById, updateExercise } from '@/lib/services/workouts';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '@/lib/firebaseClient';
import { getStorageErrorMessage } from '@/lib/services/firebaseErrors';

type FieldState = {
  nomeDoTreino: string;
  treinosNoLIst: string;
  colecao: string;
  videoUrl: string;
};

const toStringValue = (value: any) => (value === null || value === undefined ? '' : String(value));
const toNullableString = (value: string) => {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export default function AdminTreinorDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const exerciseId = exportedRouteId(pathname, '/admin/treinors', params.id);
  return (
    <AdminGate>
      <ExerciseEditor key={exerciseId} exerciseId={exerciseId} />
    </AdminGate>
  );
}

function ExerciseEditor({ exerciseId }: { exerciseId: string }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [initialName, setInitialName] = useState('');
  const [initialVideoUrl, setInitialVideoUrl] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const videoInput = useRef<HTMLInputElement>(null);
  const saveInProgress = useRef(false);
  const uploadedVideo = useRef<{ file: File; path: string; url?: string } | null>(null);
  const { data: collectionsData } = useCollectionData(['treinors']);
  const [form, setForm] = useState<FieldState>({
    nomeDoTreino: '',
    treinosNoLIst: '',
    colecao: 'geral',
    videoUrl: '',
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError('');
      const result = await fetchExerciseById(exerciseId);
      if (!active) return;
      if (!result.data) {
        setLoadError(result.error || 'Não foi possível abrir o exercício.');
        setLoading(false);
        return;
      }
      const data = result.data;
      const nome = data.nomeOriginal || data.nomeDoTreino;
      setInitialName(nome);
      const savedVideoUrl = toStringValue(data.videoUrl1080 || data.videoUrl720 || data.videoUrl).trim();
      setInitialVideoUrl(savedVideoUrl);
      setVideoFile(null);
      setForm({
        nomeDoTreino: nome,
        treinosNoLIst: data.treinosNoLIst && data.treinosNoLIst !== nome ? data.treinosNoLIst : '',
        colecao: data.colecao || 'geral',
        videoUrl: savedVideoUrl,
      });
      setLoading(false);
    };
    load();
    return () => {
      active = false;
    };
  }, [exerciseId, attempt]);

  useEffect(() => {
    if (!videoFile) {
      setVideoPreviewUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(videoFile);
    setVideoPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [videoFile]);

  const title = useMemo(() => {
    if (initialName) return initialName;
    if (form.nomeDoTreino) return form.nomeDoTreino;
    return 'Editar exercício';
  }, [form.nomeDoTreino, initialName]);

  const updateField = (key: keyof FieldState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const collectionOptions = useMemo(() => {
    const entries = new Set<string>();
    collectionsData.forEach((item: any) => {
      const normalized = String(item?.colecao || 'geral').trim();
      if (normalized) entries.add(normalized);
    });

    const current = form.colecao.trim();
    if (current) entries.add(current);

    if (!entries.size) {
      entries.add('geral');
    }

    return Array.from(entries).sort((a, b) => a.localeCompare(b));
  }, [collectionsData, form.colecao]);

  const buildFileMeta = (file: File | null) => {
    if (!file) return '';
    const sizeMb = (file.size / 1024 / 1024).toFixed(2);
    return `${file.name} - ${sizeMb} MB`;
  };

  const uploadVideoFile = async (file: File) => {
    let target = uploadedVideo.current;
    if (target?.file !== file) {
      target = { file, path: `treinors/${exerciseId}/videos/principal-${Date.now()}-${file.name}` };
      uploadedVideo.current = target;
    }
    if (target.url) return target.url;
    const storageRef = ref(storage, target.path);
    const upload = await uploadBytes(storageRef, file);
    target.url = await getDownloadURL(upload.ref);
    return target.url;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (!form.nomeDoTreino.trim()) {
        throw new Error('Informe o nome do exercício.');
      }
      let videoUrl = form.videoUrl.trim();

      try {
        if (videoFile) {
          videoUrl = await uploadVideoFile(videoFile);
        }
      } catch (uploadError: any) {
        throw new Error(getStorageErrorMessage(uploadError, 'Não foi possível enviar o vídeo. Tente novamente.'));
      }

      const updates = {
        nomeDoTreino: form.nomeDoTreino.trim(),
        treinosNoLIst: form.treinosNoLIst.trim() || form.nomeDoTreino.trim(),
        colecao: form.colecao.trim() || 'geral',
        ...(videoFile || videoUrl !== initialVideoUrl ? {
          videoUrl: toNullableString(videoUrl),
          videoUrl1080: null,
          videoUrl720: null,
        } : {}),
      };
      const result = await updateExercise(exerciseId, updates);
      if (result.error) {
        throw new Error(result.error);
      }
      setInitialName(updates.nomeDoTreino);
      setInitialVideoUrl(videoUrl);
      setSuccess('Exercício atualizado com sucesso.');
      setForm((prev) => ({
        ...prev,
        videoUrl,
      }));
      setVideoFile(null);
      if (videoInput.current) videoInput.current.value = '';
      uploadedVideo.current = null;
    } catch (err: any) {
      setError(err.message || 'Não foi possível atualizar o exercício.');
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  };

  const activeVideoPreview = videoPreviewUrl || form.videoUrl;

  return (
    <PageShell
      title={title}
      description="Edite o nome, a coleção e o vídeo do exercício."
      breadcrumbs={[
        { label: 'Admin', href: '/admin' },
        { label: 'Exercícios', href: '/admin/treinors' },
      ]}
    >
      <div className="treinors-admin">
        {loading && <p className="subtle" role="status">Abrindo exercício…</p>}
        {loadError && (
          <div className="card">
            <p role="alert">{loadError}</p>
            <div className="treinor-card-actions">
              <button className="button" type="button" onClick={() => setAttempt((value) => value + 1)}>
                Tentar novamente
              </button>
              <Link href="/admin/treinors" className="button secondary">Voltar à biblioteca</Link>
            </div>
          </div>
        )}
        {!loading && !loadError && (
          <form className="card" onSubmit={handleSubmit} style={{ display: 'grid', gap: 16, maxWidth: 760 }}>
            <label>
              Nome do exercício
              <input
                type="text"
                value={form.nomeDoTreino}
                onChange={(event) => updateField('nomeDoTreino', event.target.value)}
                placeholder="Nome do exercício"
                disabled={saving}
                style={{ marginTop: 6, width: '100%', padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}
              />
            </label>
            <label>
              Coleção
              <select
                value={form.colecao}
                onChange={(event) => updateField('colecao', event.target.value)}
                disabled={saving}
                style={{ marginTop: 6, width: '100%', padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}
              >
                {collectionOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <div className="treinor-field">
              <label htmlFor="treinor-detail-main-video-input">Vídeo principal</label>
              <input
                id="treinor-detail-main-video-input"
                ref={videoInput}
                className="treinor-file-input"
                type="file"
                accept="video/*"
                onChange={(event) => setVideoFile(event.target.files?.[0] || null)}
                style={{ marginTop: 6, width: '100%' }}
                disabled={saving}
              />
              <p className="treinor-file-meta">
                {videoFile ? buildFileMeta(videoFile) : 'Nenhum arquivo selecionado.'}
              </p>
              {activeVideoPreview && (
                <div className="treinor-video-preview-wrap">
                  <span className="treinor-video-preview-label">
                    {videoPreviewUrl ? 'Prévia do arquivo selecionado' : 'Vídeo atual'}
                  </span>
                  <video
                    key={activeVideoPreview}
                    className="treinor-video-preview"
                    src={activeVideoPreview}
                    controls
                    muted
                    loop
                    playsInline
                    preload="metadata"
                  />
                </div>
              )}
              <div className="treinor-file-status">
                <span className={`treinor-chip ${form.videoUrl ? 'is-ready' : 'is-empty'}`}>
                  Atual: {form.videoUrl ? 'carregado' : 'nenhum'}
                </span>
                {videoFile ? (
                  <button className="button secondary sm" type="button" disabled={saving} onClick={() => {
                    setVideoFile(null);
                    if (videoInput.current) videoInput.current.value = '';
                  }}>
                    Descartar arquivo selecionado
                  </button>
                ) : form.videoUrl && (
                  <button
                    type="button"
                    className="button secondary sm"
                    onClick={() => updateField('videoUrl', '')}
                    disabled={saving}
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>
            <label>
              Nome exibido na biblioteca
              <input
                type="text"
                value={form.treinosNoLIst}
                onChange={(event) => updateField('treinosNoLIst', event.target.value)}
                placeholder="Igual ao nome do exercício se ficar em branco"
                disabled={saving}
                style={{ marginTop: 6, width: '100%', padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}
              />
              <p className="subtle" style={{ marginTop: 6 }}>
                Preencha somente se a biblioteca precisar exibir um nome diferente.
              </p>
            </label>
            {error && <p className="treinor-sheet-alert" role="alert">{error}</p>}
            {success && <p className="treinor-sheet-success" role="status">{success}</p>}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <button className="button" type="submit" disabled={saving}>
                {saving ? 'Salvando…' : 'Salvar alterações'}
              </button>
              <Link href="/admin/treinors" className="button secondary">
                Voltar
              </Link>
            </div>
          </form>
        )}
      </div>
    </PageShell>
  );
}
