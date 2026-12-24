'use client';

import Link from 'next/link';
import { isEvaluationType } from '@/lib/evaluationStatus';
import { exportedRouteId } from '@/lib/exportedRouteId';

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import mobileStyles from '../evaluationMobile.module.css';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { formatDate, useUserScope } from '@/lib/firestoreHooks';
import { hasEvaluationAnswer } from '@/lib/evaluationStatus';
import { circumferenceLabels, formatPhysicalMetric, physicalCompositionMetrics, skinfoldLabels } from '@/lib/physicalEvaluationDisplay';
import { forgetMemoryList, getCachedMemoryList, rememberMemoryList } from '@/lib/scopedMemoryListCache';
import {
  confirmPersonalizedEvaluation,
  fetchEvaluationById,
  forgetEvaluationHistorySnapshot,
  getCachedEvaluationFromHistory,
  getEvaluationStatusColor,
  getEvaluationStatusLabel,
  getEvaluationTypeLabel,
  getSkinfoldProtocolLabel,
  submitPersonalizedAnswers,
} from '@/lib/services/evaluations';
import type {
  Circumferences,
  EvaluationAnswer,
  EvaluationType,
  OnlineEvaluation,
  PersonalizedEvaluation,
  PhysicalEvaluation,
  PhysicalTestEvaluation,
  PosturalEvaluation,
} from '@/lib/types/evaluation';

const evaluationTypes: EvaluationType[] = ['online', 'postural', 'personalizada', 'fisica'];

type EvaluationResult = {
  scope: string;
  evaluation: PhysicalEvaluation | null;
  error: string;
  refreshing: boolean;
};

const formatMetric = (value?: number, suffix?: string) =>
  typeof value === 'number' && Number.isFinite(value)
    ? `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)}${suffix ? ` ${suffix}` : ''}`
    : '-';

const formatAnswer = (value: EvaluationAnswer['resposta'] | undefined) => {
  if (!hasEvaluationAnswer(value)) return 'Sem resposta';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return String(value);
};

function PersonalizedAnswersForm({ evaluation, onSubmit }: {
  evaluation: PersonalizedEvaluation;
  onSubmit: (answers: EvaluationAnswer[]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(
    (evaluation.respostas || []).map(({ questionId, resposta }) => [questionId, String(resposta)]),
  ));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (!navigator.onLine) {
      setError('Sem conexão. Reconecte-se para enviar suas respostas.');
      return;
    }
    const answers: EvaluationAnswer[] = [];
    for (const question of evaluation.perguntas) {
      const value = values[question.id]?.trim();
      if (!value) continue;
      answers.push({
        questionId: question.id,
        resposta: question.tipo === 'sim_nao' ? value === 'true' : question.tipo === 'escala' ? Number(value) : value,
      });
    }
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await submitPersonalizedAnswers({ evaluationId: evaluation.id, userId: evaluation.userId, answers });
      if (result.error) {
        setError(result.error);
        return;
      }
      onSubmit(answers);
    } catch {
      setError('Não foi possível enviar agora. Suas respostas continuam nesta tela.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <form className={mobileStyles.questionForm} onSubmit={send}>
      <fieldset disabled={saving}>
        <legend>Suas respostas</legend>
        {evaluation.perguntas.map((question) => {
          const shared = {
            required: question.obrigatoria,
            value: values[question.id] || '',
            onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
              setValues((current) => ({ ...current, [question.id]: event.target.value }));
              setError('');
            },
          };
          return (
            <label key={question.id}>
              <span>{question.pergunta}{question.obrigatoria && <small> · obrigatória</small>}</span>
              {question.tipo === 'texto' ? <textarea rows={3} {...shared} />
                : question.tipo === 'escala' ? <input type="number" step="any" {...shared} />
                : <select {...shared}>
                    <option value="">Selecione uma resposta</option>
                    {question.tipo === 'sim_nao' ? <><option value="true">Sim</option><option value="false">Não</option></>
                      : question.opcoes?.map((option, index) => <option key={index} value={option}>{option}</option>)}
                  </select>}
            </label>
          );
        })}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="button primary" disabled={saving}>{saving ? 'Enviando…' : 'Enviar respostas'}</button>
    </form>
  );
}

