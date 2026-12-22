import type { BodyComposition, SkinFolds } from './types/evaluation';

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

const formatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export function formatPhysicalMetric(value: number, unit?: string): string {
  return formatter.format(value) + (unit ? ' ' + unit : '');
}

export function physicalCompositionMetrics(composition?: BodyComposition) {
  if (!composition) return [];
  const metrics: { label: string; value: number | undefined; unit?: string }[] = [
    { label: 'Gordura corporal estimada', value: composition.percentualGordura, unit: '%' },
    { label: 'Massa magra', value: composition.massaMagra, unit: 'kg' },
    { label: 'Massa gorda', value: composition.massaGorda, unit: 'kg' },
    { label: 'IMC', value: composition.imc },
    { label: 'Peso', value: composition.peso, unit: 'kg' },
    { label: 'Altura', value: composition.altura, unit: 'cm' },
  ];
  return metrics.flatMap(({ label, value, unit }) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? [{ label, text: formatPhysicalMetric(value, unit) }]
      : []);
}
