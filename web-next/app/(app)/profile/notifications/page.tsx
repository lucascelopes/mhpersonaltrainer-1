'use client';

import { useState, type FormEvent } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import Link from 'next/link';
import PageShell from '@/components/PageShell';
import { useAuth } from '@/lib/auth';
import { db } from '@/lib/firebaseClient';
import { useDocumentData } from '@/lib/firestoreHooks';
import { isNotificationTime, readNotificationPreferences, type NotificationPreferences } from '@/lib/notificationPreferences';
import styles from './page.module.css';

function Preference({ checked, label, hint, onChange }: {
  checked: boolean;
  label: string;
  hint: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.preference}>
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

export default function NotificationsProfilePage() {
  const { user, role } = useAuth();
  const uid = user?.uid || '';
  const { data, loading, error } = useDocumentData<Record<string, unknown>>(uid ? ['users', uid] : []);
  const [draft, setDraft] = useState<Partial<NotificationPreferences>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const form = { ...readNotificationPreferences(data), ...draft };
  const isStudent = role === 'aluno';
  const canUseBrowserAlerts = typeof Notification !== 'undefined';

  function change<K extends keyof NotificationPreferences>(key: K, value: NotificationPreferences[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFeedback(null);
  }

  async function changeBrowserAlerts(enabled: boolean) {
    if (enabled && Notification.permission !== 'granted') {
      try {
        if (await Notification.requestPermission() !== 'granted') {
          setFeedback({ text: 'Libere as notificações nas configurações do navegador para usar este canal.', error: true });
          return;
        }
      } catch {
        setFeedback({ text: 'O navegador não conseguiu liberar as notificações.', error: true });
        return;
      }
    }
    change('notificationsPushWeb', enabled);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!uid || !data || error || saving || Object.keys(draft).length === 0) return;
    if (
      form.notificationsQuietHours &&
      (!isNotificationTime(form.notificationsQuietStart) ||
        !isNotificationTime(form.notificationsQuietEnd) ||
        form.notificationsQuietStart === form.notificationsQuietEnd)
    ) {
      setFeedback({ text: 'Informe horários diferentes para o início e o fim do horário de silêncio.', error: true });
      return;
    }
    if (!navigator.onLine) {
      setFeedback({ text: 'Sem conexão. Reconecte-se para salvar suas preferências.', error: true });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', uid), { ...draft, notificationsUpdatedAt: serverTimestamp() });
      setDraft({});
      setFeedback({ text: 'Preferências salvas.', error: false });
    } catch {
      setFeedback({ text: 'Não foi possível salvar. Suas alterações continuam nesta tela.', error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageShell
      title="Preferências de notificação"
      description="Escolha quando receber avisos na tela. Os avisos continuam disponíveis na central."
      breadcrumbs={[{ label: 'Perfil', href: '/profile' }]}
    >
      {loading && !data ? (
        <p className="card" role="status">Buscando suas preferências…</p>
      ) : error || !data ? (
        <p className="card" role="alert">Não foi possível carregar suas preferências. Atualize a página para tentar novamente.</p>
      ) : (
        <form className={styles.form} onSubmit={save}>
          <fieldset className={styles.card} disabled={saving}>
            <legend>Avisos no portal</legend>
            <Preference checked={form.notificationsEnabled} label="Avisos na tela" hint="Controla os avisos no portal e no navegador. Alertas de segurança continuam visíveis." onChange={(value) => change('notificationsEnabled', value)} />
            <fieldset className={styles.choices} disabled={!form.notificationsEnabled} aria-label="Tipos de aviso">
              <Preference checked={form.notificationsWorkout} label="Treinos" hint={isStudent ? 'Avisos sobre seus treinos.' : 'Avisos relacionados aos treinos.'} onChange={(value) => change('notificationsWorkout', value)} />
              <Preference checked={form.notificationsAgenda} label="Agenda" hint={isStudent ? 'Avisos sobre seus compromissos.' : 'Avisos da sua agenda de atendimentos.'} onChange={(value) => change('notificationsAgenda', value)} />
              <Preference checked={form.notificationsSystem} label="Comunicados do portal" hint="Atualizações e avisos de funcionamento." onChange={(value) => change('notificationsSystem', value)} />
              <Preference checked={form.notificationsProduct} label="Novidades e promoções" hint="Novos recursos e ofertas do MH Personal." onChange={(value) => change('notificationsProduct', value)} />
            </fieldset>
          </fieldset>

          <fieldset className={styles.card} disabled={saving}>
            <legend>Quando receber</legend>
            {canUseBrowserAlerts && (
              <fieldset className={styles.choices} disabled={!form.notificationsEnabled} aria-label="Canal de aviso">
                <Preference checked={form.notificationsPushWeb && Notification.permission === 'granted'} label="Avisos do navegador" hint="Exibe avisos quando o portal está aberto em segundo plano." onChange={(value) => void changeBrowserAlerts(value)} />
              </fieldset>
            )}
            <fieldset className={styles.choices} disabled={!form.notificationsEnabled} aria-label="Horário de silêncio">
              <Preference checked={form.notificationsQuietHours} label="Horário de silêncio" hint="Pausa avisos comuns pelo horário local do dispositivo." onChange={(value) => change('notificationsQuietHours', value)} />
              {form.notificationsQuietHours && (
                <div className={styles.timeGrid}>
                  <label>Início<input type="time" required value={form.notificationsQuietStart} onChange={(event) => change('notificationsQuietStart', event.target.value)} /></label>
                  <label>Fim<input type="time" required value={form.notificationsQuietEnd} onChange={(event) => change('notificationsQuietEnd', event.target.value)} /></label>
                </div>
              )}
            </fieldset>
          </fieldset>
          <div className={styles.actions}>
            {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
            <button className="button primary" type="submit" disabled={saving || Object.keys(draft).length === 0}>{saving ? 'Salvando…' : 'Salvar preferências'}</button>
            <Link className="button secondary" href="/notifications">Ver central de notificações</Link>
          </div>
        </form>
      )}
    </PageShell>
  );
}
