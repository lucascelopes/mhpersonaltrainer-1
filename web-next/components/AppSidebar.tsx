'use client';

import { useEffect, type RefObject } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import BrandLockup from '@/components/BrandLockup';
import { useAuth } from '@/lib/auth';
import { getPersonalNavigation } from '@/lib/personalNavigation';
import { isRoleNavigationCurrent } from '@/lib/roleNavigation';
import { portalVersion } from '@/lib/portalVersion';
import { useAiAccessStatus } from '@/lib/hooks/useAiAccessStatus';
import type { UserRole } from '@/lib/types/user';
import { Barbell, Bell, BookOpen, Buildings, CalendarDots, ChartBar, ChatCircleDots, ClipboardText, CreditCard, CurrencyDollar, FileText, GearSix, Heart, House, Lifebuoy, Sparkle, SquaresFour, Star, UserCircle, UsersThree, X } from '@phosphor-icons/react';

type SidebarItem = {
  href: string;
  label: string;
  premium?: boolean;
};

type SidebarSection = {
  title: string;
  items: SidebarItem[];
};

const personalSections: SidebarSection[] = [
  {
    title: 'Dia a dia',
    items: [
      { href: '/app', label: 'Início' },
      { href: '/students', label: 'Alunos' },
      { href: '/schedule', label: 'Agenda' },
      { href: '/workouts', label: 'Treinos' },
      { href: '/evaluations', label: 'Avaliações' },
      { href: '/workout/aerobico', label: 'Cardio' },
    ],
  },
  {
    title: 'Seu trabalho',
    items: [
      { href: '/workout/categories', label: 'Biblioteca de exercícios' },
      { href: '/feedbacks', label: 'Feedbacks' },
      { href: '/documents', label: 'Documentos' },
      { href: '/financeiro', label: 'Financeiro' },
    ],
  },
  {
    title: 'Sua conta',
    items: [
      { href: '/profile', label: 'Meu perfil' },
      { href: '/profile/subscription', label: 'Assinatura' },
      { href: '/settings', label: 'Configurações' },
      { href: '/help', label: 'Ajuda e suporte' },
    ],
  },
  {
    title: 'Ferramentas',
    items: [
      { href: '/ai', label: 'MH Assistente', premium: true },
      { href: '/ai/assistant', label: 'Assistente' },
      { href: '/ai/image-analysis', label: 'Análise de imagem', premium: true },
    ],
  },
];

const academySections: SidebarSection[] = [
  {
    title: 'Academia',
    items: [
      { href: '/academy', label: 'Painel' },
      { href: '/academy/students', label: 'Alunos' },
      { href: '/academy/personals', label: 'Personais' },
      { href: '/academy/ai', label: 'IA', premium: true },
      { href: '/academy/agenda', label: 'Agenda' },
      { href: '/academy/billing', label: 'Faturas' },
    ],
  },
  {
    title: 'Vínculos',
    items: [{ href: '/academy/linking', label: 'Vincular' }],
  },
  {
    title: 'Controle',
    items: [
      { href: '/academy/checkins', label: 'Histórico de entradas' },
      { href: '/academy/access', label: 'Credenciais' },
    ],
  },
  {
    title: 'Suporte',
    items: [{ href: '/support', label: 'Suporte' }],
  },
  {
    title: 'Conta',
    items: [{ href: '/profile', label: 'Perfil' }],
  },
];

const studentSections: SidebarSection[] = [
  {
    title: 'Aluno',
    items: [
      { href: '/app', label: 'Início' },
      { href: '/workouts', label: 'Treinos' },
      { href: '/evaluations', label: 'Avaliações' },
      { href: '/progress', label: 'Progresso' },
      { href: '/schedule', label: 'Agenda' },
      { href: '/feedbacks', label: 'Feedbacks' },
      { href: '/chat', label: 'Chat' },
      { href: '/financeiro/aluno', label: 'Financeiro' },
      { href: '/documents/aluno', label: 'Arquivos' },
      { href: '/notifications', label: 'Notificações' },
      { href: '/profile', label: 'Perfil' },
    ],
  },
];

const adminSections: SidebarSection[] = [
  {
    title: 'Visão geral',
    items: [
      { href: '/admin', label: 'Resumo' },
      { href: '/admin/dashboard', label: 'Dashboard' },
      { href: '/admin/academy', label: 'Academias' },
      { href: '/admin/students', label: 'Alunos' },
      { href: '/admin/manage-students', label: 'Gestão de alunos' },
      { href: '/admin/treinors', label: 'Exercícios' },
    ],
  },
  {
    title: 'Operação',
    items: [
      { href: '/admin/users', label: 'Usuários' },
      { href: '/schedule/create', label: 'Novo compromisso' },
      { href: '/admin/support', label: 'Suporte' },
      { href: '/admin/instagram', label: 'Posts Instagram (IA)' },
      { href: '/admin/emails', label: 'E-mails do domínio' },
      { href: '/notifications/admin', label: 'Notificações no app', premium: true },
      { href: '/admin/kabam', label: 'Kabam' },
    ],
  },
  {
    title: 'Conta',
    items: [
      { href: '/notifications', label: 'Caixa de notificações' },
      { href: '/profile', label: 'Perfil' },
    ],
  },
];

