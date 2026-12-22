'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { Bell, CaretRight, List } from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import { getPersonalNavigation } from '@/lib/personalNavigation';
import AppSidebar from '@/components/AppSidebar';
import ChatWidget from '@/components/ChatWidget';
import ToastCenter from '@/components/ToastCenter';
import RoleBottomNav from '@/components/RoleBottomNav';
import PersonalBottomNav from '@/components/PersonalBottomNav';
import AdminProfileCompletionSheet from '@/components/admin/AdminProfileCompletionSheet';
import styles from './AppShell.module.css';

const contentId = 'portal-content';

export default function AppShell({ children }: { children: ReactNode }) {
  const { role, user } = useAuth();
  const pathname = usePathname();
  const isStudent = role === 'aluno';
  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const personalName = user?.displayName?.trim() || 'MH Personal';
  const personalInitials = personalName.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase();
  const personalPage = isPersonal ? getPersonalNavigation(pathname).title : '';
  const personalMenuRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!isPersonal) return;
    const compact = window.matchMedia('(max-width: 900px)');
    const closeOnDesktop = () => { if (!compact.matches) personalMenuRef.current?.close(); };
    compact.addEventListener('change', closeOnDesktop);
    return () => compact.removeEventListener('change', closeOnDesktop);
  }, [isPersonal]);

  const skipLink = <a className={styles.skipLink} href={`#${contentId}`}>Ir para o conteúdo</a>;

  if (isStudent) {
    return (
      <div className="app-shell app-shell-student student-shell">
        {skipLink}
        <AppSidebar />
        <main id={contentId} tabIndex={-1} className="app-content student-content">{children}</main>
        <RoleBottomNav role="student" />
        <ToastCenter />
      </div>
    );
  }

  return (
    <div className={clsx('app-shell', { 'app-shell-personal': isPersonal, 'app-shell-academy': role === 'academy', 'app-shell-admin': isAdmin })}>
      {skipLink}
      <AppSidebar personalMenuRef={isPersonal ? personalMenuRef : undefined} />
      {isPersonal ? (
        <div className="personal-workspace">
          <header className="personal-workspace-header">
            <nav className="personal-workspace-breadcrumb" aria-label="Localização atual">
              <Link href="/app">MH Personal</Link>
              <CaretRight size={14} aria-hidden="true" />
              <Link href="/personal">Personal</Link>
              <CaretRight size={14} aria-hidden="true" />
              <strong aria-current="page">{personalPage}</strong>
            </nav>
            <div className="personal-workspace-mobile-heading">
              <span>MH PERSONAL</span>
              <strong>{personalPage}</strong>
            </div>
            <div className="personal-workspace-account">
              <Link className="personal-workspace-notifications" href="/notifications" aria-label="Notificações">
                <Bell size={22} aria-hidden="true" />
              </Link>
              <Link className="personal-workspace-user" href="/profile" aria-label="Meu perfil">
                <span className="personal-workspace-avatar">
                  {user?.photoUrl ? <img src={user.photoUrl} alt="" /> : personalInitials}
                  {user?.photoUrl ? <span className="personal-workspace-avatar-initials">{personalInitials}</span> : null}
                </span>
                <span><strong>{personalName}</strong><small>Personal trainer</small></span>
              </Link>
              <button
                className="personal-workspace-menu"
                type="button"
                aria-label="Abrir menu do personal"
                aria-haspopup="dialog"
                aria-controls="personal-mobile-menu"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  personalMenuRef.current?.showModal();
                }}
              >
                <List size={24} aria-hidden="true" />
              </button>
            </div>
          </header>
          <main id={contentId} tabIndex={-1} className="app-content app-content-personal">{children}</main>
        </div>
      ) : (
        <main id={contentId} tabIndex={-1} className="app-content">{children}</main>
      )}
      {isPersonal ? <PersonalBottomNav /> : null}
      {role === 'academy' ? <RoleBottomNav role="academy" /> : null}
      {isAdmin ? <RoleBottomNav role="admin" /> : null}
      {!pathname.startsWith('/chat/') && <ChatWidget />}
      <ToastCenter />
      {isAdmin ? <AdminProfileCompletionSheet /> : null}
    </div>
  );
}