function PersonalizedReviewForm({ evaluation, onReviewed }: {
  evaluation: PersonalizedEvaluation;
  onReviewed: (feedback: string) => void;
}) {
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const text = feedback.trim();

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !text) return;
    if (!navigator.onLine) {
      setError('Sem conexão. Reconecte-se para concluir a avaliação.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await confirmPersonalizedEvaluation({
        evaluationId: evaluation.id,
        userId: evaluation.userId,
        feedback: text,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      onReviewed(text);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <form className={mobileStyles.questionForm} onSubmit={review}>
      <label>
        <span>Devolutiva para o aluno</span>
        <textarea required value={feedback} rows={4} disabled={saving} onChange={(event) => {
          setFeedback(event.target.value);
          setError('');
        }} />
      </label>
      <p>O aluno poderá ler a devolutiva nesta avaliação depois de concluída.</p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="button primary" disabled={!text || saving}>
        {saving ? 'Concluindo…' : 'Concluir e enviar devolutiva'}
      </button>
    </form>
  );
}

const mapCircumferenceEntries = (circunferencias?: Circumferences) => {
  if (!circunferencias) return [];
  return Object.entries(circunferencias)
    .filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
    .map(([key, value]) => ({
      label: circumferenceLabels[key as keyof Circumferences] || key,
      value: Number(value),
    }));
};

const IconArrowLeft = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="student-icon">
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

