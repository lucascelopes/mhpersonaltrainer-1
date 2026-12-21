'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import EvaluationHistory from '../EvaluationHistory';
import { useAuth } from '@/lib/auth';
import { analyzePostureImage, type AnalysisResult } from '@/lib/services/aiAnalysis';
import { useAiAccessStatus } from '@/lib/hooks/useAiAccessStatus';

type PhotoKey = 'anterior' | 'posterior' | 'lateralDireita' | 'lateralEsquerda';

type PhotoAnalysis = {
  status: 'idle' | 'loading' | 'done' | 'error';
  data?: AnalysisResult;
  error?: string;
};

const photoPositions: Array<{ key: PhotoKey; label: string }> = [
  { key: 'anterior', label: 'Anterior' },
  { key: 'posterior', label: 'Posterior' },
  { key: 'lateralDireita', label: 'Lat. dir.' },
  { key: 'lateralEsquerda', label: 'Lat. esq.' },
];

const acceptedPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxPhotoBytes = 10 * 1024 * 1024;

function readPhoto(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
    reader.readAsDataURL(file);
  });
}

const captureTips = ['Fundo neutro', 'Luz frontal', 'Camera na altura do quadril'];

const analysisInitialState: Record<PhotoKey, PhotoAnalysis> = {
  anterior: { status: 'idle' },
  posterior: { status: 'idle' },
  lateralDireita: { status: 'idle' },
  lateralEsquerda: { status: 'idle' },
};

export default function PosturalEvaluationPage() {
  return <EvaluationHistory focus="postural" tools={<PosturalAnalysis />} />;
}

