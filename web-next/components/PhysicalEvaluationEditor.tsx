'use client';

import Link from 'next/link';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { calculateBodyCompositionFromSkinfolds, createPhysicalTestEvaluation, getSkinfoldProtocolDobras, getSkinfoldProtocolLabel, SKINFOLD_PROTOCOL_OPTIONS } from '@/lib/services/evaluations';
import { physicalCompositionMetrics, skinfoldLabels } from '@/lib/physicalEvaluationDisplay';
import type { BodyComposition, Circumferences, SkinFolds, SkinfoldEtnia, SkinfoldMaturacao, SkinfoldProtocolId } from '@/lib/types/evaluation';
import styles from './PhysicalEvaluationEditor.module.css';

const decimal = (value: string) => {
  const text = value.trim();
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : NaN;
};

export default function PhysicalEvaluationEditor({ owner }: { owner: string }) {
  const { user, role } = useAuth();
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<'masculino' | 'feminino' | ''>('');
  const [protocol, setProtocol] = useState<SkinfoldProtocolId>('pollock_1984_7');
  const [values, setValues] = useState<Partial<Record<keyof SkinFolds, string>>>({});
  const [waist, setWaist] = useState('');
  const [wrist, setWrist] = useState('');
  const [maturation, setMaturation] = useState<SkinfoldMaturacao | ''>('');
  const [ethnicity, setEthnicity] = useState<SkinfoldEtnia | ''>('');
  const [result, setResult] = useState<BodyComposition | null>(null);
  const [error, setError] = useState('');
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
  const errorId = useId();
  const [savedId, setSavedId] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const foldKeys = sex ? getSkinfoldProtocolDobras(protocol, sex) : [];
  const needsWaist = protocol === 'penrose_cote_2' || protocol === 'weltman_obesos_2';
  const needsWrist = protocol === 'penrose_cote_2';
  const foldSum = decimal(values.triceps || '') + decimal(values.subescapular || '');
  const needsMaturation = protocol === 'guedes_2_criancas' && sex === 'masculino' && foldSum <= 35;

  const hasPositiveMeasure = (value: number) => Number.isFinite(value) && value > 0;
  const requiredMeasurements: { key: keyof SkinFolds | 'waist' | 'wrist'; label: string; value: number }[] =
    foldKeys.map((key) => ({ key, label: skinfoldLabels[key], value: decimal(values[key] || '') }));
  if (needsWaist) requiredMeasurements.push({ key: 'waist', label: 'Cintura', value: decimal(waist) });
  if (needsWrist) requiredMeasurements.push({ key: 'wrist', label: 'Punho', value: decimal(wrist) });
  const incompleteMeasures = requiredMeasurements.filter(({ value }) => !hasPositiveMeasure(value));
  const field = (name: string) => ({
    name,
    'aria-invalid': invalidFields.includes(name) || undefined,
    'aria-describedby': invalidFields.includes(name) ? errorId : undefined,
  });

  function update(change: () => void) {
    change();
    setResult(null);
    setError('');
    setInvalidFields([]);
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || savedId) return;
    setResult(null);
    setError('');
    setInvalidFields([]);
    const peso = decimal(weight);
    const altura = decimal(height);
    const idade = decimal(age);
    const problems = [
      ...(!hasPositiveMeasure(peso) ? [{ key: 'weight', label: 'Peso' }] : []),
      ...(!hasPositiveMeasure(altura) ? [{ key: 'height', label: 'Altura' }] : []),
      ...(!Number.isInteger(idade) || idade <= 0 ? [{ key: 'age', label: 'Idade' }] : []),
      ...(!sex ? [{ key: 'sex', label: 'Sexo' }] : []),
    ];
    if (problems.length === 0 && needsWrist && sex !== 'masculino') {
      setError('O cálculo deste protocolo está disponível para sexo masculino. Selecione outro protocolo para continuar.');
      setInvalidFields(['protocol']);
      (event.currentTarget.elements.namedItem('protocol') as HTMLSelectElement | null)?.focus();
      return;
    }
    problems.push(...incompleteMeasures);
    if (needsMaturation && !maturation) problems.push({ key: 'maturation', label: 'Maturação' });
    if (needsMaturation && !ethnicity) problems.push({ key: 'ethnicity', label: 'Categoria do protocolo' });
    if (problems.length) {
      setError(`Preencha ou corrija ${problems.map(({ label }) => label).join(', ')}.`);
      setInvalidFields(problems.map(({ key }) => key));
      const first = event.currentTarget.elements.namedItem(problems[0].key);
      if (first instanceof HTMLElement) first.focus();
      return;
    }
    if (!sex) return;
    const folds: SkinFolds = {};
    for (const key of foldKeys) folds[key] = decimal(values[key] || '');
    const circumference: Circumferences = {};
    if (needsWaist) circumference.cintura = decimal(waist);
    if (needsWrist) circumference.punhoDireito = decimal(wrist);
    const measured = calculateBodyCompositionFromSkinfolds(peso, altura, idade, sex, folds, {
      protocolo: protocol,
      ...(needsWaist ? { circunferencias: circumference } : {}),
      ...(needsMaturation && maturation && ethnicity ? { maturacao: maturation, etnia: ethnicity } : {}),
    });
    if (!measured || !Number.isFinite(measured.percentualGordura) || !Number.isFinite(measured.imc)) {
      setError('Não foi possível calcular com estas medidas. Confira os valores informados.');
      return;
    }
    setResult(measured);
  }

  async function save() {
    if (!user || !owner || !result || !sex || pending.current || savedId) return;
    if (!navigator.onLine) {
      setError('Sem conexão. Reconecte-se para salvar o resultado.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await createPhysicalTestEvaluation({
        userId: owner, personalId: role === 'admin' ? undefined : user.uid, type: 'fisica',
        status: 'concluida', date: new Date(), idade: decimal(age), sexo: sex, composicaoCorporal: result, testes: [],
      });
      if (response.error || !response.data) throw new Error(response.error || 'Avaliação indisponível.');
      setSavedId(response.data.id);
    } catch {
      setError('Não foi possível salvar a avaliação. As medidas continuam nesta tela.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <form className={`card ${styles.form}`} onSubmit={calculate} noValidate>
      <h2>Calcular composição corporal</h2>
      <fieldset disabled={saving || Boolean(savedId)} className={styles.fields} aria-label="Dados da avaliação">
        <label>Peso (kg)<input required inputMode="decimal" {...field('weight')} value={weight} onChange={(event) => update(() => setWeight(event.target.value))} /></label>
        <label>Altura (cm)<input required inputMode="decimal" {...field('height')} value={height} onChange={(event) => update(() => setHeight(event.target.value))} /></label>
        <label>Idade (anos)<input required inputMode="numeric" {...field('age')} value={age} onChange={(event) => update(() => setAge(event.target.value))} /></label>
        <label>Sexo<select required {...field('sex')} value={sex} onChange={(event) => update(() => setSex(event.target.value as typeof sex))}>
          <option value="">Selecione</option><option value="masculino">Masculino</option><option value="feminino">Feminino</option>
        </select></label>
        <label className={styles.full}>Protocolo<select {...field('protocol')} value={protocol} onChange={(event) => update(() => setProtocol(event.target.value as SkinfoldProtocolId))}>
          {SKINFOLD_PROTOCOL_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        {requiredMeasurements.length > 0 && (
          <p className={`${styles.full} ${styles.requirements}`}>
            <strong>{foldKeys.length ? 'Dobras do protocolo' : 'Circunferências do protocolo'}</strong>
            <span>{requiredMeasurements.length - incompleteMeasures.length} de {requiredMeasurements.length} medidas preenchidas</span>
          </p>
        )}
        {foldKeys.map((key) => (
          <label key={key}>{skinfoldLabels[key]} (mm)
            <input required inputMode="decimal" {...field(key)} value={values[key] || ''} onChange={(event) =>
              update(() => setValues((current) => ({ ...current, [key]: event.target.value })))}
            />
          </label>
        ))}
        {needsWaist && <label>Cintura (cm)<input required inputMode="decimal" {...field('waist')} value={waist} onChange={(event) => update(() => setWaist(event.target.value))} /></label>}
        {needsWrist && <label>Punho (cm)<input required inputMode="decimal" {...field('wrist')} value={wrist} onChange={(event) => update(() => setWrist(event.target.value))} /></label>}
        {needsMaturation && <>
          <label>Maturação<select required {...field('maturation')} value={maturation} onChange={(event) => update(() => setMaturation(event.target.value as typeof maturation))}>
            <option value="">Selecione</option><option value="prepuber">Pré-púbere</option><option value="puber">Púbere</option><option value="pospuber">Pós-púbere</option>
          </select></label>
          <label>Categoria do protocolo<select required {...field('ethnicity')} value={ethnicity} onChange={(event) => update(() => setEthnicity(event.target.value as typeof ethnicity))}>
            <option value="">Selecione</option><option value="branco">Branca</option><option value="negro">Negra</option><option value="outro">Outra</option>
          </select></label>
        </>}
      </fieldset>
      {error && <p id={errorId} role="alert">{error}</p>}
      {!savedId && <button className="button secondary" type="submit" disabled={saving}>Calcular</button>}
      {result && (
        <section className={styles.result} aria-label="Resultado do cálculo">
          <h3>{getSkinfoldProtocolLabel(result.protocoloDobras)}</h3>
          <dl>{physicalCompositionMetrics(result).map(({ label, text }) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
          {savedId ? (
            <>
              <p role="status">Avaliação salva.</p>
              <div className={styles.actions}>
                <Link className="button primary" href={'/evaluations/' + encodeURIComponent(savedId) + '?type=fisica&studentId=' + encodeURIComponent(owner)}>Abrir avaliação</Link>
                <button className="button secondary" type="button" onClick={() => {
                  setSavedId('');
                  setResult(null);
                  setValues({});
                  setWaist('');
                  setWrist('');
                }}>Nova avaliação</button>
              </div>
            </>
          ) : <button className="button primary" type="button" disabled={saving} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar avaliação'}</button>}
        </section>
      )}
    </form>
  );
}