export default function EvaluationDetailPage({ params }: { params: { id: string } }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, role, isLoading: authLoading } = useAuth();
  const { userId } = useUserScope();
  const isStudent = role === 'aluno';

  const evaluationId = exportedRouteId(pathname, '/evaluations', params.id);

  const typeParam = searchParams.get('type');
  const requestedType = isEvaluationType(typeParam) ? typeParam : null;
  const requestedUserId = searchParams.get('studentId') || searchParams.get('userId');
  const scopedUserId = role === 'admin' || role === 'personal' || role === 'professor'
    ? requestedUserId || userId
    : userId;
  const validScope = Boolean(user?.uid && scopedUserId && !scopedUserId.includes('/') && evaluationId && !evaluationId.includes('/'));
  const cacheScope = validScope
    ? JSON.stringify(['evaluation-detail', user?.uid, scopedUserId, requestedType, evaluationId])
    : '';
  const ownerUid = user?.uid || '';
  const sourceType = searchParams.get('origem');
  const historyType = isEvaluationType(sourceType) ? sourceType : null;
  const fromProgress = sourceType === 'progresso';
  const historyFilter = searchParams.get('tipo');
  const returnQuery = new URLSearchParams();
  if (validScope && !isStudent) returnQuery.set('studentId', scopedUserId);
  if (!fromProgress && !historyType && isEvaluationType(historyFilter)) returnQuery.set('tipo', historyFilter);
  const backPath = fromProgress ? '/progress' : `/evaluations${historyType ? `/${historyType}` : ''}`;
  const backUrl = backPath + (returnQuery.size ? `?${returnQuery}` : '');
  const backLabel = fromProgress ? 'Voltar ao progresso' : 'Voltar às avaliações';

  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((current) => current + 1);
  const current = result?.scope === cacheScope ? result : null;
  const cachedEvaluation = useMemo(() => {
    if (!ownerUid || !cacheScope) return null;
    return getCachedMemoryList<PhysicalEvaluation>(ownerUid, cacheScope)?.[0] ||
      (requestedType ? getCachedEvaluationFromHistory(ownerUid, scopedUserId, evaluationId, requestedType) : null);
  }, [cacheScope, ownerUid, requestedType, scopedUserId, evaluationId]);
  const evaluation = current ? current.evaluation : cachedEvaluation;
  const refreshing = current?.refreshing ?? true;
  const loading = refreshing && !evaluation;
  const error = current?.error || '';

  useEffect(() => {
    let active = true;
    let needsConnection = false;
    const load = async () => {
      if (authLoading) return;
      if (!cacheScope) {
        setResult({ scope: cacheScope, evaluation: null, refreshing: false, error: scopedUserId ? 'Avaliação não encontrada.' : 'Nenhum aluno selecionado.' });
        return;
      }

      const cached = getCachedMemoryList<PhysicalEvaluation>(ownerUid, cacheScope)?.[0] ||
        (requestedType ? getCachedEvaluationFromHistory(ownerUid, scopedUserId, evaluationId, requestedType) : null);
      setResult({ scope: cacheScope, evaluation: cached, refreshing: true, error: '' });

      if (!navigator.onLine) {
        needsConnection = true;
        setResult({ scope: cacheScope, evaluation: cached, refreshing: false, error: 'Sem conexão para atualizar esta avaliação.' });
        return;
      }

      const typesToTry = requestedType ? [requestedType] : evaluationTypes;
      let allNotFound = true;
      let accessDenied = false;

      for (const type of typesToTry) {
        const response = await fetchEvaluationById(evaluationId, type, scopedUserId, {
          allowLegacyLookup: !isStudent,
        });
        if (!active) return;
        if (response.data) {
          rememberMemoryList(ownerUid, cacheScope, [response.data]);
          setResult({ scope: cacheScope, evaluation: response.data, refreshing: false, error: '' });
          return;
        }
        allNotFound &&= response.code === 'not-found';
        const denied = response.code === 'permission-denied' || response.code === 'unauthenticated';
        accessDenied ||= denied;
        if (denied || response.code === 'not-found' && cached?.type === type) forgetEvaluationHistorySnapshot(ownerUid, scopedUserId, type);
        if (response.code === 'unavailable') {
          needsConnection = true;
          break;
        }
      }

      if (allNotFound || accessDenied) {
        forgetMemoryList(ownerUid, cacheScope);
      }
      setResult({
        scope: cacheScope, evaluation: allNotFound || accessDenied ? null : cached, refreshing: false,
        error: accessDenied ? 'Não foi possível consultar esta avaliação.' : allNotFound
          ? 'Avaliação não encontrada.' : 'Não foi possível atualizar esta avaliação.',
      });
    };

    void load();
    const reconnect = () => {
      if (needsConnection) setAttempt((current) => current + 1);
    };
    window.addEventListener('online', reconnect);
    return () => {
      active = false;
      window.removeEventListener('online', reconnect);
    };
  }, [attempt, authLoading, cacheScope, evaluationId, isStudent, ownerUid, requestedType, scopedUserId]);

  const typeLabel = evaluation ? getEvaluationTypeLabel(evaluation.type) : '';
  const statusLabel = evaluation ? getEvaluationStatusLabel(evaluation.status) : '';
  const statusColor = evaluation ? getEvaluationStatusColor(evaluation.status) : '#6b7280';
  const recordedPhysicalDate = evaluation?.type === 'fisica' ? (evaluation as PhysicalTestEvaluation).dataRegistrada : undefined;
  const evaluationDate = recordedPhysicalDate === null ? 'Data não registrada' : evaluation ? formatDate(evaluation.date) : '-';
  const updatedDate = evaluation ? formatDate(evaluation.updatedAt || (recordedPhysicalDate === null ? undefined : evaluation.createdAt)) : '-';

  const onlineData = evaluation?.type === 'online' ? (evaluation as OnlineEvaluation) : null;
  const posturalData = evaluation?.type === 'postural' ? (evaluation as PosturalEvaluation) : null;
  const personalizedData =
    evaluation?.type === 'personalizada' ? (evaluation as PersonalizedEvaluation) : null;
  const physicalData =
    evaluation?.type === 'fisica' ? (evaluation as PhysicalTestEvaluation) : null;
  const physicalComposition = physicalData?.composicaoCorporal;
  const physicalMetrics = physicalCompositionMetrics(physicalComposition, true);
  const physicalTests = (physicalData?.testes ?? []).filter((test) => test && typeof test.nome === 'string');
  const testNames = new Map(physicalTests.map((test) => [test.id, test]));
  const physicalResults = (physicalData?.resultados ?? []).filter((result) =>
    result && (typeof result.valor === 'string' || (typeof result.valor === 'number' && Number.isFinite(result.valor))));
  const reportedTests = new Set(physicalResults.map((result) => result.testId));
  const testsWithoutResult = physicalTests.filter((test) => !reportedTests.has(test.id));
  const physicalFolds = (Object.keys(skinfoldLabels) as (keyof typeof skinfoldLabels)[])
    .flatMap((key) => {
      const value = physicalComposition?.dobrasCutaneas?.[key];
      return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? [{ label: skinfoldLabels[key], value }] : [];
    });

  const onlineCirc = useMemo(
    () => mapCircumferenceEntries(onlineData?.circunferencias),
    [onlineData?.circunferencias]
  );
  const physicalCirc = useMemo(
    () => mapCircumferenceEntries(physicalData?.composicaoCorporal?.circunferencias),
    [physicalData?.composicaoCorporal?.circunferencias]
  );

  const personalizedAnswered = personalizedData
    ? personalizedData.respostas?.filter((item) => hasEvaluationAnswer(item.resposta)).length || 0
    : 0;
  const personalizedQuestions = personalizedData?.perguntas?.length || 0;
  const expired = Boolean(personalizedData?.prazoResposta && personalizedData.prazoResposta.getTime() <= Date.now());
  const confirmed = !refreshing && !error;
  const canAnswer = confirmed && isStudent && personalizedData && personalizedData.userId === user?.uid
    && personalizedQuestions > 0 && !expired && !personalizedData.respondeu
    && !['concluida', 'cancelada', 'nao_realizada'].includes(personalizedData.status);
  const canReview = confirmed && (role === 'personal' || role === 'professor' || role === 'admin') &&
    personalizedData && personalizedData.userId === scopedUserId && personalizedData.userId !== user?.uid &&
    personalizedData.respondeu && personalizedAnswered > 0 &&
    !['concluida', 'cancelada', 'nao_realizada'].includes(personalizedData.status);

  function rememberPersonalizedChanges(changes: Partial<PersonalizedEvaluation>) {
    if (!personalizedData || !user?.uid) return;
    const updated = { ...personalizedData, ...changes, updatedAt: new Date() };
    setResult({ scope: cacheScope, evaluation: updated, refreshing: false, error: '' });
    if (cacheScope) rememberMemoryList(user.uid, cacheScope, [updated]);
  }

  const photoCount = posturalData
    ? Object.values(posturalData.fotosPostura || {}).filter(Boolean).length
    : 0;

  const body = (
    <div className="student-eval-detail-content">
      <section className="student-section-card">
        <div className="student-eval-detail-section-header">
          <h3>Resumo</h3>
          <span
            className="student-eval-status"
            style={{ backgroundColor: `${statusColor}1F`, color: statusColor }}
          >
            {statusLabel}
          </span>
        </div>
        <div className="student-eval-detail-grid">
          <div className="student-eval-detail-metric">
            <span>Tipo</span>
            <strong>{typeLabel}</strong>
          </div>
          <div className="student-eval-detail-metric">
            <span>Data</span>
            <strong>{evaluationDate}</strong>
          </div>
          <div className="student-eval-detail-metric">
            <span>Atualizado</span>
            <strong>{updatedDate}</strong>
          </div>
        </div>
      </section>

      {onlineData && (
        <section className="student-section-card">
          <h3>Indicadores online</h3>
          <div className="student-eval-detail-grid">
            <div className="student-eval-detail-metric">
              <span>Peso</span>
              <strong>{formatMetric(onlineData.peso, 'kg')}</strong>
            </div>
            <div className="student-eval-detail-metric">
              <span>Altura</span>
              <strong>{formatMetric(onlineData.altura, 'cm')}</strong>
            </div>
            <div className="student-eval-detail-metric">
              <span>IMC</span>
              <strong>{formatMetric(onlineData.imc)}</strong>
            </div>
          </div>
          {onlineData.observacoes && (
            <p className="student-eval-detail-note">{onlineData.observacoes}</p>
          )}
          {onlineCirc.length > 0 && (
            <div className="student-eval-detail-tags">
              {onlineCirc.slice(0, 10).map((item) => (
                <span key={`online-${item.label}`} className="student-eval-detail-tag">
                  {item.label}: {formatMetric(item.value)}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {posturalData && (
        <section className="student-section-card">
          <h3>Análise postural</h3>
          <div className="student-eval-detail-grid">
            <div className="student-eval-detail-metric">
              <span>Fotos enviadas</span>
              <strong>{photoCount}</strong>
            </div>
            <div className="student-eval-detail-metric">
              <span>Recomendações</span>
              <strong>{posturalData.recomendacoes?.length || 0}</strong>
            </div>
          </div>
          {posturalData.analise?.observacoes && (
            <p className="student-eval-detail-note">{posturalData.analise.observacoes}</p>
          )}
          {!!posturalData.recomendacoes?.length && (
            <div className="student-eval-detail-tags">
              {posturalData.recomendacoes.slice(0, 8).map((item, index) => (
                <span key={`postural-${index}`} className="student-eval-detail-tag">
                  {item}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {personalizedData && (
        <section className="student-section-card">
          <h3>Avaliação personalizada</h3>
          <div className="student-eval-detail-grid">
            <div className="student-eval-detail-metric">
              <span>Perguntas</span>
              <strong>{personalizedQuestions}</strong>
            </div>
            <div className="student-eval-detail-metric">
              <span>Respondidas</span>
              <strong>
                {personalizedAnswered}/{personalizedQuestions}
              </strong>
            </div>
            <div className="student-eval-detail-metric">
              <span>Prazo</span>
              <strong>{personalizedData.prazoResposta ? formatDate(personalizedData.prazoResposta) : '-'}</strong>
            </div>
          </div>
          {personalizedData.resultado && (
            <p className="student-eval-detail-note">{personalizedData.resultado}</p>
          )}
          {isStudent && personalizedData.respondeu && personalizedData.status === 'em_andamento' && (
            <p className="student-eval-detail-note" role="status">Respostas enviadas ao personal.</p>
          )}
          {canAnswer ? (
            <PersonalizedAnswersForm key={cacheScope} evaluation={personalizedData} onSubmit={(answers) => rememberPersonalizedChanges({
              status: 'em_andamento', respostas: answers, respondeu: true, respondidoEm: new Date(),
            })} />
          ) : personalizedQuestions > 0 ? (
            <ol className="student-eval-questions">
              {personalizedData.perguntas.map((question) => {
                const answer = personalizedData.respostas?.find((item) => item.questionId === question.id);
                return (
                  <li key={question.id}>
                    <strong>{question.pergunta}</strong>
                    <p>{formatAnswer(answer?.resposta)}</p>
                  </li>
                );
              })}
            </ol>
          ) : <p className="student-eval-detail-note">Ainda não há perguntas nesta avaliação.</p>}
          {expired && !personalizedData.respondeu && (
              <p className="student-eval-detail-note">O prazo para responder foi encerrado.</p>
            )}
          {canReview && (
            <PersonalizedReviewForm key={cacheScope} evaluation={personalizedData} onReviewed={(feedback) => rememberPersonalizedChanges({
              status: 'concluida', devolutivaPersonal: feedback, confirmadoEm: new Date(),
            })} />
          )}
          {personalizedData.devolutivaPersonal && (
            <div className={mobileStyles.review}>
              <h4>Devolutiva da avaliação</h4>
              {personalizedData.confirmadoEm && <p className="subtle">{formatDate(personalizedData.confirmadoEm)}</p>}
              <p>{personalizedData.devolutivaPersonal}</p>
            </div>
          )}
          {!!personalizedData.recomendacoes?.length && (
            <div className="student-eval-detail-tags">
              {personalizedData.recomendacoes.slice(0, 8).map((item, index) => (
                <span key={`personalizada-${index}`} className="student-eval-detail-tag">
                  {item}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {physicalData && (
        <section className="student-section-card">
          <h3>Avaliação física</h3>
          {physicalComposition?.protocoloDobras && <p>{getSkinfoldProtocolLabel(physicalComposition.protocoloDobras)}</p>}
          <div className="student-eval-detail-grid">
            {physicalMetrics.map(({ label, text }) => (
              <div key={label} className="student-eval-detail-metric">
                <span>{label}</span>
                <strong>{text}</strong>
              </div>
            ))}
            {physicalData.idade && (
              <div className="student-eval-detail-metric"><span>Idade registrada</span><strong>{physicalData.idade} anos</strong></div>
            )}
            {physicalData.sexo && (
              <div className="student-eval-detail-metric"><span>Sexo registrado</span><strong>{physicalData.sexo === 'feminino' ? 'Feminino' : 'Masculino'}</strong></div>
            )}
          </div>
          {physicalCirc.length > 0 && (
            <div>
              <h4>Circunferências</h4>
              <div className="student-eval-detail-tags">
                {physicalCirc.map(({ label, value }) => (
                  <span key={label} className="student-eval-detail-tag">{label}: {formatMetric(value, 'cm')}</span>
                ))}
              </div>
            </div>
          )}
          {!!physicalFolds.length && (
            <div>
              <h4>Dobras medidas</h4>
              <div className="student-eval-detail-tags">
                {physicalFolds.map(({ label, value }) => (
                  <span key={label} className="student-eval-detail-tag">{label}: {formatMetric(value, 'mm')}</span>
                ))}
              </div>
            </div>
          )}
          {(physicalResults.length > 0 || testsWithoutResult.length > 0) && (
            <div>
              <h4>Testes físicos</h4>
              <ul className={mobileStyles.physicalTests}>
                {physicalResults.map((result, index) => {
                  const test = testNames.get(result.testId);
                  const value = typeof result.valor === 'number'
                    ? formatPhysicalMetric(result.valor, test?.unidade)
                    : result.valor;
                  return (
                    <li key={`resultado-${index}`}>
                      <strong>{test?.nome || 'Teste registrado'}</strong>
                      {test?.descricao && <span>{test.descricao}</span>}
                      <span>{value}</span>
                      {result.classificacao && <span>{result.classificacao}</span>}
                    </li>
                  );
                })}
                {testsWithoutResult.map((test, index) => (
                  <li key={`teste-${index}`}>
                    <strong>{test.nome}</strong>
                    {test.descricao && <span>{test.descricao}</span>}
                    <span>Sem resultado registrado</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {physicalData.resultado && (
            <div>
              <h4>Resultado</h4>
              <p className="student-eval-detail-note">{physicalData.resultado}</p>
            </div>
          )}
          {!!physicalData.recomendacoes?.length && (
            <div>
              <h4>Recomendações</h4>
              <div className="student-eval-detail-tags">
                {physicalData.recomendacoes.map((item, index) => (
                  <span key={`fisica-recomendacao-${index}`} className="student-eval-detail-tag">
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );

  const updateNotice = error && (
    <div className="card" role="status">
      <p className="subtle">{evaluation ? `${error} Mostrando a última versão disponível.` : error}</p>
      <button type="button" className="button secondary" onClick={retry}>Tentar novamente</button>
    </div>
  );

  if (authLoading) {
    return (
      <PageShell title="Avaliação" description="Carregando seu perfil de acesso.">
        <p className="subtle" role="status" aria-live="polite">Carregando perfil…</p>
      </PageShell>
    );
  }

  if (isStudent) {
    return (
      <section className={`student-evaluation-detail ${mobileStyles.evaluationContent}`}>
        <header className="student-eval-detail-header">
          <Link href={backUrl} className="student-workout-back" aria-label={backLabel}>
            <IconArrowLeft />
          </Link>
          <div className="student-eval-detail-title">
            <p>Avaliações</p>
            <h1>{evaluation ? `Avaliação ${typeLabel}` : 'Avaliação'}</h1>
            {evaluation && <span>{evaluationDate}</span>}
          </div>
        </header>

        {updateNotice}
        {loading ? (
          <div className="student-loading">
            <p className="student-home-kicker">Carregando avaliação</p>
            <p className="student-home-sub">Buscando detalhes completos.</p>
          </div>
        ) : !evaluation ? (
          <div className="student-empty-state">
            <Link href={backUrl} className="student-inline-button">
              {backLabel}
            </Link>
          </div>
        ) : (
          body
        )}
      </section>
    );
  }

  return (
    <PageShell
      title={loading ? 'Avaliação' : evaluation ? `Avaliação ${typeLabel}` : 'Avaliação'}
      description="Detalhes da avaliação e indicadores do aluno."
      breadcrumbs={[{ label: fromProgress ? 'Progresso' : 'Avaliações', href: backUrl }]}
    >
      {updateNotice}
      {loading ? (
        <p className="subtle">Carregando avaliação…</p>
      ) : evaluation ? body : null}
    </PageShell>
  );
}
