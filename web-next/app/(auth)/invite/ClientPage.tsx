'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import PersonalInviteCodeForm from '@/components/PersonalInviteCodeForm';
import { useAuth } from '@/lib/auth';
import { claimPersonalInvite, inviteErrorMessage, parsePersonalInviteCode, previewPersonalInvite, registerStudentWithInvite } from '@/lib/services/personalInvite';
import styles from './ClientPage.module.css';
import responsiveStyles from '../responsive-auth.module.css';

type InvitePreview = Awaited<ReturnType<typeof previewPersonalInvite>>;

type InviteLookup = { code: string; viewerUid: string; profile: InvitePreview | null; error: string; retryable: boolean };

export default function InvitePage() {
  const { login, logout, isAuthenticated, isLoading, role, user, refreshUser } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const code = searchParams.get('code')?.trim() ?? '';
  const codigoPersonal = parsePersonalInviteCode(code);
  const [lookup, setLookup] = useState<InviteLookup | null>(null);
  const [profileAttempt, setProfileAttempt] = useState(0);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [changedLookup, setChangedLookup] = useState<InviteLookup | null>(null);
  const submitting = useRef(false);

  const viewerUid = user?.uid || '';
  const currentLookup = lookup?.code === code && lookup.viewerUid === viewerUid ? lookup : null;
  const profile = currentLookup?.profile ?? null;
  const inviteChanged = Boolean(currentLookup && changedLookup === currentLookup);
  const profileLoading = codigoPersonal !== null && !currentLookup;
  const profileError = codigoPersonal === null
    ? (code ? 'Código do convite inválido.' : '')
    : currentLookup?.error ?? '';
  const alreadyLinked = profile?.alreadyLinked === true;
  const loginHref = code && codigoPersonal !== null
    ? `/login-aluno?redirect=${encodeURIComponent(`/invite?code=${codigoPersonal}`)}`
    : '/login-aluno';

  useEffect(() => {
    setError('');
    if (codigoPersonal === null) return;
    let active = true;
    previewPersonalInvite(String(codigoPersonal)).then((result) => {
      if (active) setLookup({ code, viewerUid, profile: result, error: '', retryable: false });
    }).catch((lookupError) => {
      if (!active) return;
      const errorCode = String(lookupError?.code || '');
      setLookup({
        code, viewerUid, profile: null, error: inviteErrorMessage(lookupError),
        retryable: !['functions/not-found', 'functions/invalid-argument', 'functions/failed-precondition'].includes(errorCode),
      });
    });
    return () => { active = false; };
  }, [code, codigoPersonal, profileAttempt, viewerUid]);

  function reviewInvite() {
    setError('');
    setChangedLookup(null);
    setLookup(null);
    setProfileAttempt((value) => value + 1);
  }

  function showInviteError(inviteError: unknown) {
    setError(inviteErrorMessage(inviteError));
    if (typeof inviteError === 'object' && inviteError && 'details' in inviteError) {
      const details = inviteError.details;
      if (typeof details === 'object' && details && 'reason' in details && details.reason === 'invite-changed') {
        setChangedLookup(currentLookup);
      }
    }
  }

  const validate = () => {
    if (!code || codigoPersonal === null) {
      setError('Código do convite não encontrado.');
      return false;
    }
    if (!profile) {
      setError(profileError || 'Personal não encontrado.');
      return false;
    }
    if (name.trim().length < 2) {
      setError('Informe seu nome completo.');
      return false;
    }
    if (!email.trim()) {
      setError('E-mail obrigatório.');
      return false;
    }
    if (!/\S+@\S+\.\S+/.test(email.trim())) {
      setError('E-mail inválido.');
      return false;
    }
    if (!password) {
      setError('Senha obrigatória.');
      return false;
    }
    if (password.length < 6 || password.length > 128) {
      setError('A senha deve ter entre 6 e 128 caracteres.');
      return false;
    }
    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return false;
    }
    setError('');
    return true;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || inviteChanged) return;
    if (!validate()) return;
    submitting.current = true;
    setLoading(true);
    try {
      await registerStudentWithInvite({
        code: String(codigoPersonal), name: name.trim(), email: email.trim(), password,
        ...(profile?.inviteVersion ? { inviteVersion: profile.inviteVersion } : {}),
      });
      const result = await login(email.trim(), password);
      if (result.success) {
        setSuccess(true);
        router.replace('/app');
      } else {
        setSuccess(true);
        setError('Conta criada. Entre com seu e-mail e senha para continuar.');
      }
    } catch (registrationError) {
      showInviteError(registrationError);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  const handleClaim = async () => {
    if (submitting.current || !profile || role !== 'aluno' || !codigoPersonal || alreadyLinked || inviteChanged) return;
    submitting.current = true;
    setLoading(true);
    setError('');
    try {
      await claimPersonalInvite(String(codigoPersonal), profile.inviteVersion);
      await refreshUser();
      router.replace('/app');
    } catch (claimError) {
      showInviteError(claimError);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setSwitchingAccount(true);
    setError('');
    try {
      const result = await logout();
      if (result.success) router.replace(loginHref);
      else setError('Não foi possível sair da conta. Tente novamente.');
    } finally {
      submitting.current = false;
      setSwitchingAccount(false);
    }
  };

  return (
    <div className={`auth-card auth-card--student ${responsiveStyles.responsiveAuthCard}`}>
      <div className="auth-card-header">
        <h1>Convite do personal</h1>
        <p className="subtle">
          {profile ? 'Confira o personal ao qual sua conta será vinculada.' : 'Use o código que seu personal compartilhou.'}
        </p>
      </div>

      {profileLoading && <p className="subtle" role="status">Consultando convite…</p>}
      {profileError && <p className="auth-error" role="alert">{profileError}</p>}
      {currentLookup?.retryable && (
        <button type="button" className={`auth-secondary ${styles.retry}`} onClick={reviewInvite}>
          Tentar carregar convite novamente
        </button>
      )}
      {inviteChanged && (
        <div>
          <p className="auth-error" role="alert">{error}</p>
          <button type="button" className={`auth-secondary ${styles.retry}`} onClick={reviewInvite}>Conferir personal do convite</button>
        </div>
      )}
      {profile && (
        <div className="invite-personal">
          <div className="invite-personal-avatar">
            <span>{profile.displayName?.charAt(0).toUpperCase() || 'P'}</span>
          </div>
          <div className="invite-personal-meta">
            <strong>{profile.displayName}</strong>
            <span>{profile.specialization || 'Personal trainer'}</span>
            <span className="invite-personal-code">
              Código {profile.code}
            </span>
          </div>
        </div>
      )}

      {profileLoading ? null : !profile ? (
        <div className={styles.existing}>
          <PersonalInviteCodeForm buttonClassName="auth-submit" />
          {!isAuthenticated && <Link href="/register-aluno" className={`auth-link ${styles.back}`}>Criar conta sem convite</Link>}
          <Link href={isAuthenticated ? '/app' : loginHref} className={`auth-link ${styles.back}`}>
            {isAuthenticated ? 'Voltar ao painel' : 'Entrar como aluno'}
          </Link>
        </div>
      ) : isLoading ? (
        <p className="subtle" role="status">Verificando sua conta...</p>
      ) : isAuthenticated ? (
        <div className={styles.existing}>
          <p className="subtle">Conta conectada: <strong>{user?.displayName || user?.email || 'Aluno'}</strong></p>
          {role !== 'aluno' ? (
            <p className="auth-error" role="alert">Este convite é exclusivo para contas de aluno.</p>
          ) : user?.acessoSuspenso ? (
            <p className="auth-error" role="alert">Seu acesso está suspenso. Fale com o suporte para verificar sua conta.</p>
          ) : alreadyLinked ? (
            <p role="status">Sua conta já está vinculada a este personal.</p>
          ) : (
            <>
              <p className="subtle">
                {user?.personalAccountId
                  ? 'Se este convite for de outro personal, a confirmação substituirá seu vínculo atual.'
                  : 'Confirme para vincular sua conta de aluno a este personal.'}
              </p>
              <button type="button" className="auth-submit" onClick={handleClaim} disabled={loading || switchingAccount || profileLoading || !profile || inviteChanged}>
                {loading ? 'Vinculando...' : 'Vincular convite à minha conta'}
              </button>
            </>
          )}
          {error && !inviteChanged && <p className="auth-error" role="alert">{error}</p>}
          <button type="button" className="auth-secondary" onClick={handleSwitchAccount} disabled={loading || switchingAccount}>
            {switchingAccount ? 'Saindo da conta…' : 'Entrar com outra conta'}
          </button>
          {!alreadyLinked && <Link href="/invite" className={`auth-link ${styles.back}`}>Usar outro código</Link>}
          <Link href="/app" className={`auth-link ${styles.back}`}>Voltar ao painel</Link>
        </div>
      ) : (
        <>
          <div className={styles.inviteLogin}>
            <Link href={loginHref} className="auth-secondary">Já tenho conta de aluno</Link>
          </div>
          <form className="auth-form" aria-label="Criar conta de aluno" onSubmit={handleSubmit} noValidate>
            <h2 className={styles.joinHeading}>Criar conta de aluno</h2>
            <label className="auth-field">
              <span>Nome completo</span>
              <input
                type="text"
                autoComplete="name"
                placeholder="Seu nome"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="auth-input"
              />
            </label>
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
              <input
                type="password"
                autoComplete="new-password"
                placeholder="********"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="auth-input"
              />
            </label>
            <label className="auth-field">
              <span>Confirmar senha</span>
              <input
                type="password"
                autoComplete="new-password"
                placeholder="********"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="auth-input"
              />
            </label>
            {error && !inviteChanged && <p className="auth-error" role="alert">{error}</p>}
            {success ? (
              <button type="button" className="auth-submit" onClick={() => router.replace(loginHref)}>
                Ir para o login
              </button>
            ) : (
              <button type="submit" className="auth-submit" disabled={loading || profileLoading || !profile || inviteChanged}>
                {loading ? 'Salvando...' : 'Criar conta'}
              </button>
            )}
          </form>
        </>
      )}

      {profile && !isLoading && !isAuthenticated && <div className={`auth-links ${styles.links}`}>
        <Link href="/register-aluno" className="auth-link">
          Criar conta sem convite
        </Link>
      </div>}
    </div>
  );
}