function SidebarPremiumStar() {
  return <Star weight="fill" aria-hidden="true" />;
}

function SidebarIcon({ href }: { href: string }) {
  const Icon = href.includes('workout/categories') ? BookOpen
    : href.includes('aerobico') ? Heart
    : href.includes('workout') ? Barbell
    : href.includes('student') ? UsersThree
    : href.includes('academy') ? Buildings
    : href.includes('schedule') || href.includes('agenda') ? CalendarDots
    : href.includes('evaluation') ? ClipboardText
    : href.includes('document') ? FileText
    : href.includes('financeiro') || href.includes('billing') ? CurrencyDollar
    : href.includes('notification') ? Bell
    : href.includes('feedback') ? Star
    : href.includes('chat') ? ChatCircleDots
    : href.includes('support') || href.includes('help') ? Lifebuoy
    : href.includes('/ai') ? Sparkle
    : href.includes('settings') ? GearSix
    : href.includes('subscription') ? CreditCard
    : href.includes('progress') || href.includes('dashboard') ? ChartBar
    : href.includes('profile') ? UserCircle
    : href === '/app' || href === '/admin' ? House
    : SquaresFour;
  return <Icon size={18} weight="duotone" aria-hidden="true" />;
}

export default function AppSidebar({ personalMenuRef }: { personalMenuRef?: RefObject<HTMLDialogElement> }) {
  const pathname = usePathname();
  const { user, role: rawRole, logout } = useAuth();
  const aiAccess = useAiAccessStatus();
  const role = rawRole as UserRole | null;
  const displayName = user?.displayName || user?.email || 'Usuario';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';
  const roleLabelMap: Record<string, string> = {
    admin: 'Admin',
    professor: 'Professor',
    personal: 'Personal',
    academy: 'Academia',
    aluno: 'Aluno',
  };
  const roleLabel = role ? roleLabelMap[role] || role : 'Perfil';
  const showPersonalCode = role === 'personal' || role === 'professor';
  const personalCodeValue = (() => {
    const value = user?.codigoPersonal === undefined || user?.codigoPersonal === null ? '' : String(user.codigoPersonal).trim();
    return value && value !== '0' ? value : '';
  })();
  const personalCodeLabel = personalCodeValue || '--';

  const premiumStatus = String(
    (user as any)?.stripeSubscriptionStatus ||
      (user as any)?.subscriptionStatus ||
      (user as any)?.statusAssinatura ||
      (user as any)?.assinaturaStatus ||
      ''
  )
    .trim()
    .toLowerCase();
  const hasPremium = Boolean(
    user?.assinatura ||
      user?.planoChatGPT ||
      premiumStatus === 'active' ||
      premiumStatus === 'trialing' ||
      premiumStatus === 'past_due'
  );
  const showMiniAiStatus = role === 'personal' || role === 'professor' || role === 'academy';
  const aiStatusHref = role === 'academy' ? '/academy/billing' : '/profile/subscription';
  const miniAiLabel = aiAccess.premium ? 'Premium' : 'IA';
  const miniAiValue = aiAccess.premium
    ? 'PRO'
    : aiAccess.loading
    ? '...'
    : `${Math.max(0, aiAccess.remaining ?? 0)}/${aiAccess.dailyLimit}`;

  const isAdmin = role === ('admin' as UserRole);
  const isAcademy = role === ('academy' as UserRole);
  const isStudent = role === ('aluno' as UserRole);
  const homeHref = isAcademy ? '/academy' : isAdmin ? '/admin' : '/app';
  const personalSection = showPersonalCode ? getPersonalNavigation(pathname).section : undefined;
  const visibleSections = isAdmin
    ? adminSections
    : isAcademy
    ? academySections
    : isStudent
    ? studentSections
    : personalSections;

  useEffect(() => {
    personalMenuRef?.current?.close();
  }, [pathname, personalMenuRef]);

  const navigation = (
    <>
      <div className="sidebar-nav">
        {visibleSections.map((section) => (
          <div key={section.title} className="sidebar-section">
            <p className="sidebar-title">{section.title}</p>
            <nav aria-label={section.title}>
              {section.items.map((item) => {
                const isAiPremiumItem =
                  Boolean(item.premium) &&
                  (item.href === '/ai' ||
                    item.href.startsWith('/ai/') ||
                    item.href === '/academy/ai');
                if (isAiPremiumItem && !hasPremium) return null;
                const isActive = isAdmin || isStudent || isAcademy
                  ? isRoleNavigationCurrent(pathname, item.href)
                  : pathname === item.href || personalSection === item.href;
                return (
                  <Link key={item.href} href={item.href} aria-current={isActive ? 'page' : undefined} className={clsx('sidebar-link', { active: isActive })}>
                    <span className="sidebar-link-icon"><SidebarIcon href={item.href} /></span>
                    <span>{item.label}</span>
                    {item.premium && !hasPremium ? (
                      <span className="sidebar-link-premium" title="Recurso premium">
                        <SidebarPremiumStar />
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
          </div>
        ))}
      </div>
      <div className="sidebar-actions">
        <button className="button ghost sidebar-logout" type="button" onClick={() => logout()}>
          Sair
        </button>
      </div>
    </>
  );

  return (
    <>
      {(isStudent || isAdmin || isAcademy) && (
        <header className="role-mobile-header">
          <Link href={homeHref} className="role-mobile-brand" aria-label="MH Personal Trainer, início">
            <BrandLockup width={132} height={43} surface="light" priority />
          </Link>
          <div className="role-mobile-actions">
            <Link
              href="/notifications"
              className="role-mobile-notifications"
              aria-label="Notificações"
              aria-current={pathname === '/notifications' ? 'page' : undefined}
            >
              <Bell size={22} weight={pathname === '/notifications' ? 'fill' : 'regular'} aria-hidden="true" />
            </Link>
            <button className="button secondary role-mobile-logout" type="button" onClick={() => logout()}>Sair</button>
          </div>
        </header>
      )}
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand-row">
            <Link href={homeHref} className="sidebar-brand" aria-label="MH Personal Trainer, início">
              <BrandLockup width={184} height={52} surface={showPersonalCode ? 'light' : 'dark'} priority />
            </Link>
            {showMiniAiStatus ? (
              <Link
                href={aiStatusHref}
                className={clsx('sidebar-brand-ai-mini', {
                  'is-premium': hasPremium || aiAccess.premium,
                })}
                title={
                  aiAccess.premium
                    ? 'Plano Premium: IA ilimitada'
                    : aiAccess.loading
                    ? 'Atualizando creditos de IA'
                    : `${Math.max(0, aiAccess.remaining ?? 0)} creditos de IA restantes hoje`
                }
                aria-label="Abrir assinatura e creditos de IA"
              >
                <span className="sidebar-brand-ai-mini-icon">
                  <SidebarPremiumStar />
                </span>
                <span className="sidebar-brand-ai-mini-label">{miniAiLabel}</span>
                <span className="sidebar-brand-ai-mini-value">{miniAiValue}</span>
              </Link>
            ) : null}
          </div>
          <span className="sidebar-brand-subtitle">Portal web</span>
          {isAcademy && (
            <div className="sidebar-beta">
              <span className="sidebar-beta-pill">Beta</span>
              <span>Portal da academia</span>
            </div>
          )}
        </div>
        <div className="sidebar-user">
          <div className="sidebar-avatar">
            {user?.photoUrl ? <img src={user.photoUrl} alt={displayName} /> : <span>{initial}</span>}
          </div>
          <div className="sidebar-user-meta">
            <p>{displayName}</p>
            <span>Perfil: {roleLabel}</span>
            {showPersonalCode && <span>Codigo: {personalCodeLabel}</span>}
          </div>
        </div>
        {navigation}
        <div className="sidebar-footer">
          <span>Versão web {portalVersion}</span>
          <span>Desenvolvido por Nagazaki Software</span>
        </div>
      </aside>
      {showPersonalCode && personalMenuRef && (
        <dialog
          ref={personalMenuRef}
          id="personal-mobile-menu"
          className="personal-mobile-menu"
          aria-labelledby="personal-mobile-menu-title"
          onClick={(event) => {
            const target = event.target;
            if (target === event.currentTarget || (target instanceof Element && target.closest('a[href]'))) {
              event.currentTarget.close();
            }
          }}
        >
          <div className="personal-mobile-menu-surface">
            <div className="personal-mobile-menu-header">
              <h2 id="personal-mobile-menu-title">Menu do personal</h2>
              <button type="button" aria-label="Fechar menu" onClick={() => personalMenuRef.current?.close()} autoFocus>
                <X size={22} aria-hidden="true" />
              </button>
            </div>
            <div className="personal-mobile-menu-body">{navigation}</div>
          </div>
        </dialog>
      )}
    </>
  );
}

