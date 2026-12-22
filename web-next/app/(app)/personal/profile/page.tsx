'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { firestoreService, type PersonalProfile } from '@/lib/services/firestoreService';
import { previewPersonalInvite } from '@/lib/services/personalInvite';
import styles from './page.module.css';

type ProfileCard = Omit<PersonalProfile, 'id' | 'uid' | 'codigoPersonal'> & { codigoPersonal?: string | number };
type ProfileState =
  | { status: 'ready'; profile: ProfileCard }
  | { status: 'missing' }
  | { status: 'error' };

function normalizeCode(value: unknown) {
  const code = String(value ?? '').trim();
  return /^\d{1,10}$/.test(code) && Number(code) > 0 ? String(Number(code)) : '';
}

function socialLink(value: unknown, network: 'instagram' | 'linkedin') {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  if (network === 'instagram' && /^@?[A-Za-z0-9_.]{1,30}$/.test(text)) {
    return 'https://www.instagram.com/' + text.replace(/^@/, '') + '/';
  }
  try {
    const url = new URL(text.includes('://') ? text : 'https://' + text);
    const host = network + '.com';
    if (url.protocol === 'https:' && !url.username && !url.password && (url.hostname === host || url.hostname === 'www.' + host)) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}

export default function PersonalProfilePage() {
  const { user, role } = useAuth();
  const params = useSearchParams();
  const rawCode = params.get('code')?.trim() || '';
  const rawId = params.get('id')?.trim() || '';
  const requestedId = rawId && !rawId.includes('/') && rawId.length <= 128 ? rawId : '';
  const requestedCode = normalizeCode(rawCode);
  const studentCode = role === 'aluno' ? normalizeCode(user?.codigoPersonal) : '';
  const isLinkedProfile = role === 'aluno' && (rawId
    ? Boolean(requestedId && requestedId === user?.personalAccountId)
    : !rawCode || Boolean(studentCode && requestedCode === studentCode));
  const ownProfile = (role === 'personal' || role === 'professor') &&
    ((!rawId && !rawCode) || Boolean(requestedId && requestedId === user?.uid));
  const personalId = isLinkedProfile ? user?.personalAccountId : ownProfile ? user?.uid : requestedId;
  const code = isLinkedProfile ? studentCode : requestedCode;

  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data: ProfileState } | null>(null);
  const requestKey = JSON.stringify([user?.uid, personalId, code, retry]);
  const hasTarget = Boolean(personalId || code);
  const state = result?.key === requestKey ? result.data : null;

  useEffect(() => {
    if (!personalId && !code) return;
    let current = true;
    async function load() {
      try {
        if (personalId) {
          const profile = await firestoreService.getPersonalProfileById(personalId);
          if (current) setResult({ key: requestKey, data: profile ? { status: 'ready', profile } : { status: 'missing' } });
          return;
        }
        const preview = await previewPersonalInvite(code);
        if (current) {
          setResult({
            key: requestKey,
            data: { status: 'ready', profile: {
              displayName: preview.displayName,
              especializacao: preview.specialization,
              codigoPersonal: preview.code,
            } },
          });
        }
      } catch (error) {
        const missing = typeof error === 'object' && error && 'code' in error && error.code === 'functions/not-found';
        if (current) setResult({ key: requestKey, data: { status: missing ? 'missing' : 'error' } });
      }
    }
    void load();
    return () => { current = false; };
  }, [personalId, code, requestKey]);

  const profile = state?.status === 'ready' ? state.profile : null;
  const city = [profile?.cidade, profile?.estado].filter(Boolean).join(' · ');
  const instagram = socialLink(profile?.instagram, 'instagram');
  const linkedin = socialLink(profile?.linkedin, 'linkedin');
  const profileCode = normalizeCode(profile?.codigoPersonal) || code;
  const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <PageShell
      title={isLinkedProfile ? 'Seu personal' : 'Perfil do personal'}
      breadcrumbs={[{ label: 'Início', href: '/app' }]}
    >
      {!hasTarget && (
        <section className="card">
          <h2>{rawCode || rawId ? 'Link de perfil inválido' : isLinkedProfile ? 'Você ainda não tem um personal vinculado' : 'Escolha um personal'}</h2>
          <Link className="button secondary" href={isLinkedProfile ? '/personal/change-code' : '/mh-agenda-fit'}>
            {isLinkedProfile ? 'Adicionar código' : 'Encontrar personal'}
          </Link>
        </section>
      )}
      {hasTarget && !state && <p className="card" role="status">Buscando perfil…</p>}
      {state?.status === 'missing' && (
        <section className="card">
          <h2>Perfil indisponível</h2>
          <p>{isLinkedProfile ? 'Confira o vínculo no seu cadastro.' : 'Este link não corresponde a um perfil disponível.'}</p>
          <Link className="button secondary" href={isLinkedProfile ? '/personal/change-code' : '/mh-agenda-fit'}>
            {isLinkedProfile ? 'Ver vínculo' : 'Voltar à lista de profissionais'}
          </Link>
        </section>
      )}
      {state?.status === 'error' && (
        <section className="card" role="alert">
          <h2>Não foi possível abrir o perfil</h2>
          <p>{isLinkedProfile ? 'O vínculo continua salvo na sua conta. Tente carregar o perfil novamente.' : 'Tente carregar o perfil novamente.'}</p>
          <button className="button secondary" type="button" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</button>
        </section>
      )}
      {profile && (
        <div className={styles.profile}>
          <section className={`card ${styles.identity}`} aria-label="Dados do personal">
            {profile.photoUrl ? (
              <img className={styles.avatar} src={profile.photoUrl} alt="" />
            ) : (
              <span className={styles.avatar} aria-hidden="true">{profile.displayName.trim().charAt(0).toUpperCase() || 'P'}</span>
            )}
            <div className={styles.details}>
              <h2>{profile.displayName}</h2>
              {profile.especializacao && <p>{profile.especializacao}</p>}
              {city && <p>{city}</p>}
              {profileCode && <p className="subtle">Código {profileCode}</p>}
            </div>
            {isLinkedProfile && (
              <div className={styles.links}>
                <Link className="button primary" href="/chat">Abrir conversas</Link>
                {user?.personalAccountId && <Link className="button secondary" href="/schedule/create">Solicitar horário</Link>}
              </div>
            )}
            {ownProfile && <Link className="button secondary" href="/profile/edit">Editar perfil</Link>}
          </section>
          {profile.bio && <section className="card"><h3>Sobre</h3><p className={styles.bio}>{profile.bio}</p></section>}
          {Boolean(profile.servicos?.length) && (
            <section className="card">
              <h3>Serviços</h3>
              <ul className={styles.services}>
                {profile.servicos?.map((service, index) => (
                  <li key={`${service.servicos}-${index}`}>
                    <strong>{service.servicos}</strong>
                    {typeof service.valor === 'number' && Number.isFinite(service.valor) && <span>{currency.format(service.valor)}</span>}
                    {service.descricao && <p>{service.descricao}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!isLinkedProfile && !ownProfile && (
            <Link className="button secondary" href="/mh-agenda-fit">Voltar à lista de profissionais</Link>
          )}
          {(instagram || linkedin) && (
            <section className="card">
              <h3>Redes sociais</h3>
              <div className={styles.links}>
                {instagram && <a className="button secondary" href={instagram} target="_blank" rel="noopener noreferrer">Instagram</a>}
                {linkedin && <a className="button secondary" href={linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
              </div>
            </section>
          )}
        </div>
      )}
    </PageShell>
  );
}
