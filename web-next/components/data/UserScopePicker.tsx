'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { useCollectionData, useUserScope } from '@/lib/firestoreHooks';
import { useAuth } from '@/lib/auth';
import styles from './UserScopePicker.module.css';

type DirectoryUser = {
  id: string;
  displayName?: string;
  display_name?: string;
  email?: string;
};

const normalize = (value: string) => value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const clean = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const nameOf = (profile: DirectoryUser) => clean(profile.displayName) || clean(profile.display_name) || clean(profile.email) || 'Cadastro sem nome';

type RecipientSelection = { id: string; onChange: (id: string) => void; disabled?: boolean };

export default function UserScopePicker({ selection }: { selection?: RecipientSelection } = {}) {
  const { role, user } = useAuth();
  if (role !== 'admin' || !user?.uid) return null;
  return <AdminScopePicker key={user.uid} selection={selection} />;
}

function AdminScopePicker({ selection }: { selection?: RecipientSelection }) {
  const { userId: scopeUid, setUserId } = useUserScope();
  const userId = selection?.id ?? scopeUid;
  const disabled = selection?.disabled ?? false;
  const inputId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [manualUid, setManualUid] = useState('');
  const term = normalize(query);
  const uid = manualUid.trim();
  const validUid = Boolean(uid && !uid.includes('/') && uid !== '.' && uid !== '..');
  const directory = useCollectionData<DirectoryUser>(term.length >= 2 || userId ? ['users'] : []);
  const selected = directory.data.find((profile) => profile.id === userId);
  const results = useMemo(() => term.length >= 2
    ? directory.data.filter((profile) =>
      [nameOf(profile), clean(profile.email), profile.id].some((value) => normalize(value).includes(term))
    ).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'pt-BR'))
    : [], [directory.data, term]);

  const select = (id: string) => {
    if (disabled) return;
    (selection?.onChange ?? setUserId)(id);
    setQuery('');
    setManualUid('');
    searchRef.current?.focus();
  };

  return (
    <section className={selection ? styles.picker : `card ${styles.picker}`} aria-label={selection ? 'Destinatário' : 'Filtro por usuário'}>
      <div className={styles.header}>
        <div className={styles.selection}>
          <strong>{selected ? nameOf(selected) : userId ? 'Cadastro selecionado' : selection ? 'Escolher destinatário' : 'Consultar um cadastro'}</strong>
          {userId && <span className="subtle">{clean(selected?.email) || userId}</span>}
        </div>
        {userId && (
          <button type="button" className="button secondary" disabled={disabled} onClick={() => select('')}>
            {selection ? 'Trocar destinatário' : 'Limpar filtro'}
          </button>
        )}
      </div>

      <label htmlFor={inputId} className={styles.label}>Buscar por nome ou e-mail</label>
      <input id={inputId} ref={searchRef} type="search" value={query} autoComplete="off"
        disabled={disabled} onChange={(event) => setQuery(event.target.value)} />

      {term.length >= 2 && (
        directory.error ? (
          <p className="subtle" role="alert">A busca de cadastros está indisponível.</p>
        ) : results.length > 0 ? (
          <>
            <ul className={styles.results} aria-label="Cadastros encontrados">
              {results.slice(0, 6).map((profile) => (
                <li key={profile.id}>
                  <button type="button" disabled={disabled} onClick={() => select(profile.id)}>
                    <strong>{nameOf(profile)}</strong>
                    <span>{clean(profile.email) || profile.id}</span>
                  </button>
                </li>
              ))}
            </ul>
            {results.length > 6 && <small className="subtle">Digite mais caracteres para refinar a busca.</small>}
          </>
        ) : (
          <p className="subtle" role="status">{directory.loading ? 'Buscando cadastros…' : 'Nenhum cadastro encontrado.'}</p>
        )
      )}

      <details className={styles.manual}>
        <summary>Usar UID</summary>
        <div className={styles.controls}>
          <input aria-label="UID do usuário" value={manualUid} autoComplete="off" placeholder="UID do usuário" disabled={disabled}
            onChange={(event) => setManualUid(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && validUid) {
                event.preventDefault();
                select(uid);
              }
            }} />
          <button type="button" className="button secondary" disabled={disabled || !validUid} onClick={() => select(uid)}>Aplicar UID</button>
        </div>
      </details>
    </section>
  );
}
