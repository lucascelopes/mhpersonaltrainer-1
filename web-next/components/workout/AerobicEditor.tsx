'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { usePersonalStudentOptions } from '@/lib/hooks/usePersonalStudentOptions';
import { createAerobicWorkout, fetchAerobicWorkouts, updateAerobicWorkout } from '@/lib/services/workouts';
import { getCachedAerobicWorkouts, subscribeAerobicWorkouts } from '@/lib/userWorkoutsCache';
import type { AerobicWorkout } from '@/lib/types/workout';

export default function AerobicEditor({ onSaved }: { onSaved: (ownerId: string) => void }) {
  const { user, role } = useAuth();
  const students = usePersonalStudentOptions(user?.uid || '', role === 'professor');
  const [target, setTarget] = useState('');
  const [names, setNames] = useState('');
  const [warmup, setWarmup] = useState('');
  const [cooldown, setCooldown] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState<AerobicWorkout[]>(() => user?.uid && (role === 'professor' ? target : user.uid)
    ? getCachedAerobicWorkouts(user.uid, role === 'professor' ? target : user.uid)?.items || [] : []);
  const [editing, setEditing] = useState('');
  const owner = role === 'professor' ? target : user?.uid || '';
  useEffect(() => {
    let active = true;
    setEditing('');
    const cached = user?.uid && owner ? getCachedAerobicWorkouts(user.uid, owner) : null;
    setExisting(cached?.items || []);
    if (owner) void fetchAerobicWorkouts(owner).then(result => {
      if (active && result.data) setExisting(result.data);
    });
    const unsubscribe = user?.uid && owner ? subscribeAerobicWorkouts(user.uid, owner, (items) => {
      if (active) setExisting(items);
    }) : () => {};
    return () => { active = false; unsubscribe(); };
  }, [owner, user?.uid]);
  const selectRoutine = (id: string) => {
    setEditing(id);
    const row = existing.find(item => item.id === id);
    setNames(row?.items?.map(item => item.nome).join('\n') || row?.treinos?.join('\n') || '');
    setWarmup(row?.aquecimento || ''); setCooldown(row?.voltaacalma || ''); setNotes(row?.observacoes || '');
  };
  if (!user || role === 'aluno') return null;
  const save = async () => {
    const items = names.split('\n').map(nome => nome.trim()).filter(Boolean).map(nome => ({ nome }));
    if (!owner || !items.length) { setError('Selecione o aluno e informe ao menos uma atividade.'); return; }
    setSaving(true);
    const payload = { items, treino: items[0].nome, aquecimento: warmup, voltaacalma: cooldown, observacoes: notes };
    const result = editing ? await updateAerobicWorkout(owner, editing, payload) : await createAerobicWorkout(owner, payload);
    setSaving(false);
    if (result.error) { setError(result.error); return; }
    setNames(''); setWarmup(''); setCooldown(''); setNotes(''); setError(''); setEditing('');
    const refreshed = await fetchAerobicWorkouts(owner); setExisting(refreshed.data || []); onSaved(owner);
  };
  return <section className="card evaluation-section">
    <h3>Nova rotina aeróbica</h3>
    {role === 'professor' && <label>Aluno<select value={target} onChange={e => setTarget(e.target.value)}><option value="">Selecione</option>{students.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></label>}
    <label>Rotina<select value={editing} onChange={e => selectRoutine(e.target.value)}><option value="">Nova rotina</option>{existing.map(row => <option key={row.id} value={row.id}>{row.treino || row.id}</option>)}</select></label>
    <label>Atividades, uma por linha<textarea value={names} onChange={e => setNames(e.target.value)} /></label>
    <label>Aquecimento<input value={warmup} onChange={e => setWarmup(e.target.value)} /></label>
    <label>Volta à calma<input value={cooldown} onChange={e => setCooldown(e.target.value)} /></label>
    <label>Observações<textarea value={notes} onChange={e => setNotes(e.target.value)} /></label>
    <button className="button" disabled={saving} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar rotina'}</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
