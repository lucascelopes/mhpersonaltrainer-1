'use client';

import { useRef, useState, type FormEvent } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { useDocumentData } from '@/lib/firestoreHooks';
import type { User } from '@/lib/types/user';
import styles from './ProfileInfoEditor.module.css';

type EditorTab = 'personal' | 'professional';

type ProfileInfoEditorProps = {
  includeProfessionalFields?: boolean;
  initialTab?: EditorTab;
  variant?: 'card' | 'plain';
  additionalFields?: boolean;
};

type ProfileFormState = {
  displayName: string;
  phone: string;
  bio: string;
  cidade: string;
  estado: string;
  especializacao: string;
  cref: string;
  instagram: string;
  linkedin: string;
  objective: string;
};

const fields: Record<keyof ProfileFormState, string[]> = {
  displayName: ['display_name', 'displayName'],
  phone: ['phone_number', 'phoneNumber'],
  bio: ['bio'],
  cidade: ['cidade', 'city'],
  estado: ['estado', 'uf', 'state'],
  especializacao: ['especializacao'],
  cref: ['cref'],
  instagram: ['instagram'],
  linkedin: ['linkedin'],
  objective: ['objetivoNoApp'],
};

const toText = (value: unknown) => {
  if (value === undefined || value === null) return '';
  return String(value).trim();
};

const toSpecializationText = (value: unknown) => {
  if (Array.isArray(value)) {
    return value.map((item) => toText(item)).filter(Boolean).join(', ');
  }
  return toText(value);
};

export default function ProfileInfoEditor(props: ProfileInfoEditorProps) {
  const { user } = useAuth();
  if (!user?.uid) return null;
  return <OwnProfileEditor key={user.uid} user={user} {...props} />;
}

