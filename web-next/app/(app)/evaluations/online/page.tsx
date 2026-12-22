'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import EvaluationHistory from '../EvaluationHistory';
import { chatWithAI } from '@/lib/services/ai';

type AssistantEvaluation = {
  titulo: string;
  objetivo?: string;
  itens: string[];
};

const assistantPrompts = [
  'Crie uma avaliacao online para aluno iniciante com foco em emagrecimento.',
  'Monte uma avaliacao online para aluno que quer hipertrofia.',
  'Checklist de avaliacao online com foco em postura e rotina.',
];

const formatEvaluationClipboard = (evaluation: AssistantEvaluation) => {
  const lines = evaluation.itens.map((item, index) => `${index + 1}. ${item}`);
  return [evaluation.titulo, evaluation.objetivo, ...lines].filter(Boolean).join('\n');
};

export default function AvaliacaoOnlinePage() {
  return <EvaluationHistory focus="online" tools={<OnlineAssistant />} />;
}

function OnlineAssistant() {
  const [assistantPrompt, setAssistantPrompt] = useState('');
  const [assistantResult, setAssistantResult] = useState<AssistantEvaluation | null>(null);
  const [assistantFallback, setAssistantFallback] = useState('');
  const [assistantExpanded, setAssistantExpanded] = useState(false);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const openRouterKey =
    process.env.NEXT_PUBLIC_OPENROUTER_API_KEY || process.env.EXPO_PUBLIC_OPENROUTER_API_KEY;
  const hasOpenRouter = Boolean(openRouterKey && openRouterKey !== 'hosting-preview-disabled');
  useEffect(() => {
    if (!copyMessage) return;
    const timer = window.setTimeout(() => setCopyMessage(''), 2000);
    return () => window.clearTimeout(timer);
  }, [copyMessage]);

  const visibleItems = assistantResult
    ? assistantExpanded
      ? assistantResult.itens
      : assistantResult.itens.slice(0, 6)
    : [];

  const buildAssistantPrompt = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return '';
    return [
      'Crie uma avaliacao online.',
      `Objetivo: ${trimmed}.`,
      'Inclua perguntas sobre medidas, fotos, habitos e rotina.',
      'Use perguntas claras e organizadas por topico.',
    ].join(' ');
  };

  const submitAssistantPrompt = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed) {
      setAssistantError('Descreva o objetivo da avaliacao.');
      return;
    }
    if (!hasOpenRouter) {
      setAssistantError('Conecte o OpenRouter para gerar avaliacoes com IA.');
      return;
    }
    setAssistantLoading(true);
    setAssistantError('');
    setAssistantFallback('');
    setAssistantResult(null);
    try {
      const { evaluation, text } = await chatWithAI(buildAssistantPrompt(trimmed));
      const items = evaluation?.itens?.map((item) => String(item || '').trim()).filter(Boolean) || [];
      if (evaluation && items.length) {
        setAssistantResult({
          titulo: evaluation.titulo || 'Avaliacao online',
          objetivo: evaluation.objetivo,
          itens: items,
        });
        setAssistantExpanded(false);
      } else {
        setAssistantFallback(text || '');
        setAssistantError('Nao foi possivel gerar uma avaliacao estruturada.');
      }
    } catch (err: any) {
      setAssistantError(err?.message || 'Erro ao gerar avaliacao.');
    } finally {
      setAssistantLoading(false);
    }
  };

  const handleAssistantSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitAssistantPrompt(assistantPrompt);
  };

  return (
    <div className="portal-card evaluations-assistant-card">
      <div>
        <p className="pill">MH Assistente</p>
        <h3>Roteiro de avaliação com IA</h3>
        <p className="subtle" style={{ marginTop: 6 }}>
          Gere um rascunho para copiar. O roteiro não é salvo no perfil do aluno.
        </p>
      </div>
      <p className="subtle">{hasOpenRouter ? 'IA ativa com OpenRouter.' : 'Geração de roteiro indisponível neste ambiente.'}</p>
      <form className="ai-form assistant-form" onSubmit={handleAssistantSubmit}>
        <label>
          Objetivo da avaliacao
          <textarea
            rows={4}
            value={assistantPrompt}
            onChange={(event) => setAssistantPrompt(event.target.value)}
            placeholder="Ex: aluno com foco em emagrecimento e rotina sedentaria."
          />
        </label>
        <div className="evaluations-assistant-actions">
          <button className="button" type="submit" disabled={assistantLoading || !hasOpenRouter}>
            {assistantLoading ? 'Gerando...' : 'Gerar roteiro'}
          </button>
          <Link href="/ai/assistant" className="button secondary">
            Assistente completo
          </Link>
        </div>
      </form>
      {assistantError && <p className="ai-alert">{assistantError}</p>}
      {assistantResult && (
        <div className="ai-workout-card">
          <div className="ai-workout-header">
            <div>
              <span className="ai-workout-tag">Avaliacao IA</span>
              <h4>{assistantResult.titulo || 'Avaliacao online'}</h4>
              {assistantResult.objetivo && (
                <p className="ai-workout-objective">{assistantResult.objetivo}</p>
              )}
            </div>
            {assistantResult.itens.length > 6 && (
              <button
                type="button"
                className="ai-workout-toggle"
                onClick={() => setAssistantExpanded((prev) => !prev)}
              >
                {assistantExpanded ? 'Mostrar menos' : 'Ver avaliacao'}
              </button>
            )}
          </div>
          <ul className="ai-workout-list">
            {visibleItems.map((item, index) => (
              <li key={`${assistantResult.titulo}-${index}`}>
                <span>{index + 1}.</span>
                <p>{item}</p>
              </li>
            ))}
          </ul>
          {assistantResult.itens.length > 6 && !assistantExpanded && (
            <span className="ai-workout-hint">+{assistantResult.itens.length - 6} itens ocultos</span>
          )}
          <div className="ai-workout-actions">
            <button
              type="button"
              className="button secondary sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(formatEvaluationClipboard(assistantResult));
                  setCopyMessage('Avaliacao copiada!');
                } catch {
                  setCopyMessage('Nao foi possivel copiar.');
                }
              }}
            >
              Copiar avaliacao
            </button>
          </div>
          {copyMessage && <p className="subtle">{copyMessage}</p>}
        </div>
      )}
      {!assistantResult && assistantFallback && (
        <div className="ai-response-card">
          <p className="ai-response-text">{assistantFallback}</p>
        </div>
      )}
      <div className="evaluations-assistant-prompts">
        {assistantPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="evaluations-assistant-chip"
              disabled={assistantLoading || !hasOpenRouter}
            onClick={() => {
              setAssistantPrompt(prompt);
              submitAssistantPrompt(prompt);
            }}
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}
