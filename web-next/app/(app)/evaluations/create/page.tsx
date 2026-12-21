'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { doc, getDocFromServer } from 'firebase/firestore';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { useUserScope } from '@/lib/firestoreHooks';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { createOnlineEvaluation, createPersonalizedEvaluation, createPhysicalTestEvaluation, createPosturalEvaluation } from '@/lib/services/evaluations';
import { firestoreService } from '@/lib/services/firestoreService';
import type { EvaluationQuestion } from '@/lib/types/evaluation';
import styles from './page.module.css';

const evaluationTypes = [
  { value: 'postural', label: 'Postural' },
  { value: 'fisica', label: 'Física' },
  { value: 'personalizada', label: 'Personalizada' },
  { value: 'online', label: 'Online' },
] as const;
type CreateType = (typeof evaluationTypes)[number]['value'];

const onlineFields = [
  { key: 'peso', label: 'Peso (kg)' },
  { key: 'altura', label: 'Altura (cm)' },
  { key: 'torax', label: 'Tórax (cm)' },
  { key: 'cintura', label: 'Cintura (cm)' },
  { key: 'quadril', label: 'Quadril (cm)' },
] as const;
type OnlineField = (typeof onlineFields)[number]['key'];
type QuestionDraft = Omit<EvaluationQuestion, 'opcoes'> & { optionsText: string };
const blankQuestion = (id: number): QuestionDraft => ({
  id: String(id), pergunta: '', tipo: 'texto', obrigatoria: true, optionsText: '',
});

export default function EvaluationCreatePage() {
  const { user, role } = useAuth();
  if (user && (role === 'personal' || role === 'professor' || role === 'admin')) {
    return <EvaluationForm key={user.uid} actorId={user.uid} isAdmin={role === 'admin'} />;
  }
  return (
    <PageShell title="Nova avaliação" breadcrumbs={[{ label: 'Avaliações', href: '/evaluations' }]}>
      <div className="card">
        <p>A criação de avaliações está disponível para o personal e o administrador.</p>
        <Link href="/evaluations" className="button secondary">Voltar para avaliações</Link>
      </div>
    </PageShell>
  );
}

const isEnabled = (value: unknown) => value === true || value === 'true' || value === 1;

