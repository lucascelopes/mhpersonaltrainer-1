'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { firestoreService, type Aluno } from '@/lib/services/firestoreService';
import { calculateBodyCompositionFromSkinfolds, createPhysicalTestEvaluation, getSkinfoldProtocolDobras, SKINFOLD_PROTOCOL_OPTIONS } from '@/lib/services/evaluations';
import type { BodyComposition, SkinFolds, SkinfoldProtocolId } from '@/lib/types/evaluation';

const folds: (keyof SkinFolds)[] = ['triceps','biceps','subescapular','suprailiacas','abdominal','peitoral','coxaMedial','axilarMedia','panturrilhaMedial'];
export default function PhysicalEvaluationEditor({ onSaved, onTarget }: { onSaved: () => void; onTarget: (id: string) => void }) {
  const { user, role } = useAuth();
  const [students, setStudents] = useState<Aluno[]>([]);
  const [target, setTarget] = useState('');
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<'masculino' | 'feminino'>('masculino');
  const [protocol, setProtocol] = useState<SkinfoldProtocolId>('pollock_1984_7');
  const [values, setValues] = useState<Partial<Record<keyof SkinFolds, string>>>({});
  const [result, setResult] = useState<BodyComposition | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    if (role === 'professor' && user?.uid) void firestoreService.getAlunosDoPersonal(user.uid).then(rows => { if (active) setStudents(rows); });
    return () => { active = false; };
  }, [role, user?.uid]);
  useEffect(() => { setResult(null); }, [weight, height, age, sex, protocol, values]);
  if (!user || role === 'aluno') return null;
  const number = (s: string) => Number(s.replace(',', '.'));
  const calculate = () => {
    const dobras: SkinFolds = {};
    for (const key of folds) if (values[key]) dobras[key] = number(values[key]!);
    if (!(number(weight) > 0 && number(height) > 0 && number(age) > 0) ||
      getSkinfoldProtocolDobras(protocol, sex).some(key => !(Number(dobras[key]) > 0))) {
      setMessage('Preencha peso, altura, idade e todas as dobras do protocolo.'); return;
    }
    const composition = calculateBodyCompositionFromSkinfolds(number(weight), number(height), number(age), sex, dobras, { protocolo: protocol });
    setResult(composition); setMessage(composition ? '' : 'Não foi possível calcular com estas medidas.');
  };
  const save = async () => {
    const owner = role === 'professor' ? target : user.uid;
    if (!owner || !result) { setMessage('Selecione o aluno e calcule o resultado.'); return; }
    setSaving(true);
    const response = await createPhysicalTestEvaluation({ userId: owner, personalId: user.uid, type: 'fisica', status: 'concluida', date: new Date(), idade: number(age), sexo: sex, composicaoCorporal: result, testes: [] });
    setSaving(false); setMessage(response.error || 'Avaliação salva.'); if (!response.error) onSaved();
  };
  return <section className="card evaluation-section">
    {role === 'professor' && <label>Aluno<select value={target} onChange={e => { setTarget(e.target.value); onTarget(e.target.value); }}><option value="">Selecione</option>{students.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></label>}
    <div className="evaluation-field-grid">
      <label>Peso (kg)<input value={weight} onChange={e => setWeight(e.target.value)} /></label>
      <label>Altura (cm)<input value={height} onChange={e => setHeight(e.target.value)} /></label>
      <label>Idade<input value={age} onChange={e => setAge(e.target.value)} /></label>
      <label>Sexo<select value={sex} onChange={e => setSex(e.target.value as typeof sex)}><option value="masculino">Masculino</option><option value="feminino">Feminino</option></select></label>
      <label>Protocolo<select value={protocol} onChange={e => setProtocol(e.target.value as SkinfoldProtocolId)}>{SKINFOLD_PROTOCOL_OPTIONS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
      {getSkinfoldProtocolDobras(protocol, sex).map(key => <label key={key}>{key} (mm)<input value={values[key] || ''} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} /></label>)}
    </div>
    <button className="button" onClick={calculate}>Calcular</button>
    {result && <><dl>{Object.entries(result).filter(([, v]) => typeof v === 'number').map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl><button className="button" disabled={saving} onClick={() => void save()}>Salvar avaliação</button></>}
    {message && <p role="status">{message}</p>}
  </section>;
}
