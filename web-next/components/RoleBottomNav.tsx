'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  Barbell,
  Buildings,
  CalendarDots,
  ChatCircleDots,
  ClipboardText,
  DotsThree,
  House,
  UserCircle,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import { isRoleNavigationCurrent } from '@/lib/roleNavigation';

type RoleBottomNavProps = {
  role: 'admin' | 'academy' | 'student';
};

type MoreItem = {
  href: string;
  label: string;
  section: string;
  premium?: boolean;
};

const academyPrimary = [
  { href: '/academy', label: 'Painel', Icon: House },
  { href: '/academy/students', label: 'Alunos', Icon: UsersThree },
  { href: '/academy/personals', label: 'Personais', Icon: UserCircle },
  { href: '/academy/agenda', label: 'Agenda', Icon: CalendarDots },
];

const academyMore: MoreItem[] = [
  { href: '/academy/billing', label: 'Faturas', section: 'Academia' },
  { href: '/academy/ai', label: 'IA', section: 'Academia', premium: true },
  { href: '/academy/linking', label: 'Vínculos', section: 'Vínculos' },
  { href: '/academy/checkins', label: 'Histórico de entradas', section: 'Controle' },
  { href: '/academy/access', label: 'Credenciais', section: 'Controle' },
  { href: '/chat', label: 'Chat', section: 'Comunicação' },
  { href: '/support', label: 'Suporte', section: 'Suporte' },
  { href: '/profile', label: 'Perfil', section: 'Conta' },
];

const adminPrimary = [
  { href: '/admin', label: 'Resumo', Icon: House },
  { href: '/admin/academy', label: 'Academias', Icon: Buildings },
  { href: '/admin/students', label: 'Alunos', Icon: UsersThree },
  { href: '/admin/users', label: 'Usuários', Icon: UserCircle },
];

const adminMore: MoreItem[] = [
  { href: '/admin/dashboard', label: 'Dashboard', section: 'Visão geral' },
  { href: '/admin/manage-students', label: 'Gestão de alunos', section: 'Visão geral' },
  { href: '/admin/treinors', label: 'Exercícios', section: 'Visão geral' },
  { href: '/schedule/create', label: 'Novo compromisso', section: 'Operação' },
  { href: '/admin/support', label: 'Suporte', section: 'Operação' },
  { href: '/admin/instagram', label: 'Posts Instagram (IA)', section: 'Operação' },
  { href: '/admin/emails', label: 'E-mails do domínio', section: 'Operação' },
  { href: '/notifications/admin', label: 'Notificações no app', section: 'Operação' },
  { href: '/admin/kabam', label: 'Kabam', section: 'Operação' },
  { href: '/chat', label: 'Chat', section: 'Comunicação' },
  { href: '/profile', label: 'Perfil', section: 'Conta' },
];

const studentPrimary = [
  { href: '/app', label: 'Início', Icon: House },
  { href: '/workouts', label: 'Treinos', Icon: Barbell },
  { href: '/evaluations', label: 'Avaliações', Icon: ClipboardText },
  { href: '/chat', label: 'Chat', Icon: ChatCircleDots },
];

const studentMore: MoreItem[] = [
  { href: '/progress', label: 'Progresso', section: 'Acompanhamento' },
  { href: '/schedule', label: 'Agenda', section: 'Acompanhamento' },
  { href: '/feedbacks', label: 'Feedbacks', section: 'Acompanhamento' },
  { href: '/financeiro/aluno', label: 'Financeiro', section: 'Conta e recursos' },
  { href: '/documents/aluno', label: 'Arquivos', section: 'Conta e recursos' },
  { href: '/notifications', label: 'Notificações', section: 'Conta e recursos' },
  { href: '/profile', label: 'Perfil', section: 'Conta e recursos' },
];

