'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { Bell, CaretRight } from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import AppSidebar from '@/components/AppSidebar';
import ChatWidget from '@/components/ChatWidget';
import ToastCenter from '@/components/ToastCenter';
import RoleBottomNav from '@/components/RoleBottomNav';
import PersonalBottomNav from '@/components/PersonalBottomNav';
import AdminProfileCompletionSheet from '@/components/admin/AdminProfileCompletionSheet';

export default function AppShell({ children }: { children: ReactNode }) {
  const { role, user } = useAuth();
  const pathname = usePathname();
  const isStudent = role === 'aluno';
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const personalName = user?.displayName?.trim() || 'MH Personal';
  const personalInitials = personalName.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase();
  const personalPage = pathname.startsWith('/students/') ? 'Ficha do aluno'
    : pathname.startsWith('/students') ? 'Alunos'
    : pathname === '/personal/summary' ? 'Resumo do personal'
    : pathname === '/personal' ? 'Área do personal'
    : pathname.startsWith('/schedule') ? 'Agenda'
    : pathname.startsWith('/workout') ? 'Treinos'
    : pathname.startsWith('/evaluations') ? 'Avaliações'
    : pathname.startsWith('/documents') ? 'Documentos'
    : pathname.startsWith('/financeiro') ? 'Financeiro'
    : pathname.startsWith('/feedbacks') ? 'Feedbacks'
    : pathname.startsWith('/notifications') ? 'Notificações'
    : pathname.startsWith('/help') || pathname.startsWith('/support') ? 'Ajuda e suporte'
    : pathname.startsWith('/profile') ? 'Meu perfil'
    : pathname.startsWith('/settings') ? 'Configurações'
    : 'Início';

  if (isStudent) {
    return (
      <div className="app-shell app-shell-student student-shell">
        <AppSidebar />
        <main className="app-content student-content">{children}</main>
        <RoleBottomNav role="student" />
        <ToastCenter />
      </div>
    );
  }

  return (
    <div className={clsx('app-shell', { 'app-shell-personal': isPersonal, 'app-shell-academy': role === 'academy', 'app-shell-admin': isAdmin })}>
      <AppSidebar />
      {isPersonal ? (
        <div className="personal-workspace">
          <header className="personal-workspace-header">
            <div className="personal-workspace-breadcrumb" aria-label="Localização atual">
              <Link href="/app">MH Personal</Link>
              <CaretRight size={14} aria-hidden="true" />
              <Link href="/app">Personal</Link>
              <CaretRight size={14} aria-hidden="true" />
              <strong>{personalPage}</strong>
            </div>
            <div className="personal-workspace-mobile-heading">
              <span>MH PERSONAL</span>
              <strong>{personalPage}</strong>
            </div>
            <div className="personal-workspace-account">
              <Link className="personal-workspace-notifications" href="/notifications" aria-label="Notificações">
                <Bell size={22} aria-hidden="true" />
              </Link>
              <Link className="personal-workspace-user" href="/profile">
                <span className="personal-workspace-avatar">
                  {user?.photoUrl ? <img src={user.photoUrl} alt="" /> : personalInitials}
                  {user?.photoUrl ? <span className="personal-workspace-avatar-initials">{personalInitials}</span> : null}
                </span>
                <span><strong>{personalName}</strong><small>Personal trainer</small></span>
              </Link>
            </div>
          </header>
          <main className="app-content app-content-personal">{children}</main>
        </div>
      ) : (
        <main className="app-content">{children}</main>
      )}
      {isPersonal ? <PersonalBottomNav /> : null}
      {role === 'academy' ? <RoleBottomNav role="academy" /> : null}
      {isAdmin ? <RoleBottomNav role="admin" /> : null}
      <ChatWidget />
      <ToastCenter />
      {isAdmin ? <AdminProfileCompletionSheet /> : null}
    </div>
  );
}
