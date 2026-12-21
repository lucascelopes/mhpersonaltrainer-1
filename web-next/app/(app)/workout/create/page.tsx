'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { useUserScope } from '@/lib/firestoreHooks';
import { confirmLinkedStudent } from '@/lib/services/firestoreService';
import { usePersonalStudentRoster } from '@/lib/hooks/usePersonalStudentOptions';
import { createUserWorkout, createWorkout } from '@/lib/services/workouts';
import WorkoutComposer from '@/components/workout/WorkoutComposer';
import { workoutTemplates, type WorkoutExerciseDraft, type WorkoutTemplate } from '@/lib/workoutTemplates';

const weekOptions = [
  { id: 'seg', label: 'Seg', value: 'Seg' },
  { id: 'ter', label: 'Ter', value: 'Ter' },
  { id: 'qua', label: 'Qua', value: 'Qua' },
  { id: 'qui', label: 'Qui', value: 'Qui' },
  { id: 'sex', label: 'Sex', value: 'Sex' },
  { id: 'sab', label: 'Sáb', value: 'Sab' },
  { id: 'dom', label: 'Dom', value: 'Dom' },
];

export default function WorkoutCreatePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, role } = useAuth();
  const { userId: scopedUserId } = useUserScope();
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const roster = usePersonalStudentRoster(isPersonal ? user?.uid || '' : '', true);
  const visibleStudents = roster.students;
  const savingWorkout = useRef(false);
  const [initialTemplate] = useState(() => workoutTemplates.find((template) => template.id === searchParams.get('modelo')));
  const [nome, setNome] = useState(initialTemplate?.nome ?? '');
  const [objetivo, setObjetivo] = useState(initialTemplate?.objetivo ?? '');
  const [duracao, setDuracao] = useState(initialTemplate?.duracao ?? '');
  const [dias, setDias] = useState<string[]>(() => initialTemplate?.dias.map((day) => day === 'Sáb' ? 'Sab' : day) ?? []);
  const [selectedExercises, setSelectedExercises] = useState<WorkoutExerciseDraft[]>(initialTemplate?.exercises ?? []);
  const [scope, setScope] = useState<'user' | 'public'>('user');
  const [pickedStudentId, setPickedStudentId] = useState<string | null>(null);
  const [targetUserId, setTargetUserId] = useState(() => searchParams.get('studentId') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const selectedStudentId = pickedStudentId ?? searchParams.get('studentId') ?? '';

  const toggleDay = (id: string) => {
    setDias((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  useEffect(() => {
    if (!isAdmin) return;
    if (!targetUserId && scopedUserId) {
      setTargetUserId(scopedUserId);
    }
  }, [isAdmin, scopedUserId, targetUserId]);

  const selectedStudent = visibleStudents.find((aluno) => aluno.id === selectedStudentId);
  const requiresStudent = scope === 'user' && isPersonal;
  const missingStudent = requiresStudent && !selectedStudent;
  const missingAdminTarget = scope === 'user' && isAdmin && !targetUserId.trim();
  const submitDisabled = loading || missingStudent || missingAdminTarget;

  const applyTemplate = (template: WorkoutTemplate) => {
    setNome(template.nome);
    setObjetivo(template.objetivo);
    setDuracao(template.duracao);
    setDias(template.dias.map((day) => day === 'Sáb' ? 'Sab' : day));
    setSelectedExercises((current) => {
      const existingNames = new Set(current.map((exercise) =>
        exercise.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
      ));
      const additions = template.exercises.filter((exercise) =>
        !existingNames.has(exercise.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim())
      );
      return [...current, ...additions];
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (savingWorkout.current) return;
    if (!user?.uid) {
      setError('Usuário não autenticado.');
      return;
    }
    if (!nome) {
      setError('Informe o nome do treino.');
      return;
    }
    if (requiresStudent && !selectedStudent) {
      setError('Selecione um aluno para vincular o treino.');
      return;
    }
    if (scope === 'user' && isAdmin && !targetUserId.trim()) {
      setError('Informe o UID do usuário para vincular o treino.');
      return;
    }
    savingWorkout.current = true;
    setLoading(true);
    setError('');

    try {
      const seriesValues = selectedExercises.map((exercise) => {
        const count = Math.min(30, Math.max(1, Number.parseInt(exercise.sets, 10) || 1));
        return exercise.seriesValues || Array.from({ length: count }, () => ({
          reps: exercise.reps,
          load: exercise.load,
          interval: exercise.interval,
        }));
      });
      if (scope === 'public') {
        const result = await createWorkout({
          nomeDoTreino: nome,
          uid: user.uid,
          uidTreinos: user.uid,
          colecao: objetivo || 'geral',
          objetivo,
          duracao,
          diasDaSemana: dias,
          treino: selectedExercises.map((exercise) => exercise.name),
          seriesValues,
          seriesRep: selectedExercises.map((exercise) => exercise.sets),
          repeticoes: selectedExercises.map((exercise) => exercise.reps),
          carga: selectedExercises.map((exercise) => exercise.load),
          intervalo: selectedExercises.map((exercise) => exercise.interval),
          videoUrls: selectedExercises.map((exercise) => exercise.videoUrl),
          fotoUrls: selectedExercises.map((exercise) => exercise.photoUrl),
          exercicios: selectedExercises.map((exercise) => ({
            exerciseId: exercise.id,
            nome: exercise.name,
            series: exercise.sets,
            repeticoes: exercise.reps,
            carga: exercise.load,
            intervalo: exercise.interval,
            videoUrl: exercise.videoUrl,
          })),
        } as any);
        if (result.error || !result.data) {
          throw new Error(result.error || 'Erro ao criar treino.');
        }
        router.replace(`/workout/${result.data.id}`);
        return;
      }

      if (requiresStudent) {
        const confirmed = await confirmLinkedStudent(user.uid, selectedStudentId).catch((error) => {
          if (error?.code === 'permission-denied') return null;
          throw new Error('Não foi possível confirmar o vínculo agora. O treino foi mantido para outra tentativa.');
        });
        if (!confirmed) {
          roster.retry();
          throw new Error('O vínculo com este aluno não pôde ser confirmado. Selecione outro aluno.');
        }
      }
      const targetId = isPersonal ? selectedStudentId : isAdmin ? targetUserId.trim() : user.uid;
      const result = await createUserWorkout(targetId, {
        nomeDoTreino: nome,
        obsInstrucao: objetivo,
        treino: selectedExercises.map((exercise) => exercise.name),
        seriesRep: selectedExercises.map((exercise) => exercise.sets),
        repeticoes: selectedExercises.map((exercise) => exercise.reps),
        carga: selectedExercises.map((exercise) => exercise.load),
        intervalo: selectedExercises.map((exercise) => exercise.interval),
        seriesValues,
        videoUrls: selectedExercises.map((exercise) => exercise.videoUrl),
        fotoUrls: selectedExercises.map((exercise) => exercise.photoUrl),
        duracao,
        diasDaSemana: dias,
        arquivos: false,
      });
      if (result.error || !result.data) {
        throw new Error(result.error || 'Erro ao criar treino.');
      }
      router.replace(`/workout/${result.data.id}?studentId=${encodeURIComponent(targetId)}`);
    } catch (err: any) {
      setError(err.message || 'Erro ao salvar treino.');
    } finally {
      savingWorkout.current = false;
      setLoading(false);
    }
  };

  return (
    <PageShell
      title="Criar treino"
      description={isPersonal ? 'Monte uma rotina e salve no perfil do aluno.' : isAdmin ? 'Monte uma rotina para um usuário ou uma base geral.' : 'Monte uma rotina para acompanhar seus exercícios.'}
      breadcrumbs={[{ label: 'Treinos', href: '/workouts' }]}
    >
      <div className="workout-create">
        {initialTemplate && <p className="subtle">Base carregada: {initialTemplate.title}. Revise o treino antes de salvar.</p>}
        <div className="workout-create-flow" aria-label="Etapas para criar o treino">
          <span><b>1</b> Defina o destino</span>
          <span><b>2</b> Escolha os exercícios</span>
          <span><b>3</b> Revise e salve</span>
        </div>
        <div className="workout-create-grid">
          <div className="card workout-create-form-card">
            <div className="workout-create-header">
              <div>
                <h3>1. Destino e informações</h3>
                <p className="subtle">Escolha onde o treino será salvo e dê um nome fácil de reconhecer.</p>
              </div>
              <span className="pill">Novo treino</span>
            </div>
            <form id="workout-create-form" className="workout-create-form" onSubmit={handleSubmit}>
              {(isPersonal || isAdmin) && (
                <fieldset className="workout-create-destination">
                  <legend>Onde salvar o treino?</legend>
                  <label className={scope === 'user' ? 'is-selected' : ''}>
                    <input type="radio" name="workout-destination" value="user" checked={scope === 'user'} onChange={() => setScope('user')} />
                    <span><strong>{isPersonal ? 'Para um aluno' : 'Para um usuário'}</strong><small>{isPersonal ? 'Aparece no perfil do aluno escolhido.' : 'Fica vinculado ao usuário informado.'}</small></span>
                  </label>
                  <label className={scope === 'public' ? 'is-selected' : ''}>
                    <input type="radio" name="workout-destination" value="public" checked={scope === 'public'} onChange={() => setScope('public')} />
                    <span><strong>Treino geral</strong><small>Salva uma rotina base sem aluno específico.</small></span>
                  </label>
                </fieldset>
              )}
              {isPersonal && scope === 'user' && (
                <div className="workout-create-label">
                  <label htmlFor="workout-create-student">Aluno</label>
                  <select
                    id="workout-create-student"
                    className="workout-create-input"
                    value={selectedStudent?.id || ''}
                    onChange={(event) => setPickedStudentId(event.target.value)}
                    disabled={loading || !visibleStudents.length}
                    aria-busy={roster.loading && !visibleStudents.length}
                  >
                    <option value="">Selecione um aluno</option>
                    {visibleStudents.map((aluno) => (
                      <option key={aluno.id} value={aluno.id}>{aluno.nome}</option>
                    ))}
                  </select>
                  {roster.hasUnconfirmedLinks && <p className="subtle">Cadastros com vínculo antigo precisam confirmar o vínculo para receber treinos.</p>}
                  {roster.error && (
                    <div className="workout-create-empty">
                      <p className="subtle" role="status">{roster.error}</p>
                      <button type="button" className="button secondary" onClick={roster.retry}>
                        Tentar novamente
                      </button>
                    </div>
                  )}
                  {roster.loading && !visibleStudents.length && <p className="subtle" role="status">Buscando alunos…</p>}
                  {!roster.loading && !roster.error && visibleStudents.length === 0 && (
                    <div className="workout-create-empty">
                      <p className="subtle">Nenhum aluno conectado.</p>
                      <Link href="/students" className="students-action">
                        Gerar link de convite
                      </Link>
                    </div>
                  )}
                </div>
              )}
              {isAdmin && scope === 'user' && (
                <label className="workout-create-label">
                  UID do usuário
                  <input
                    type="text"
                    value={targetUserId}
                    onChange={(event) => setTargetUserId(event.target.value)}
                    placeholder="UID do usuário"
                    className="workout-create-input"
                  />
                  <span className="workout-create-helper">
                    Use a lista em <Link href="/admin/users">Usuários</Link> para copiar o UID.
                  </span>
                </label>
              )}
              <label className="workout-create-label">
                Nome do treino
                <input
                  type="text"
                  value={nome}
                  onChange={(event) => setNome(event.target.value)}
                  placeholder="Treino A - Superior"
                  className="workout-create-input"
                />
              </label>
              <label className="workout-create-label">
                Objetivo
                <input
                  type="text"
                  value={objetivo}
                  onChange={(event) => setObjetivo(event.target.value)}
                  placeholder="Hipertrofia, condicionamento..."
                  className="workout-create-input"
                />
              </label>
              <label className="workout-create-label">
                Duração estimada
                <input
                  type="text"
                  value={duracao}
                  onChange={(event) => setDuracao(event.target.value)}
                  placeholder="50 min"
                  className="workout-create-input"
                />
              </label>
              <label className="workout-create-label">
                Dias sugeridos
                <div className="workout-create-days">
                  {weekOptions.map((day) => (
                    <button
                      key={day.id}
                      type="button"
                      className={`workout-create-day ${dias.includes(day.value) ? 'is-active' : ''}`}
                      onClick={() => toggleDay(day.value)}
                      aria-pressed={dias.includes(day.value)}
                    >
                      {day.label}
                    </button>
                  ))}
                </div>
              </label>
            </form>
          </div>

          <div className="workout-create-side">
            <div className="card workout-create-preview">
              <div className="workout-create-header">
                <div>
                  <h3>Resumo do treino</h3>
                  <p className="subtle">
                    {isPersonal
                      ? 'Confira o que será salvo no perfil do aluno.'
                      : isAdmin
                        ? 'Prévia do treino vinculado ao usuário.'
                        : 'Prévia da rotina que ficará na sua lista.'}
                  </p>
                </div>
                <span className="pill">Ao vivo</span>
              </div>
              <div className="workout-create-summary">
                <div>
                    <span>{isPersonal ? 'Aluno' : isAdmin ? 'Usuário' : 'Destino'}</span>
                  <strong>
                    {scope === 'public'
                      ? 'Treino geral'
                      : isPersonal
                      ? selectedStudent?.nome || 'Selecione um aluno'
                      : isAdmin
                      ? targetUserId || 'Informe o UID'
                      : 'Você'}
                  </strong>
                </div>
                <div>
                  <span>Nome</span>
                  <strong>{nome || 'Treino sem título'}</strong>
                </div>
                <div>
                  <span>Objetivo</span>
                  <strong>{objetivo || 'Defina o objetivo principal'}</strong>
                </div>
                <div>
                  <span>Duração</span>
                  <strong>{duracao || 'Tempo livre'}</strong>
                </div>
                <div>
                  <span>Exercícios</span>
                  <strong>{selectedExercises.length}</strong>
                </div>
              </div>
              <div className="workout-create-badges">
                {dias.length ? (
                  dias.map((dia) => (
                    <span key={dia} className="workout-create-badge">
                      {weekOptions.find((option) => option.value === dia)?.label || dia}
                    </span>
                  ))
                ) : (
                  <span className="subtle">Nenhum dia selecionado.</span>
                )}
              </div>
            </div>

          </div>
        </div>

        <div className="workout-create-step-heading">
          <div><h3>2. Escolha os exercícios</h3><p>Adicione exercícios da biblioteca ou comece por um modelo. Depois ajuste séries e repetições.</p></div>
          <span>{selectedExercises.length} {selectedExercises.length === 1 ? 'exercício' : 'exercícios'}</span>
        </div>
        <div className="workout-create-composer">
          <WorkoutComposer
            selectedExercises={selectedExercises}
            onExercisesChange={setSelectedExercises}
            onApplyTemplate={applyTemplate}
            initialTemplateId={initialTemplate?.id}
          />
        </div>
        <div className="card workout-create-finish">
          <div>
            <h3>3. Revise e salve</h3>
            <p className="subtle">
              {scope === 'public' ? 'Este treino será salvo como rotina geral.' : isPersonal ? `Este treino será salvo para ${selectedStudent?.nome || 'o aluno selecionado'}.` : isAdmin ? 'Este treino será salvo para o usuário informado.' : 'Este treino será salvo na sua lista.'}
            </p>
            <p className="workout-create-finish-summary">{nome.trim() || 'Dê um nome ao treino'} · {selectedExercises.length} {selectedExercises.length === 1 ? 'exercício' : 'exercícios'}</p>
          </div>
          {error && <p className="workout-create-error" role="alert">{error}</p>}
          {missingStudent && (
            <p id="workout-create-submit-hint" className="workout-create-helper" role="status">
              {roster.error && !visibleStudents.length
                ? 'Tente atualizar a lista de alunos ou escolha “Treino geral”.'
                : roster.loading && !visibleStudents.length
                ? 'Aguarde a lista de alunos ou escolha “Treino geral”.'
                : visibleStudents.length === 0
                ? 'Conecte um aluno pelo convite ou escolha “Treino geral”.'
                : 'Selecione um aluno acima ou escolha “Treino geral”.'}
            </p>
          )}
          <div className="workout-create-actions">
            <button className="button" type="submit" form="workout-create-form" disabled={submitDisabled} aria-describedby={missingStudent ? 'workout-create-submit-hint' : undefined}>
              {loading ? 'Salvando...' : scope === 'public' ? 'Salvar treino geral' : isPersonal ? 'Salvar para o aluno' : 'Salvar treino'}
            </button>
            <Link className="button secondary" href="/ai/assistant">Abrir assistente</Link>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