export default function RoleBottomNav({ role }: RoleBottomNavProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isAcademy = role === 'academy';
  const isStudent = role === 'student';
  const primaryItems = isAcademy ? academyPrimary : isStudent ? studentPrimary : adminPrimary;
  const moreItems = isAcademy ? academyMore : isStudent ? studentMore : adminMore;
  const navLabel = isAcademy ? 'Navegação da academia' : isStudent ? 'Navegação do aluno' : 'Navegação administrativa';
  const moreLabel = isAcademy ? 'Mais opções da academia' : isStudent ? 'Mais opções do aluno' : 'Mais opções administrativas';
  const premiumStatus = String(
    (user as any)?.stripeSubscriptionStatus ||
      (user as any)?.subscriptionStatus ||
      (user as any)?.statusAssinatura ||
      (user as any)?.assinaturaStatus ||
      ''
  ).trim().toLowerCase();
  const hasPremium = Boolean(
    user?.assinatura ||
      user?.planoChatGPT ||
      premiumStatus === 'active' ||
      premiumStatus === 'trialing' ||
      premiumStatus === 'past_due'
  );
  const visibleMoreItems = moreItems.filter((item) => !item.premium || hasPremium);
  const moreActive = visibleMoreItems.some((item) => isRoleNavigationCurrent(pathname, item.href));
  const moreGroups = visibleMoreItems.reduce<Array<{ section: string; items: MoreItem[] }>>((groups, item) => {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup?.section === item.section) {
      lastGroup.items.push(item);
    } else {
      groups.push({ section: item.section, items: [item] });
    }
    return groups;
  }, []);

  useEffect(() => {
    dialogRef.current?.close();
  }, [pathname]);

  useEffect(() => {
    const compact = window.matchMedia('(max-width: 999px)');
    const closeOnDesktop = () => { if (!compact.matches) dialogRef.current?.close(); };
    compact.addEventListener('change', closeOnDesktop);
    return () => compact.removeEventListener('change', closeOnDesktop);
  }, []);

  return (
    <>
      <nav className={clsx('role-bottom-nav', { 'is-academy': isAcademy, 'is-admin': !isAcademy && !isStudent, 'is-student': isStudent })} aria-label={navLabel}>
        {primaryItems.map((item) => {
          const Icon = item.Icon;
          const active = isRoleNavigationCurrent(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx('role-bottom-nav-link', { active })}
              aria-current={active ? 'page' : undefined}
            >
              <span className="role-bottom-nav-icon"><Icon size={20} weight={active ? 'fill' : 'regular'} aria-hidden="true" /></span>
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          className={clsx('role-bottom-nav-link role-bottom-nav-more-trigger', { active: moreActive || moreOpen })}
          type="button"
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          aria-controls="role-bottom-nav-more"
          onClick={(event) => {
            if (!dialogRef.current || dialogRef.current.open) return;
            event.currentTarget.focus({ preventScroll: true });
            dialogRef.current.showModal();
            setMoreOpen(true);
          }}
        >
          <span className="role-bottom-nav-icon"><DotsThree size={22} weight="bold" aria-hidden="true" /></span>
          <span>Mais</span>
        </button>
      </nav>
      <dialog
        id="role-bottom-nav-more"
        className="role-bottom-nav-panel"
        aria-label={moreLabel}
        ref={dialogRef}
        onClose={() => setMoreOpen(false)}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
            event.currentTarget.close();
          }
        }}
      >
        <div className="role-bottom-nav-panel-header">
          <h2>Mais opções</h2>
          <form method="dialog">
            <button type="submit" aria-label="Fechar mais opções"><X size={20} aria-hidden="true" /></button>
          </form>
        </div>
        <div className="role-bottom-nav-panel-groups">
          {moreGroups.map((group) => (
            <section className="role-bottom-nav-panel-group" key={group.section}>
              <h3>{group.section}</h3>
              <div className="role-bottom-nav-panel-links">
                {group.items.map((item) => {
                  const active = isRoleNavigationCurrent(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={clsx({ active })}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => dialogRef.current?.close()}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </dialog>
    </>
  );
}
