import type { WorkoutSet } from '@/lib/types/workout';
import { getMHWorkoutPhoto } from '@/lib/workoutPhotos';

export type WorkoutExerciseDraft = {
  id: string;
  name: string;
  category: string;
  photoUrl: string;
  sets: string;
  reps: string;
  load: string;
  interval: string;
  videoUrl: string;
  seriesValues?: WorkoutSet[];
};

export type WorkoutTemplate = {
  id: string;
  title: string;
  description: string;
  nome: string;
  objetivo: string;
  duracao: string;
  dias: string[];
  foto: string;
  exercises: WorkoutExerciseDraft[];
};

const makePreset = (
  id: string,
  name: string,
  category: string,
  photoUrl: string,
  sets = '3',
  reps = '10–12',
  interval = '60'
): WorkoutExerciseDraft => ({
  id,
  name,
  category,
  photoUrl,
  sets,
  reps,
  load: '',
  interval,
  videoUrl: '',
});

export const workoutTemplates: WorkoutTemplate[] = [
  {
    id: 'hipertrofia-4x',
    title: 'Hipertrofia 4x',
    description: 'Volume moderado e progressão.',
    nome: 'Hipertrofia 4x - Base',
    objetivo: 'Ganho de massa com foco em exercícios básicos',
    duracao: '55 min',
    dias: ['Seg', 'Ter', 'Qui', 'Sex'],
    foto: getMHWorkoutPhoto('Supino reto', 'Peito', '9yxCKNUY0azRzIJA3aFm'),
    exercises: [
      makePreset('hipertrofia-supino', 'Supino reto', 'Peito', getMHWorkoutPhoto('Supino reto', 'Peito', '9yxCKNUY0azRzIJA3aFm')),
      makePreset('hipertrofia-remada', 'Remada curvada', 'Costas', getMHWorkoutPhoto('Remada curvada', 'Costas', 'S5lkcDqNKSYt6Whbtyh2')),
      makePreset('hipertrofia-agachamento', 'Agachamento livre', 'Pernas', getMHWorkoutPhoto('Agachamento livre', 'Pernas', 'gypOye905Ro4R1DRrT7t')),
      makePreset('hipertrofia-terra', 'Levantamento terra romeno', 'Posterior', getMHWorkoutPhoto('Levantamento terra romeno', 'Posterior', 'xO3KRITozedZpDsSxcoh')),
    ],
  },
  {
    id: 'emagrecimento-3x',
    title: 'Emagrecimento 3x',
    description: 'Circuito de força e resistência.',
    nome: 'Emagrecimento 3x - Circuito',
    objetivo: 'Condicionamento e resistência',
    duracao: '40 min',
    dias: ['Seg', 'Qua', 'Sex'],
    foto: getMHWorkoutPhoto('Agachamento goblet', 'Pernas', 'f9y5Cvqi0053iUOJy4Ab'),
    exercises: [
      makePreset('emagrecimento-agachamento', 'Agachamento goblet', 'Pernas', getMHWorkoutPhoto('Agachamento goblet', 'Pernas', 'f9y5Cvqi0053iUOJy4Ab'), '3', '12–15', '45'),
      makePreset('emagrecimento-supino', 'Flexão de braço', 'Peito', getMHWorkoutPhoto('Flexão de braço', 'Peito', 'Z0kpA13IDtfIIPg00FzI'), '3', '8–12', '45'),
      makePreset('emagrecimento-remada', 'Remada com halteres', 'Costas', getMHWorkoutPhoto('Remada com halteres', 'Costas', '9H3BOeVbYUFuTDuFzs6b'), '3', '12', '45'),
      makePreset('emagrecimento-prancha', 'Prancha', 'Core', getMHWorkoutPhoto('Prancha', 'Core', 'cTkgx4tBGIIURCgg0IAD'), '3', '30–45 s', '30'),
    ],
  },
  {
    id: 'funcional-2x',
    title: 'Funcional 2x',
    description: 'Movimentos completos, mobilidade e core.',
    nome: 'Funcional 2x - Mobilidade',
    objetivo: 'Mobilidade, força e estabilidade',
    duracao: '35 min',
    dias: ['Ter', 'Sáb'],
    foto: getMHWorkoutPhoto('Levantamento terra com halteres', 'Funcional', 'AlB2YaWj4xqe5LqWOfYn'),
    exercises: [
      makePreset('funcional-terra', 'Levantamento terra com halteres', 'Funcional', getMHWorkoutPhoto('Levantamento terra com halteres', 'Funcional', 'AlB2YaWj4xqe5LqWOfYn'), '3', '10–12', '60'),
      makePreset('funcional-afundo', 'Afundo alternado', 'Pernas', getMHWorkoutPhoto('Afundo alternado', 'Pernas', 'inoqvJUlIqzZyN2B4hBU'), '3', '10 cada lado', '45'),
      makePreset('funcional-remada', 'Remada com halteres', 'Costas', getMHWorkoutPhoto('Remada com halteres', 'Costas', '9H3BOeVbYUFuTDuFzs6b'), '3', '12', '45'),
    ],
  },
];
