import type { BodyComposition, Circumferences, SkinFolds } from './types/evaluation';

export const skinfoldLabels: Record<keyof SkinFolds, string> = {
  triceps: 'Tríceps',
  biceps: 'Bíceps',
  subescapular: 'Subescapular',
  suprailiacas: 'Suprailíaca',
  abdominal: 'Abdominal',
  peitoral: 'Peitoral',
  coxaMedial: 'Coxa medial',
  axilarMedia: 'Axilar média',
  panturrilhaMedial: 'Panturrilha medial',
};

export const circumferenceLabels: Record<keyof Circumferences, string> = {
  pescoco: 'Pescoço',
  ombro: 'Ombro',
  torax: 'Tórax',
  cintura: 'Cintura',
  quadril: 'Quadril',
  bracoDireito: 'Braço direito',
  bracoEsquerdo: 'Braço esquerdo',
  antebracoDireito: 'Antebraço direito',
  antebracoEsquerdo: 'Antebraço esquerdo',
  punhoDireito: 'Punho direito',
  punhoEsquerdo: 'Punho esquerdo',
  coxaDireita: 'Coxa direita',
  coxaEsquerda: 'Coxa esquerda',
  panturrilhaDireita: 'Panturrilha direita',
  panturrilhaEsquerda: 'Panturrilha esquerda',
};

export const circumferenceFields = Object.keys(circumferenceLabels) as (keyof Circumferences)[];

const formatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export function formatPhysicalMetric(value: number, unit?: string): string {
  const formatted = unit === 'g/cm³'
    ? new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 }).format(value)
    : formatter.format(value);
  return formatted + (unit ? ' ' + unit : '');
}

export function physicalCompositionMetrics(composition?: BodyComposition, includeProtocolMetrics = false) {
  if (!composition) return [];
  const metrics: { label: string; value: number | undefined; unit?: string }[] = [
    { label: 'Gordura corporal estimada', value: composition.percentualGordura, unit: '%' },
    { label: 'Massa magra', value: composition.massaMagra, unit: 'kg' },
    { label: 'Massa gorda', value: composition.massaGorda, unit: 'kg' },
    { label: 'IMC', value: composition.imc },
    { label: 'Peso', value: composition.peso, unit: 'kg' },
    { label: 'Altura', value: composition.altura, unit: 'cm' },
  ];
  if (includeProtocolMetrics) {
    metrics.push(
      { label: 'Taxa metabólica basal estimada', value: composition.taxaMetabolicaBasal, unit: 'kcal/dia' },
      { label: 'Densidade corporal', value: composition.densidadeCorporal, unit: 'g/cm³' },
      {
        label: 'Gordura pelo cálculo de Siri',
        value: composition.densidadeCorporal && composition.percentualGorduraSiri !== composition.percentualGordura
          ? composition.percentualGorduraSiri
          : undefined,
        unit: '%',
      },
      { label: 'Gordura pelo cálculo de Brozek', value: composition.percentualGorduraBrozek, unit: '%' },
    );
  }
  return metrics.flatMap(({ label, value, unit }) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? [{ label, text: formatPhysicalMetric(value, unit) }]
      : []);
}
