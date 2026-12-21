'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { Barbell, CalendarDots, House, UserCircle, UsersThree } from '@phosphor-icons/react';

const navItems = [
  { href: '/app', label: 'Início', Icon: House },
  { href: '/workouts', label: 'Treinos', Icon: Barbell },
  { href: '/students', label: 'Alunos', Icon: UsersThree },
  { href: '/schedule', label: 'Agenda', Icon: CalendarDots },
  { href: '/profile', label: 'Perfil', Icon: UserCircle },
];

export default function PersonalBottomNav() {
  const pathname = usePathname();

  return (
    <nav className="personal-bottom-nav" aria-label="Navegação principal do personal">
      {navItems.map((item) => {
        const isActive = pathname === item.href
          || (item.href !== '/app' && pathname.startsWith(`${item.href}/`))
          || (item.href === '/workouts' && (pathname.startsWith('/workout/') || pathname === '/start-workout'));
        return (
          <Link key={item.href} href={item.href} className={clsx('personal-nav-link', { active: isActive })} aria-current={isActive ? 'page' : undefined}>
            <span className="personal-nav-icon"><item.Icon size={20} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" /></span>
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
