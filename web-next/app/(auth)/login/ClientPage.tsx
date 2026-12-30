'use client';

import Link from 'next/link';
import { useState, useEffect, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AppleLogo,
  ArrowRight,
  Barbell,
  Buildings,
  EnvelopeSimple,
  Eye,
  EyeSlash,
  GoogleLogo,
  LockKey,
  ShieldCheck,
  User,
} from '@phosphor-icons/react';
import BrandLockup from '@/components/BrandLockup';
import { useAuth } from '@/lib/auth';
import { internalAuthRedirect, loginLinkWithRedirect } from '@/lib/authRedirect';
import { isMobileOrTablet } from '@/lib/device';
import { getMobileAppUrl } from '@/lib/mobileApp';
import styles from './login.module.css';

export default function LoginPage() {
  const { login, loginWithGoogle, loginWithApple, redirectLoginError, isAuthenticated, role } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const getDefaultRedirect = (currentRole: typeof role) => {
    if (currentRole === 'admin') return '/admin';
    if (currentRole === 'academy') return '/academy';
    return '/app';
  };
  const resolveRedirect = (currentRole: typeof role) => {
    const destination = internalAuthRedirect(redirectParam, getDefaultRedirect(currentRole));
    if (destination.startsWith('/academy') && currentRole !== 'academy') {
      return getDefaultRedirect(currentRole);
    }
    if (destination.startsWith('/admin') && currentRole !== 'admin') {
      return getDefaultRedirect(currentRole);
    }
    return destination;
  };
  const redirectTo = resolveRedirect(role);
  const academyLogin = loginLinkWithRedirect('/academy-login', redirectParam);
  const studentLogin = loginLinkWithRedirect('/login-aluno', redirectParam);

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
    if (internalAuthRedirect(redirectParam, '')) return;
    const mobileUrl = getMobileAppUrl('/login');
    if (mobileUrl && isMobileOrTablet()) {
      window.location.replace(mobileUrl);
    }
  }, [redirectParam]);

  useEffect(() => {
    if (isAuthenticated && role) {
      router.replace(redirectTo);
    }
  }, [isAuthenticated, redirectTo, role, router]);

  const validate = () => {
    if (!email || !password) {
      setError('Informe e-mail e senha.');
      return false;
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      setError('E-mail inválido.');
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
    <div className={styles.loginPage} data-auth-page="login">
      <div className={styles.mobileIntro}>
        <div className={styles.mobileBrandRow}>
          <Link href="/" aria-label="MH Personal Trainer — início">
            <BrandLockup width={164} height={50} surface="theme" priority />
          </Link>
          <span className={styles.mobileBrandWords}>
            Disciplina
            <br />
            Evolução
            <br />
            Resultados
          </span>
        </div>
        <p className={styles.mobileKicker}>Portal MH</p>
        <h2 className={styles.mobileHeadline}>
          Seu próximo passo <span>começa aqui.</span>
        </h2>
        <p className={styles.mobileLead}>Entre para acompanhar sua evolução.</p>
        <nav className={styles.roleNav} aria-label="Tipo de acesso">
          <span className={styles.roleActive} aria-current="page">
            <Barbell aria-hidden="true" />
            Personal
          </span>
          <Link href={academyLogin}>
            <Buildings aria-hidden="true" />
            Academia
          </Link>
          <Link href={studentLogin}>
            <User aria-hidden="true" />
            Aluno
          </Link>
        </nav>
      </div>

      <div className="auth-card">
        <div className={styles.loginCard}>
          <div className="auth-card-header">
            <p className="auth-kicker">Portal profissional</p>
            <h1>Entrar no painel</h1>
            <p className={`subtle ${styles.desktopSubtitle}`}>
              Acesso para personal, administrador e academia. Se você é aluno, use a opção Aluno abaixo.
            </p>
            <p className={styles.mobileSubtitle}>Acesse sua conta e continue evoluindo.</p>
          </div>
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <label className="auth-field">
              <span>E-mail</span>
              <div className={styles.inputWrap}>
                <EnvelopeSimple className={styles.inputIcon} aria-hidden="true" />
                <input
                  type="email"
                  placeholder="seu@email.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="username"
                  className="auth-input"
                />
              </div>
            </label>
            <label className="auth-field">
              <span>Senha</span>
              <div className="auth-password">
                <LockKey className={styles.inputIcon} aria-hidden="true" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Sua senha"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  className="auth-input"
                />
                <button
                  type="button"
                  className="auth-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  <span className={styles.desktopToggleText}>
                    {showPassword ? 'Ocultar' : 'Mostrar'}
                  </span>
                  {showPassword ? (
                    <EyeSlash className={styles.mobileToggleIcon} aria-hidden="true" />
                  ) : (
                    <Eye className={styles.mobileToggleIcon} aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>
            <Link href={loginLinkWithRedirect('/forgot-password', redirectParam)} className={styles.mobileForgot}>
              Esqueci a senha
            </Link>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button type="submit" className="auth-submit" disabled={!ready || loading || socialLoading !== null}>
              {loading ? 'Entrando...' : 'Entrar'}
              <ArrowRight className={styles.mobileButtonIcon} aria-hidden="true" />
            </button>
          </form>

          <div className="auth-divider">
            <span className={styles.desktopDivider}>ou</span>
            <span className={styles.mobileDivider}>ou continue com</span>
          </div>

          <div className="auth-form">
            <button
              type="button"
              className="auth-secondary"
              onClick={() => handleSocial('google')}
              disabled={loading || socialLoading !== null}
            >
              <GoogleLogo className={styles.socialIcon} aria-hidden="true" />
              {socialLoading === 'google' ? 'Conectando ao Google…' : 'Entrar com Google'}
            </button>
            <button
              type="button"
              className="auth-secondary"
              onClick={() => handleSocial('apple')}
              disabled={loading || socialLoading !== null}
            >
              <AppleLogo className={styles.socialIcon} aria-hidden="true" />
              {socialLoading === 'apple' ? 'Conectando à Apple…' : 'Entrar com Apple'}
            </button>
            {(socialError || redirectLoginError) && (
              <p className="auth-error" role="alert">{socialError || redirectLoginError}</p>
            )}
          </div>
          <p className={styles.mobileSecurity}>
            <ShieldCheck aria-hidden="true" />
            Acesso seguro e seus dados sempre protegidos.
          </p>
        </div>

        <section className="auth-access">
          <div className="auth-access-header">
            <span className="subtle">Outras opções de acesso</span>
            <Link href={loginLinkWithRedirect('/forgot-password', redirectParam)} className="auth-link">
              Esqueci a senha
            </Link>
          </div>

          <div className="auth-access-list">
            <div className="auth-access-item">
              <div>
                <p className="auth-access-title">Personal</p>
                <p className="subtle">Conta profissional no painel web.</p>
              </div>
              <div className="auth-access-actions">
                <Link href="/register-personal" className="auth-link auth-link-chip">
                  Criar conta de personal
                </Link>
              </div>
            </div>

            <div className="auth-access-item">
              <div>
                <p className="auth-access-title">Academia</p>
                <p className="subtle">Acesso de gestão para equipes e operação.</p>
              </div>
              <div className="auth-access-actions">
                <Link href={academyLogin} className="auth-link auth-link-chip">
                  Entrar
                </Link>
                <Link href="/register-academy" className="auth-link auth-link-chip">
                  Criar conta
                </Link>
              </div>
            </div>

            <div className="auth-access-item">
              <div>
                <p className="auth-access-title">Aluno</p>
                <p className="subtle">Acompanhe treinos, avaliações e documentos pelo portal.</p>
              </div>
              <div className="auth-access-actions">
                <Link href={studentLogin} className="auth-link auth-link-chip">
                  Entrar
                </Link>
                <Link href="/register-aluno" className="auth-link auth-link-chip">
                  Criar conta
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
      <p className={styles.mobileFooter}>
        Pessoas mais fortes
        <br />
        todos os dias
      </p>
    </div>
  );
}
