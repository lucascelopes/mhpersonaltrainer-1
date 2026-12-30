import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changePrescribedWorkoutLoad,
  resolveWorkoutSetLoad,
  workoutLoadOverrideKey,
} from './workoutMetrics.ts';

const exercise = {
  exerciseId: 'row-1',
  nome: 'Remada',
  carga: '10 / 20 / 30',
  series: 3,
  repeticoes: 10,
  seriesDetalhes: [
    { carga: 10, repeticoes: 12, intervalo: 40 },
    { carga: 20, repeticoes: 10, intervalo: 45 },
    { carga: 30, repeticoes: 8, intervalo: 60 },
  ],
};

test('uses the prescribed load for each series before any manual edit', () => {
  assert.deepEqual([0, 1, 2].map((set) => resolveWorkoutSetLoad(exercise, set, {})), [10, 20, 30]);
});

test('applies an unloaded series without changing adjacent series or their details', () => {
  const overrides = { [workoutLoadOverrideKey(exercise, 1)]: 0 };
  assert.deepEqual([0, 1, 2].map((set) => resolveWorkoutSetLoad(exercise, set, overrides)), [10, 0, 30]);
  const updated = changePrescribedWorkoutLoad(exercise, 1, 0);
  assert.equal(updated.carga, '10 / 0 / 30');
  assert.deepEqual(updated.seriesDetalhes, [
    exercise.seriesDetalhes[0],
    { carga: 0, repeticoes: 10, intervalo: 45 },
    exercise.seriesDetalhes[2],
  ]);
  assert.equal(changePrescribedWorkoutLoad(exercise, 3, 40), undefined);
});

test('keeps exercise-level loads for older routines without detailed sets', () => {
  const legacy = { ...exercise, carga: '15,5', seriesDetalhes: undefined };
  assert.equal(resolveWorkoutSetLoad(legacy, 2, {}), 15.5);
  const overrides = { [workoutLoadOverrideKey(legacy, 0)]: 17 };
  assert.equal(resolveWorkoutSetLoad(legacy, 2, overrides), 17);
  assert.equal(changePrescribedWorkoutLoad(legacy, 2, 17).carga, 17);
});