function OwnProfileEditor({
  user,
  includeProfessionalFields = false,
  initialTab = 'personal',
  variant = 'card',
  additionalFields = false,
}: ProfileInfoEditorProps & { user: User }) {
  const { data, error: profileError, refresh } = useDocumentData(['users', user.uid]);
  const [changes, setChanges] = useState<Partial<ProfileFormState>>({});
  const [activeTab, setActiveTab] = useState<EditorTab>(
    includeProfessionalFields && initialTab === 'professional' ? 'professional' : 'personal'
  );
  const [loading, setLoading] = useState(false);
  const pending = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const baseline: ProfileFormState = {
    displayName: toText(data?.display_name ?? data?.displayName ?? user.displayName),
    phone: toText(data?.phone_number ?? data?.phoneNumber ?? user.phoneNumber),
    bio: toText(data?.bio ?? user.bio),
    cidade: toText(data?.cidade ?? data?.city ?? user.cidade),
    estado: toText(data?.estado ?? data?.uf ?? data?.state ?? user.estado),
    especializacao: toSpecializationText(data?.especializacao ?? user.especializacao),
    cref: toText(data?.cref ?? user.cref),
    instagram: toText(data?.instagram ?? user.instagram),
    linkedin: toText(data?.linkedin ?? user.linkedin),
    objective: toText(data?.objetivoNoApp ?? user.objetivoNoApp),
  };
  const form = { ...baseline, ...changes };
  const editedFields = (Object.keys(changes) as (keyof ProfileFormState)[])
    .filter((field) => form[field].trim() !== baseline[field]);

  const setField =
    (field: keyof ProfileFormState) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setChanges((current) => ({ ...current, [field]: event.target.value }));
      setMessage('');
      setError('');
    };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current || !editedFields.length) return;
    setMessage('');
    setError('');
    if (!navigator.onLine) {
      setError('Sem conexão. Reconecte-se para salvar as alterações.');
      return;
    }
    const payload = Object.fromEntries(editedFields.flatMap((field) =>
      fields[field].map((alias) => [alias, form[field].trim()])));
    pending.current = true;
    setLoading(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), payload);
      setChanges({});
      setMessage('Informações atualizadas com sucesso.');
    } catch (saveError) {
      console.error('Erro ao salvar perfil:', saveError);
      setError('Não foi possível salvar agora. Tente novamente.');
    } finally {
      pending.current = false;
      setLoading(false);
    }
  };

  const showPersonalTab = !includeProfessionalFields || activeTab === 'personal';
  const showProfessionalTab = includeProfessionalFields && activeTab === 'professional';

  return (
    <div className={variant === 'card' ? `card ${styles.editor}` : styles.editor}>
      {includeProfessionalFields && (
        <div className={styles.tabs} role="group" aria-label="Seção de edição do perfil">
          <button
            type="button"
            aria-pressed={activeTab === 'personal'}
            className={`${styles.tabButton} ${activeTab === 'personal' ? styles.tabButtonActive : ''}`}
            onClick={() => setActiveTab('personal')}
          >
            Informações pessoais
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'professional'}
            className={`${styles.tabButton} ${activeTab === 'professional' ? styles.tabButtonActive : ''}`}
            onClick={() => setActiveTab('professional')}
          >
            Perfil profissional
          </button>
        </div>
      )}

      {profileError && (
        <div role="status">
          <p className="subtle">Não foi possível atualizar os dados do perfil.</p>
          <button type="button" className="button secondary" onClick={refresh}>Tentar consultar novamente</button>
        </div>
      )}
      <form className={styles.form} onSubmit={handleSubmit}>
        <fieldset className={styles.fields} disabled={loading}>
          {showPersonalTab && (
            <section className={styles.section}>
              <h3>Informações do usuário</h3>
              <div className={styles.fieldGrid}>
                {!additionalFields && (
                  <>
                    <label className={styles.field}>
                      <span>Nome completo</span>
                      <input type="text" value={form.displayName} onChange={setField('displayName')} placeholder="Seu nome" autoComplete="name" />
                    </label>
                    <label className={styles.field}>
                      <span>Telefone</span>
                      <input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={setField('phone')} placeholder="(11) 99999-9999" />
                    </label>
                  </>
                )}
                <label className={styles.field}>
                  <span>Cidade</span>
                  <input
                    type="text"
                    autoComplete="address-level2"
                    value={form.cidade}
                    onChange={setField('cidade')}
                    placeholder="São Paulo"
                  />
                </label>
                <label className={styles.field}>
                  <span>Estado</span>
                  <input
                    type="text"
                    autoComplete="address-level1"
                    value={form.estado}
                    onChange={setField('estado')}
                    placeholder="SP"
                  />
                </label>
              </div>
              <label className={styles.field}>
                <span>{additionalFields ? 'Objetivo' : 'Bio'}</span>
                <textarea
                  rows={4}
                  value={additionalFields ? form.objective : form.bio}
                  onChange={setField(additionalFields ? 'objective' : 'bio')}
                  placeholder={additionalFields ? 'O que você quer alcançar?' : 'Conte um pouco sobre você'}
                />
              </label>
            </section>
          )}
          {showProfessionalTab && (
            <section className={styles.section}>
              <h3>Dados profissionais</h3>
              <div className={styles.fieldGrid}>
                <label className={styles.field}>
                  <span>Especialidade</span>
                  <input
                    type="text"
                    value={form.especializacao}
                    onChange={setField('especializacao')}
                    placeholder="Hipertrofia, emagrecimento..."
                  />
                </label>
                <label className={styles.field}>
                  <span>Registro profissional</span>
                  <input
                    type="text"
                    value={form.cref}
                    onChange={setField('cref')}
                    placeholder="CREF 000000"
                  />
                </label>
                <label className={styles.field}>
                  <span>Instagram</span>
                  <input
                    type="text"
                    value={form.instagram}
                    onChange={setField('instagram')}
                    placeholder="@seuusuario"
                  />
                </label>
                <label className={styles.field}>
                  <span>LinkedIn</span>
                  <input
                    type="text"
                    value={form.linkedin}
                    onChange={setField('linkedin')}
                    placeholder="linkedin.com/in/seuusuario"
                  />
                </label>
              </div>
            </section>
          )}
        </fieldset>

        {message ? <p className={styles.success} role="status">{message}</p> : null}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        <div className={styles.actions}>
          <button className="button" type="submit" disabled={loading || !editedFields.length}>
            {loading ? 'Salvando…' : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </div>
  );
}
