'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { loginLinkWithRedirect } from '@/lib/authRedirect';
import styles from '../responsive-auth.module.css';

const loginPaths = new Map([
  ['academy', '/academy-login'],
  ['personal', '/personal-login'],
  ['student', '/login-aluno'],
]);

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={null}>
      <RecoveryForm />
    </Suspense>
  );
}

function RecoveryForm() {
  const { resetPassword } = useAuth();
  const params = useSearchParams();
  const loginPath = loginPaths.get(params.get('from') || '') ?? '/login';
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setReady(true);
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    const address = email.trim();
    if (!address) {
      setError('Informe seu e-mail.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(address)) {
      setError('E-mail inválido.');
      return;
    }
    setError('');
    setSent(false);
    setLoading(true);
    const result = await resetPassword(address);
    setLoading(false);
    if (result.success) {
      setSent(true);
    } else {
      setError(result.error || 'Erro ao enviar link.');
    }
  };

  return (
    <div className={`auth-card ${styles.responsiveAuthCard}`}>
      <div className="auth-card-header">
        <h1>Recuperar senha</h1>
        {!sent && <p className="subtle">Informe o e-mail da sua conta para receber o link de recuperação.</p>}
      </div>
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <label className="auth-field">
          <span>E-mail</span>
          <input
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder="seu@email.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setSent(false);
              setError('');
            }}
            disabled={!ready || loading}
            className="auth-input"
          />
        </label>
        {sent && (
          <p className="auth-success" role="status">
            Solicitação enviada. Confira a caixa de entrada e a pasta de spam.
          </p>
        )}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button type="submit" className="auth-submit" disabled={!ready || loading}>
          {loading ? 'Enviando…' : sent ? 'Reenviar link' : 'Enviar link'}
        </button>
      </form>
      <div className="auth-links auth-links--account">
        <Link href={loginLinkWithRedirect(loginPath, params.get('redirect'))} className="auth-link">
          Voltar para o login
        </Link>
      </div>
    </div>
  );
}
