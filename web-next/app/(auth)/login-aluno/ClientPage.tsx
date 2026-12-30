'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { internalAuthRedirect, loginLinkWithRedirect } from '@/lib/authRedirect';
import { parsePersonalInviteCode } from '@/lib/services/personalInvite';
import styles from '../responsive-auth.module.css';

const resolveRedirect = (redirectParam: string | null) => {
  const destination = internalAuthRedirect(redirectParam, '/app');
  if (destination.startsWith('/admin') || destination.startsWith('/academy')) {
    return '/app';
  }
  return destination;
};

export default function LoginAlunoPage() {
  const { login, loginWithGoogle, loginWithApple, redirectLoginError, isAuthenticated, role, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const redirectTo = resolveRedirect(redirectParam);
  const destination = new URL(redirectTo, 'https://mhpersonaltrainer.com.br');
  const inviteCode = destination.pathname === '/invite' ? parsePersonalInviteCode(destination.searchParams.get('code')) : null;
  const inviteHref = inviteCode !== null ? `/invite?code=${inviteCode}` : null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [socialError, setSocialError] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !role) return;
    if (role !== 'aluno') {
      setError('Este acesso é exclusivo para aluno.');
      logout();
      return;
    }
    router.replace(redirectTo);
  }, [isAuthenticated, role, redirectTo, router, logout]);

  const validate = () => {
    if (!email || !password) {
      setError('Informe email e senha.');
      return false;
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      setError('Email invalido.');
      return false;
    }
    setError('');
    return true;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!validate()) return;
    setSocialError('');
    setLoading(true);
    const result = await login(email, password);
    setLoading(false);
    if (!result.success) {
      setError(result.error || 'Erro ao fazer login.');
    }
  };

  const handleSocial = async (provider: 'google' | 'apple') => {
    setError('');
    setSocialError('');
    setSocialLoading(provider);
    try {
      const result = await (provider === 'google' ? loginWithGoogle() : loginWithApple());
      if (!result.success) setSocialError(result.error || 'Não foi possível entrar. Tente novamente.');
    } finally {
      setSocialLoading(null);
    }
  };

  return (
    <div className={`auth-card auth-card--student ${styles.responsiveAuthCard}`}>
      <div className="auth-card-header">
        <p className="auth-kicker">Aluno</p>
        <h1>Entrar no painel do aluno</h1>
        <p className="subtle">{inviteHref
          ? 'Entre com sua conta de aluno para voltar ao convite e confirmar o vínculo.'
          : 'Acesse seus treinos, progresso e mensagens no portal.'}</p>
      </div>
      <form className="auth-form" onSubmit={handleSubmit}>
        <label className="auth-field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="email"
            placeholder="seu@email.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="auth-input"
          />
        </label>
        <label className="auth-field">
          <span>Senha</span>
          <div className="auth-password">
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              aria-label="Senha"
              placeholder="********"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="auth-input"
            />
            <button
              type="button"
              className="auth-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
        </label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button type="submit" className="auth-submit" disabled={!ready || loading || socialLoading !== null}>
          {loading ? 'Entrando...' : 'Entrar'}
        </button>
      </form>

      <div className="auth-divider">
        <span>ou</span>
      </div>

      <div className="auth-form">
        <button
          type="button"
          className="auth-secondary"
          onClick={() => handleSocial('google')}
          disabled={loading || socialLoading !== null}
        >
          {socialLoading === 'google' ? 'Conectando ao Google…' : 'Entrar com Google'}
        </button>
        <button
          type="button"
          className="auth-secondary"
          onClick={() => handleSocial('apple')}
          disabled={loading || socialLoading !== null}
        >
          {socialLoading === 'apple' ? 'Conectando à Apple…' : 'Entrar com Apple'}
        </button>
        {(socialError || redirectLoginError) && (
          <p className="auth-error" role="alert">{socialError || redirectLoginError}</p>
        )}
      </div>

      <div className="auth-links">
        <Link href={loginLinkWithRedirect('/forgot-password?from=student', redirectParam)} className="auth-link">
          Esqueci a senha
        </Link>
        <Link href={inviteHref || '/register-aluno'} className="auth-link">
          {inviteHref ? 'Criar conta com o convite' : 'Criar conta de aluno'}
        </Link>
      </div>
      {!inviteHref && <div className="auth-links">
        <Link href="/invite" className="auth-link">
          Tenho convite
        </Link>
        <Link href={loginLinkWithRedirect('/login', redirectParam)} className="auth-link">
          Entrar como personal
        </Link>
      </div>}
    </div>
  );
}