function PosturalAnalysis() {
  const { user } = useAuth();
  const aiAccess = useAiAccessStatus();
  const [photos, setPhotos] = useState<Record<PhotoKey, string | null>>({
    anterior: null,
    posterior: null,
    lateralDireita: null,
    lateralEsquerda: null,
  });
  const [photoFiles, setPhotoFiles] = useState<Record<PhotoKey, File | null>>({
    anterior: null,
    posterior: null,
    lateralDireita: null,
    lateralEsquerda: null,
  });
  const [analysisResults, setAnalysisResults] =
    useState<Record<PhotoKey, PhotoAnalysis>>(analysisInitialState);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const openRouterKey =
    process.env.NEXT_PUBLIC_OPENROUTER_API_KEY || process.env.EXPO_PUBLIC_OPENROUTER_API_KEY;
  const hasPremiumAi = aiAccess.premium;
  const hasAssistant = Boolean(openRouterKey && openRouterKey !== 'hosting-preview-disabled') && hasPremiumAi;
  const photosRef = useRef(photos);

  useEffect(() => {
    const previous = photosRef.current;
    (Object.keys(photos) as PhotoKey[]).forEach((key) => {
      const prevUrl = previous[key];
      if (prevUrl && prevUrl !== photos[key]) {
        URL.revokeObjectURL(prevUrl);
      }
    });
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    return () => {
      Object.values(photosRef.current).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, []);

  const handlePhotoChange = (key: PhotoKey, file?: File | null) => {
    if (!file) return;
    if (!acceptedPhotoTypes.includes(file.type) || file.size > maxPhotoBytes) {
      setAnalysisError('Selecione uma foto JPEG, PNG ou WebP de até 10 MB.');
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setPhotos((prev) => ({ ...prev, [key]: previewUrl }));
    setPhotoFiles((prev) => ({ ...prev, [key]: file }));
    setAnalysisResults((prev) => ({ ...prev, [key]: { status: 'idle' } }));
    setAnalysisError('');
  };

  const photoCount = Object.values(photoFiles).filter(Boolean).length;

  const resetAnalysis = () => {
    setAnalysisResults({ ...analysisInitialState });
    setAnalysisError('');
  };

  const analyzePhotos = async () => {
    if (!user || analysisLoading) return;
    if (!photoCount) {
      setAnalysisError('Envie pelo menos uma foto para analisar.');
      return;
    }
    if (!hasPremiumAi) {
      setAnalysisError('Analise postural por IA disponivel apenas no Premium.');
      return;
    }
    if (!hasAssistant) {
      setAnalysisError('Assistente indisponivel no momento.');
      return;
    }
    setAnalysisLoading(true);
    setAnalysisError('');
    try {
      const entries = Object.entries(photoFiles) as Array<[PhotoKey, File | null]>;
      for (const [key, file] of entries) {
        if (!file) continue;
        setAnalysisResults((prev) => ({ ...prev, [key]: { status: 'loading' } }));
        const result = await analyzePostureImage(await readPhoto(file));
        if (result.error) {
          setAnalysisResults((prev) => ({
            ...prev,
            [key]: { status: 'error', error: result.error || 'Erro ao analisar' },
          }));
        } else {
          setAnalysisResults((prev) => ({
            ...prev,
            [key]: { status: 'done', data: result.data || undefined },
          }));
        }
      }
    } catch (err: any) {
      setAnalysisResults((previous) => {
        const next = { ...previous };
        for (const { key } of photoPositions) {
          if (next[key].status === 'loading') next[key] = { status: 'error', error: 'Não foi possível analisar a foto.' };
        }
        return next;
      });
      setAnalysisError(err?.message || 'Erro ao analisar fotos.');
    } finally {
      setAnalysisLoading(false);
    }
  };

  const statusLabels: Record<PhotoAnalysis['status'], string> = {
    idle: 'Sem analise',
    loading: 'Analisando',
    done: 'Pronto',
    error: 'Erro',
  };

  return (
    <div className="postural-layout">
      <div className="postural-main">
        <div className="portal-card evaluation-section">
          <div className="postural-card-header">
            <div>
              <p className="portal-pill">Fotos</p>
              <h3>Fotos posturais</h3>
              <p className="subtle">Selecione fotos JPEG, PNG ou WebP de até 10 MB.</p>
            </div>
            <div className="evaluation-taglist">
              {captureTips.map((tip) => (
                <span key={tip} className="evaluation-tag">
                  {tip}
                </span>
              ))}
            </div>
          </div>
          {analysisError && <p className="ai-alert" role="alert">{analysisError}</p>}
          <div className="evaluation-photo-grid">
            {photoPositions.map((position) => {
              const preview = photos[position.key];
              return (
                <label
                  key={position.key}
                  className={`evaluation-photo-slot${preview ? ' is-filled' : ''}`}
                >
                  <input
                    type="file"
                    accept={acceptedPhotoTypes.join(',')}
                  disabled={analysisLoading || !hasPremiumAi || !hasAssistant}
                    onChange={(event) => handlePhotoChange(position.key, event.target.files?.[0])}
                  />
                  {preview ? (
                    <img
                      src={preview}
                      alt={`Foto ${position.label}`}
                      className="evaluation-photo-preview"
                    />
                  ) : (
                    <span>{position.label}</span>
                  )}
                </label>
              );
            })}
          </div>
        </div>

      </div>

      <div className="postural-side">
        {hasPremiumAi ? (
          <div className="portal-card evaluations-assistant-card">
            <div>
              <p className="pill">Assistente</p>
              <h3>Analise postural por foto</h3>
              <p className="subtle" style={{ marginTop: 6 }}>
                As fotos são enviadas ao serviço de IA para análise. O resultado fica nesta tela.
              </p>
            </div>
            <div className="postural-assistant-meta">
              <span className={`postural-assistant-pill${hasAssistant ? ' is-on' : ' is-off'}`}>
                {hasAssistant ? 'IA ativa' : 'IA indisponivel'}
              </span>
              <span className="subtle">
                {hasAssistant ? (photoCount ? `${photoCount} fotos prontas` : 'Envie fotos para iniciar.') : 'As observações e recomendações podem ser registradas em Nova avaliação.'}
              </span>
            </div>
            <div className="evaluation-inline-actions">
              <button
                className="button"
                type="button"
                onClick={() => analyzePhotos()}
                disabled={analysisLoading || !photoCount || !hasAssistant}
              >
                {analysisLoading ? 'Analisando...' : 'Analisar fotos'}
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => resetAnalysis()}
                disabled={analysisLoading}
              >
                Limpar analise
              </button>
            </div>
            <div className="postural-analysis-grid">
              {photoPositions.map((position) => {
                const preview = photos[position.key];
                const result = analysisResults[position.key];
                return (
                  <div
                    key={position.key}
                    className={`postural-analysis-card${
                      result.status === 'error' ? ' is-error' : ''
                    }`}
                  >
                    <div className="postural-analysis-header">
                      <strong>{position.label}</strong>
                      <span className={`postural-analysis-status is-${result.status}`}>
                        {statusLabels[result.status]}
                      </span>
                    </div>
                    {preview ? (
                      <img
                        src={preview}
                        alt={`Foto ${position.label}`}
                        className="postural-analysis-preview"
                      />
                    ) : (
                      <div className="postural-analysis-empty">Sem foto</div>
                    )}
                    {result.status === 'done' && result.data ? (
                      <>
                        <div className="postural-analysis-list">
                          <div>
                            <span>Postura</span>
                            <strong>{result.data.postura || '-'}</strong>
                          </div>
                          <div>
                            <span>Descricao</span>
                            <strong>{result.data.descricaoPostura || '-'}</strong>
                          </div>
                          <div>
                            <span>Metricas</span>
                            <strong>{result.data.metricas || '-'}</strong>
                          </div>
                        </div>
                        {result.data.textoDetalhado && (
                          <p className="postural-analysis-notes">{result.data.textoDetalhado}</p>
                        )}
                      </>
                    ) : result.status === 'error' ? (
                      <p className="postural-analysis-error">{result.error || 'Erro ao analisar.'}</p>
                    ) : (
                      <p className="subtle">
                        {result.status === 'loading' ? 'Analisando foto...' : 'Aguardando analise.'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="portal-card evaluations-assistant-card">
            <div>
              <p className="pill">Premium</p>
              <h3>Analise postural por IA</h3>
              <p className="subtle" style={{ marginTop: 6 }}>
                Este recurso esta disponivel apenas no plano Premium.
              </p>
            </div>
            <div className="evaluation-inline-actions">
              <Link href="/profile/subscription" className="button">
                Ver assinatura
              </Link>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