function EvaluationForm({ actorId, isAdmin }: { actorId: string; isAdmin: boolean }) {
  const searchParams = useSearchParams();
  const { userId: adminScope } = useUserScope();
  const roster = usePersonalStudentRoster(isAdmin ? '' : actorId, true);
  const [pickedStudent, setPickedStudent] = useState<string | null>(null);
  const requestedStudent = pickedStudent ?? searchParams.get('studentId') ?? (isAdmin ? adminScope : '');
  const selectedStudent = roster.students.find((student) => student.id === requestedStudent);
  const targetId = isAdmin ? requestedStudent.trim() : selectedStudent?.id ?? '';
  const [type, setType] = useState<CreateType>(() =>
    evaluationTypes.find((option) => option.value === searchParams.get('type'))?.value ?? 'postural'
  );
  const [measurements, setMeasurements] = useState<Partial<Record<OnlineField, string>>>({});
  const [recommendations, setRecommendations] = useState('');
  const [notes, setNotes] = useState('');
  const [deadline, setDeadline] = useState('');
  const [questions, setQuestions] = useState<QuestionDraft[]>(() => [blankQuestion(1)]);
  const nextQuestionId = useRef(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ id: string; studentId: string; name: string; type: CreateType } | null>(null);
  const pending = useRef(false);
  const historyUrl = (id: string) => id ? '/evaluations?studentId=' + encodeURIComponent(id) : '/evaluations';

  function updateQuestion(id: string, changes: Partial<QuestionDraft>) {
    setQuestions((current) => current.map((question) => question.id === id ? { ...question, ...changes } : question));
    setError('');
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current || !targetId) return;
    if (targetId.includes('/') || targetId === actorId) {
      setError('Selecione um aluno válido.');
      return;
    }
    const preparedQuestions: EvaluationQuestion[] = questions.map(({ optionsText, ...question }) => ({
      ...question,
      pergunta: question.pergunta.trim(),
      opcoes: question.tipo === 'multipla_escolha'
        ? [...new Set(optionsText.split(/\r?\n/).map((option) => option.trim()).filter(Boolean))]
        : [],
    }));
    const deadlineDate = deadline ? new Date(deadline + 'T23:59:59.999') : null;
    if (type === 'personalizada' && preparedQuestions.some((question) => !question.pergunta || (question.tipo === 'multipla_escolha' && (question.opcoes?.length || 0) < 2))) {
      setError('Escreva todas as perguntas e informe pelo menos duas opções diferentes nas de escolha única.');
      return;
    }
    if (type === 'personalizada' && deadlineDate && (!Number.isFinite(deadlineDate.getTime()) || deadlineDate.getTime() <= Date.now())) {
      setError('Informe uma data de prazo que ainda não tenha terminado.');
      return;
    }

    const measure = (key: OnlineField) => measurements[key] ? Number(measurements[key]) : undefined;
    if (type === 'online') {
      const values = onlineFields.map(({ key }) => measure(key)).filter((value) => value !== undefined);
      if (values.some((value) => !Number.isFinite(value) || value <= 0)) {
        setError('Preencha as medidas com valores maiores que zero.');
        return;
      }
      if (!values.length && !notes.trim()) {
        setError('Informe pelo menos uma medida ou uma observação.');
        return;
      }
    }

    pending.current = true;
    setSaving(true);
    setError('');
    setSaved(null);
    try {
      let name: string;
      if (isAdmin) {
        const snapshot = await getDocFromServer(doc(db, 'users', targetId));
        const account = snapshot.data();
        if (!account || [account.admin, account.professorAccount, account.academyAccount].some(isEnabled)) {
          setError('Esse UID não pertence a um aluno. Confira o cadastro em Admin → Alunos.');
          return;
        }
        name = account.displayName || account.display_name || 'Aluno';
      } else {
        const currentRoster = await firestoreService.getAlunosDoPersonal(actorId, { throwOnError: true });
        const student = currentRoster.find((item) => item.id === targetId && item.vinculoDireto === true);
        if (!student) {
          setError('Esse aluno não está mais vinculado à sua conta. Atualize a lista para escolher outro aluno.');
          roster.retry();
          return;
        }
        name = student.nome;
      }

      const base = {
        userId: targetId,
        personalId: isAdmin ? undefined : actorId,
        date: new Date(),
        status: 'pendente' as const,
      };
      const text = notes.trim();
      let result;
      switch (type) {
        case 'online': {
          result = await createOnlineEvaluation({
            ...base,
            type,
            status: 'concluida',
            peso: measure('peso'),
            altura: measure('altura'),
            circunferencias: { torax: measure('torax'), cintura: measure('cintura'), quadril: measure('quadril') },
            observacoes: text,
          });
          break;
        }
        case 'postural':
          result = await createPosturalEvaluation({
            ...base,
            type,
            fotosPostura: {},
            analise: { observacoes: text },
            recomendacoes: recommendations.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
          });
          break;
        case 'fisica':
          result = await createPhysicalTestEvaluation({ ...base, type, testes: [], resultado: text });
          break;
        case 'personalizada':
          result = await createPersonalizedEvaluation({ ...base, type, perguntas: preparedQuestions, prazoResposta: deadlineDate, resultado: text });
          break;
      }
      if (result.error || !result.data) {
        setError('Não foi possível criar a avaliação. Os dados do formulário foram mantidos.');
        return;
      }
      setSaved({ id: result.data.id, studentId: targetId, name, type });
    } catch {
      setError('Não foi possível confirmar o aluno ou salvar a avaliação. Tente novamente.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <PageShell
      title="Nova avaliação"
      description="Registre uma avaliação no perfil do aluno."
      breadcrumbs={[{ label: 'Avaliações', href: historyUrl(targetId) }]}
    >
      <div className={styles.layout}>
        <form className={'card ' + styles.form} onSubmit={handleSubmit}>
          {isAdmin ? (
            <label>
              UID do aluno
              <input required value={requestedStudent} onChange={(event) => setPickedStudent(event.target.value)} disabled={saving} />
            </label>
          ) : (
            <div className={styles.student}>
              <label>
                Aluno
                <select
                  required
                  value={selectedStudent?.id || ''}
                  onChange={(event) => setPickedStudent(event.target.value)}
                  disabled={saving || !roster.students.length}
                >
                  <option value="">Selecione um aluno</option>
                  {roster.students.map((student) => (
                    <option key={student.id} value={student.id}>{student.nome}{student.email ? ' · ' + student.email : ''}</option>
                  ))}
                </select>
              </label>
              {roster.loading && !roster.students.length && <p role="status">Buscando alunos…</p>}
              {roster.error && (
                <div>
                  <p role="status">{roster.error}</p>
                  <button type="button" className="button secondary" onClick={roster.retry}>Atualizar lista</button>
                </div>
              )}
              {roster.hasUnconfirmedLinks && <p>Cadastros com vínculo antigo precisam confirmar o vínculo para receber avaliações.</p>}
              {!roster.loading && !roster.error && !roster.students.length && (
                <p>Nenhum aluno vinculado. <Link href="/students">Abrir lista de alunos</Link></p>
              )}
            </div>
          )}
          <label>
            Tipo de avaliação
            <select value={type} onChange={(event) => setType(event.target.value as CreateType)} disabled={saving}>
              {evaluationTypes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {type === 'fisica' && (
            <Link className="button secondary" href={'/evaluations/fisica' + (!isAdmin && targetId ? '?studentId=' + encodeURIComponent(targetId) : '')}>
              Calcular composição corporal
            </Link>
          )}
          {type === 'personalizada' && (
            <fieldset className={styles.questions} disabled={saving}>
              <legend>Perguntas para o aluno</legend>
              <label>Data limite para responder
                <input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
              </label>
              {questions.map((question, index) => (
                <fieldset key={question.id} className={styles.question}>
                  <legend>Pergunta {index + 1}</legend>
                  <label>Enunciado
                    <textarea required rows={2} value={question.pergunta} onChange={(event) => updateQuestion(question.id, { pergunta: event.target.value })} />
                  </label>
                  <label>Tipo de resposta
                    <select value={question.tipo} onChange={(event) => updateQuestion(question.id, { tipo: event.target.value as EvaluationQuestion['tipo'] })}>
                      <option value="texto">Texto</option>
                      <option value="sim_nao">Sim ou não</option>
                      <option value="escala">Número</option>
                      <option value="multipla_escolha">Escolha única</option>
                    </select>
                  </label>
                  {question.tipo === 'multipla_escolha' && (
                    <label>Opções, uma por linha
                      <textarea rows={3} required value={question.optionsText} onChange={(event) => updateQuestion(question.id, { optionsText: event.target.value })} />
                    </label>
                  )}
                  <label className={styles.checkbox}>
                    <input type="checkbox" checked={question.obrigatoria} onChange={(event) => updateQuestion(question.id, { obrigatoria: event.target.checked })} />
                    Resposta obrigatória
                  </label>
                  {questions.length > 1 && <button type="button" className="button secondary" onClick={() => setQuestions((current) => current.filter((item) => item.id !== question.id))}>Remover pergunta</button>}
                </fieldset>
              ))}
              <button type="button" className="button secondary" onClick={() => {
                const question = blankQuestion(nextQuestionId.current++);
                setQuestions((current) => [...current, question]);
              }}>Adicionar pergunta</button>
            </fieldset>
          )}
          {type === 'online' && (
            <fieldset className={styles.questions} disabled={saving}>
              <legend>Medidas registradas</legend>
              {onlineFields.map(({ key, label }) => (
                <label key={key}>{label}
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    inputMode="decimal"
                    value={measurements[key] ?? ''}
                    onChange={(event) => setMeasurements((current) => ({ ...current, [key]: event.target.value }))}
                  />
                </label>
              ))}
            </fieldset>
          )}
          {type === 'postural' && (
            <label>Recomendações, uma por linha
              <textarea rows={3} value={recommendations} onChange={(event) => setRecommendations(event.target.value)} disabled={saving} />
            </label>
          )}
          <label>
            Observações
            <textarea rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={saving} />
          </label>
          {error && <p role="alert">{error}</p>}
          {saved ? (
            <div className={styles.student}>
              <p role="status">Avaliação criada para {saved.name}.</p>
              <div className={styles.actions}>
                <Link className="button" href={'/evaluations/' + encodeURIComponent(saved.id) + '?type=' + saved.type + '&studentId=' + encodeURIComponent(saved.studentId)}>
                  Abrir avaliação
                </Link>
                <Link className="button secondary" href={historyUrl(saved.studentId)}>Ver histórico</Link>
                <button type="button" className="button secondary" onClick={() => {
                  setNotes('');
                  setRecommendations('');
                  setMeasurements({});
                  setDeadline('');
                  setQuestions([blankQuestion(nextQuestionId.current++)]);
                  setSaved(null);
                }}>Criar outra</button>
              </div>
            </div>
          ) : (
            <button className="button" type="submit" disabled={saving || !targetId}>
              {saving ? 'Salvando…' : 'Criar avaliação'}
            </button>
          )}
        </form>
      </div>
    </PageShell>
  );
}
