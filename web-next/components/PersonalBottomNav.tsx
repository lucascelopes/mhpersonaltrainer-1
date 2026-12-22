'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { getPersonalNavigation } from '@/lib/personalNavigation';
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
  const { section } = getPersonalNavigation(pathname);
  const activeHref = section === '/workout/categories' || section === '/workout/aerobico' ? '/workouts'
    : section === '/profile/subscription' ? '/profile'
    : section;

  return (
    <nav className="personal-bottom-nav" aria-label="Navegação principal do personal">
      {navItems.map((item) => {
        const isActive = activeHref === item.href;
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
