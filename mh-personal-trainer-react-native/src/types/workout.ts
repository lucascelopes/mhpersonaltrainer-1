export interface Exercise {
  id: string;
  nomeDoTreino: string;
  colecao: string;
  videoUrl?: string;
  videoUrl1080?: string;
  videoUrl720?: string;
  fotoDoTreino?: string;
  gifUrl?: string;
  seriesRep?: number;
  carga?: number;
  intervalo?: number;
  adicionados?: number;
}

export interface Workout {
  id: string;
  nomeDoTreino: string;
  uid: string;
  uidTreinos: string;
  colecao?: string;
  videoUrl?: string;
  exercicios?: WorkoutExercise[];
  createdAt?: Date;
  updatedAt?: Date;
}

export type WorkoutMetricValue = number | string;

export interface WorkoutSetDetail {
  repeticoes: WorkoutMetricValue;
  carga?: WorkoutMetricValue;
  intervalo?: WorkoutMetricValue;
}

export interface UserWorkout {
  id: string;
  nomeDoTreino: string;
  obsInstrucao?: string;
  duracao?: string;
  treino: string[];
  seriesRep?: WorkoutMetricValue[];
  repeticoes?: WorkoutMetricValue[];
  carga?: WorkoutMetricValue[];
  intervalo?: WorkoutMetricValue[];
  exerciseConfigs?: WorkoutExercise[];
  personalId?: string;
  lastSessionAt?: Date;
  lastSessionStatus?: 'completed' | 'not_completed' | 'partial';
  lastSessionRemainingExercises?: number;
  lastSessionSkippedExercisesCount?: number;
  lastSessionSkippedExerciseIds?: string[];
  videoUrls?: string[];
  arquivos?: boolean;
  diasDaSemana?: string[];
  lastCompletedAt?: Date;
  data?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AerobicWorkout {
  id: string;
  treino?: string;
  treinos?: string[];
  items?: AerobicWorkoutItem[];
  aquecimento?: string;
  voltaacalma?: string;
  observacoes?: string;
  personalId?: string;
  data?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AerobicWorkoutItem {
  nome: string;
  duracaoMin?: number;
  intensidade?: string;
  series?: number;
  repeticoes?: number;
  carga?: number;
}

export interface WorkoutExercise {
  exerciseId: string;
  nome: string;
  series: WorkoutMetricValue;
  repeticoes: WorkoutMetricValue;
  carga?: WorkoutMetricValue;
  intervalo?: WorkoutMetricValue;
  observacao?: string;
  videoUrl?: string;
  gifUrl?: string;
  mediaType?: 'video' | 'gif';
  extraFields?: WorkoutExerciseExtraField[];
  seriesDetalhes?: WorkoutSetDetail[];
  personalId?: string;
  skipped?: boolean;
}

export interface WorkoutExerciseExtraField {
  key: string;
  label: string;
  value: WorkoutMetricValue;
  unit: string;
}

export interface WorkoutRoutine {
  id: string;
  nome: string;
  descricao?: string;
  objetivo?: string;
  diasDaSemana: string[];
  treinos: Workout[];
  userId: string;
  personalId?: string;
  ativo: boolean;
  createdAt: Date;
  updatedAt?: Date;
}

export interface AIGeneratedWorkout {
  id: string;
  nomeDaRotina: string;
  objetivoDaRotina: string;
  treino: string[];
  daRotina: boolean;
  createdAt: Date;
  userId: string;
}

export interface SeriesRep {
  series: WorkoutMetricValue;
  repeticoes: string;
  carga?: WorkoutMetricValue;
  descanso?: WorkoutMetricValue;
}

export interface WorkoutProgress {
  id: string;
  workoutId: string;
  date: Date;
  completed: boolean;
  exercises: ExerciseProgress[];
  duration?: number;
  notes?: string;
}

export interface ExerciseProgress {
  exerciseId: string;
  sets: SetProgress[];
  completed: boolean;
  skipped?: boolean;
}

export interface SetProgress {
  setNumber: number;
  reps: number;
  weight?: number;
  completed: boolean;
}

export type ExerciseCategory = 
  | 'peitoral'
  | 'costas'
  | 'ombro'
  | 'biceps'
  | 'triceps'
  | 'pernas'
  | 'abdomen'
  | 'aerobico'
  | 'funcional';
