const routes = [
  { path: '/app', title: 'Início', section: '/app' },
  { path: '/students', title: 'Alunos', childTitle: 'Ficha do aluno', section: '/students' },
  { path: '/personal/summary', title: 'Resumo do personal', section: '/profile' },
  { path: '/personal/profile', title: 'Perfil do personal', section: '/profile' },
  { path: '/personal/change-code', title: 'Código de convite', section: '/students' },
  { path: '/personal', title: 'Área do personal', section: '/profile' },
  { path: '/schedule', title: 'Agenda', section: '/schedule' },
  { path: '/workout/categories', title: 'Biblioteca de exercícios', section: '/workout/categories' },
  { path: '/workout/exercise', title: 'Ficha do exercício', section: '/workout/categories' },
  { path: '/workout/templates', title: 'Modelos de treino', section: '/workouts' },
  { path: '/workout/aerobico', title: 'Cardio', section: '/workout/aerobico' },
  { path: '/workout/create', title: 'Criar treino', section: '/workouts' },
  { path: '/workout/archived', title: 'Treinos arquivados', section: '/workouts' },
  { path: '/start-workout', title: 'Iniciar treino', section: '/workouts' },
  { path: '/workout', title: 'Ficha do treino', section: '/workouts' },
  { path: '/workouts', title: 'Treinos', section: '/workouts' },
  { path: '/evaluations', title: 'Avaliações', section: '/evaluations' },
  { path: '/documents', title: 'Documentos', section: '/documents' },
  { path: '/financeiro/subscription', title: 'Assinatura', section: '/profile/subscription' },
  { path: '/financeiro', title: 'Financeiro', section: '/financeiro' },
  { path: '/feedbacks', title: 'Feedbacks', section: '/feedbacks' },
  { path: '/notifications', title: 'Notificações' },
  { path: '/help', title: 'Ajuda e suporte', section: '/help' },
  { path: '/support', title: 'Ajuda e suporte', section: '/help' },
  { path: '/profile/subscription', title: 'Assinatura', section: '/profile/subscription' },
  { path: '/profile', title: 'Meu perfil', section: '/profile' },
  { path: '/settings', title: 'Configurações', section: '/settings' },
  { path: '/chat/ai', title: 'Assistente', section: '/ai/assistant' },
  { path: '/chat', title: 'Conversas' },
  { path: '/ai/image-analysis', title: 'Análise de imagem', section: '/ai/image-analysis' },
  { path: '/ai/assistant', title: 'Assistente', section: '/ai/assistant' },
  { path: '/ai', title: 'MH Assistente', section: '/ai' },
  { path: '/progress', title: 'Progresso' },
  { path: '/mh-agenda-fit', title: 'MH Agenda Fit' },
];

export function getPersonalNavigation(pathname: string) {
  const route = routes.find(({ path }) => pathname === path || pathname.startsWith(`${path}/`));
  if (!route) return { title: 'Portal do personal', section: undefined };
  return {
    title: pathname !== route.path && route.childTitle ? route.childTitle : route.title,
    section: route.section,
  };
}
