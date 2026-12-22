'use client';

import { useRef, useState, type FormEvent } from 'react';
import { createAerobicWorkout, updateAerobicWorkout } from '@/lib/services/workouts';
import type { AerobicWorkout, AerobicWorkoutItem } from '@/lib/types/workout';
import styles from './AerobicEditor.module.css';

type Activity = Omit<AerobicWorkoutItem, 'duracaoMin'> & { key: number; minutes: string };

export default function AerobicEditor({ owner, routine, onSaved, onCancel }: {
  owner: string;
  routine?: AerobicWorkout;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const initialItems = routine?.items?.length ? routine.items : (routine?.treinos || []).map((nome): AerobicWorkoutItem => ({ nome }));
  const [activities, setActivities] = useState<Activity[]>(() => initialItems.length
    ? initialItems.map(({ duracaoMin, ...item }, key) => ({ ...item, key, minutes: String(duracaoMin ?? '').replace('.', ',') }))
    : [{ key: 0, nome: '', minutes: '' }]);
  const lastKey = useRef(initialItems.length || 1);
  const pending = useRef(false);
  const [warmup, setWarmup] = useState(routine?.aquecimento || '');
  const [cooldown, setCooldown] = useState(routine?.voltaacalma || '');
  const [notes, setNotes] = useState(routine?.observacoes || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const changeActivity = (key: number, changes: Partial<Activity>) => {
    setActivities((current) => current.map((item) => item.key === key ? { ...item, ...changes } : item));
    setError('');
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (!navigator.onLine) {
      setError('Sem conexão. Reconecte-se para salvar a rotina.');
      return;
    }
    const items: AerobicWorkoutItem[] = [];
    for (const activity of activities) {
      const nome = activity.nome.trim();
      if (!nome) {
        setError('Informe o nome de cada atividade.');
        return;
      }
      const minutes = activity.minutes.trim();
      const duration = minutes ? Number(minutes.replace(',', '.')) : null;
      if (duration !== null && (!/^\d+(?:[.,]\d+)?$/.test(minutes) || !Number.isFinite(duration) || duration <= 0)) {
        setError(`Informe uma duração maior que zero para ${nome}.`);
        return;
      }
      const item: AerobicWorkoutItem = { nome };
      if (duration !== null) item.duracaoMin = duration;
      if (activity.intensidade?.trim()) item.intensidade = activity.intensidade.trim();
      for (const key of ['series', 'repeticoes', 'carga'] as const) {
        if (activity[key] !== undefined) item[key] = activity[key];
      }
      items.push(item);
    }
    const payload = {
      items, treino: items[0].nome, aquecimento: warmup.trim(), voltaacalma: cooldown.trim(), observacoes: notes.trim(),
    };
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = routine
        ? await updateAerobicWorkout(owner, routine.id, payload)
        : await createAerobicWorkout(owner, payload);
      if (result.error) throw new Error(result.error);
      onSaved(routine ? 'Rotina atualizada.' : 'Rotina criada.');
    } catch {
      setError('Não foi possível salvar a rotina. Os dados continuam nesta tela.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <form className={`card ${styles.form}`} onSubmit={save}>
      <h2>{routine ? 'Editar rotina' : 'Nova rotina de cárdio'}</h2>
      <fieldset className={styles.fields} disabled={saving} aria-label="Prescrição de cárdio">
        <label>Aquecimento<input value={warmup} onChange={(event) => setWarmup(event.target.value)} /></label>
        {activities.map((activity, index) => (
          <fieldset key={activity.key} className={styles.activity}>
            <legend>Atividade {index + 1}</legend>
            <label>Nome da atividade
              <input required value={activity.nome} onChange={(event) => changeActivity(activity.key, { nome: event.target.value })} />
            </label>
            <div className={styles.metrics}>
              <label>Duração (min)
                <input inputMode="decimal" value={activity.minutes} onChange={(event) => changeActivity(activity.key, { minutes: event.target.value })} />
              </label>
              <label>Intensidade
                <input value={activity.intensidade || ''} onChange={(event) => changeActivity(activity.key, { intensidade: event.target.value })} />
              </label>
            </div>
            {activities.length > 1 && (
              <button type="button" className="button secondary" onClick={() => setActivities((current) => current.filter((item) => item.key !== activity.key))}>Remover atividade</button>
            )}
          </fieldset>
        ))}
        <button type="button" className="button secondary" onClick={() => {
          const key = lastKey.current++;
          setActivities((current) => [...current, { key, nome: '', minutes: '' }]);
        }}>Adicionar atividade</button>
        <label>Volta à calma<input value={cooldown} onChange={(event) => setCooldown(event.target.value)} /></label>
        <label>Observações<textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className="button primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar rotina'}</button>
        <button className="button secondary" type="button" onClick={onCancel} disabled={saving}>Cancelar</button>
      </div>
    </form>
  );
}
