'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import EvaluationHistory from '../EvaluationHistory';
import { askWebAssistant } from '@/lib/services/ai';

type EvaluationOutline = { titulo: string; objetivo?: string; itens: string[] };

const canGenerateOutline = process.env.NODE_ENV === 'development' ||
  process.env.NEXT_PUBLIC_WEB_ASSISTANT_ENABLED === '1';

const templates: EvaluationOutline[] = [
  {
    titulo: 'Primeira avaliação',
    itens: [
      'O que você quer alcançar com os treinos?',
      'Quais atividades você pratica hoje?',
      'Quantos dias e quanto tempo você tem para treinar?',
      'Que equipamentos e locais estão disponíveis?',
      'O que costuma dificultar sua rotina de exercícios?',
    ],
  },
  {
    titulo: 'Acompanhamento de força',
    itens: [
      'Quais exercícios você praticou desde a última avaliação?',
      'Em quais exercícios registrou mudanças de carga ou repetições?',
      'Quais movimentos ainda geram dúvidas de execução?',
      'Quantos treinos conseguiu completar na última semana?',
      'Que ajuste de tempo ou equipamento facilitaria seus próximos treinos?',
    ],
  },
  {
    titulo: 'Rotina e adesão',
    itens: [
      'Em quais dias foi mais fácil encaixar o treino?',
      'O que atrapalhou os treinos planejados?',
      'Quais atividades você gostou de fazer?',
      'O que podemos ajustar no horário, tempo ou formato do treino?',
    ],
  },
];

export default function AvaliacaoOnlinePage() {
  return <EvaluationHistory focus="online" tools={<OnlineAssistant />} />;
}

function OnlineAssistant() {
  const [objective, setObjective] = useState('');
  const [outline, setOutline] = useState<EvaluationOutline | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');

  const showOutline = (next: EvaluationOutline) => {
    setOutline(next);
    setExpanded(false);
    setCopyMessage('');
  };

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const goal = objective.trim();
    if (!canGenerateOutline || !goal || pending.current) return;
    if (!navigator.onLine) {
      setError('Sem conexão. Use um dos modelos ou tente gerar quando estiver online.');
      return;
    }
    pending.current = true;
    setLoading(true);
    setError('');
    try {
      const { evaluation } = await askWebAssistant([
        'Crie um roteiro de perguntas em português para uma avaliação online de treino.',
        'Use o objetivo abaixo para organizar perguntas claras sobre atividade, rotina e acompanhamento.',
        'Evite diagnóstico ou prescrição e não solicite dados de identificação. Retorne uma avaliação com título, objetivo e itens.',
        `Objetivo: ${goal}`,
      ].join('\n'));
      if (!evaluation?.itens.length) {
        setError('O assistente não retornou um roteiro. Tente ajustar o objetivo ou escolha um modelo.');
        return;
      }
      showOutline(evaluation);
    } catch (reason) {
      const code = (reason as { code?: string })?.code;
      setError(code === 'functions/resource-exhausted'
        ? 'Seus créditos de IA de hoje acabaram. Você ainda pode usar os modelos.'
        : 'O assistente está indisponível no momento. Use um modelo ou tente novamente.');
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  async function copyOutline() {
    if (!outline) return;
    const text = [outline.titulo, outline.objetivo, ...outline.itens.map((item, index) => `${index + 1}. ${item}`)]
      .filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage('Roteiro copiado.');
    } catch {
      setCopyMessage('Selecione e copie o texto do roteiro.');
      setExpanded(true);
    }
  }

  return (
    <section className="portal-card evaluations-assistant-card" aria-labelledby="online-outline-title">
      <div>
        <h3 id="online-outline-title">Roteiro de avaliação</h3>
        <p className="subtle">{canGenerateOutline
          ? 'Escolha um modelo para copiar ou gere perguntas para um objetivo específico.'
          : 'Escolha um modelo para copiar. A geração com IA está indisponível nesta versão.'}</p>
      </div>
      <div className="evaluations-assistant-prompts" role="group" aria-label="Modelos de roteiro">
        {templates.map((template) => (
          <button key={template.titulo} type="button" className="evaluations-assistant-chip" disabled={loading}
            onClick={() => { setError(''); showOutline(template); }}>
            {template.titulo}
          </button>
        ))}
      </div>
      {canGenerateOutline && <form className="ai-form assistant-form" onSubmit={generate} aria-busy={loading}>
        <label>
          Objetivo para gerar com IA
          <textarea rows={3} value={objective} onChange={(event) => setObjective(event.target.value)}
            maxLength={3500} disabled={loading} placeholder="Ex.: entender quais horários facilitam a adesão aos treinos."
            aria-describedby="online-outline-hint" />
        </label>
        <p id="online-outline-hint" className="subtle">Descreva o objetivo sem incluir nome ou dados pessoais. O roteiro fica nesta tela.</p>
        <div className="evaluations-assistant-actions">
          <button className="button" type="submit" disabled={loading || !objective.trim()}>
            {loading ? 'Gerando…' : 'Gerar com IA'}
          </button>
          <Link href="/ai/assistant" className="button secondary">Abrir assistente</Link>
        </div>
      </form>}
      {error && <p className="ai-alert" role="alert">{error}</p>}
      {outline && (
        <div className="ai-workout-card">
          <div className="ai-workout-header">
            <div>
              <h4>{outline.titulo}</h4>
              {outline.objetivo && <p className="ai-workout-objective">{outline.objetivo}</p>}
            </div>
            {outline.itens.length > 6 && (
              <button type="button" className="ai-workout-toggle" aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}>
                {expanded ? 'Mostrar menos' : `Ver todos (${outline.itens.length})`}
              </button>
            )}
          </div>
          <ol className="ai-workout-list">
            {(expanded ? outline.itens : outline.itens.slice(0, 6)).map((question, index) => (
              <li key={index}><span aria-hidden="true">{index + 1}.</span><p>{question}</p></li>
            ))}
          </ol>
          <div className="ai-workout-actions">
            <button type="button" className="button secondary sm" onClick={copyOutline}>Copiar roteiro</button>
          </div>
          {copyMessage && <p className="subtle" role="status">{copyMessage}</p>}
        </div>
      )}
    </section>
  );
}
