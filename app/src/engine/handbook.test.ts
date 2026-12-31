import { expect, test } from 'vitest';
import init, { handbook } from './pkg/bh_wasm.js';
import wasm from './pkg/bh_wasm_bg.wasm?inline';
import type { Handbook } from './types';

test('the core gives the numbers of the handbook under the names that the app reads', async () => {
  await init({ module_or_path: wasm });
  const book: Handbook = handbook({ anchors: [] });
  const { materials, ground, joints, ...bonds } = book;
  expect(materials.map(({ id }) => id)).toEqual(['steel', 'concrete', 'timber', 'cable']);
  expect(ground.map(({ id, slidesAt }) => [id, slidesAt !== null])).toEqual([
    ['soil', true],
    ['silt', true],
    ['rock', false],
  ]);
  for (const { id, onlyPulls, slidesAt, costPerVolume, ...numbers } of materials) {
    expect(onlyPulls).toBe(id === 'cable');
    expect(slidesAt).toBeNull();
    expect(costPerVolume).toBeGreaterThan(0);
    const { density, youngsModulus, tensileStrength, compressiveStrength, ductility } = numbers;
    for (const number of [density, youngsModulus, tensileStrength, compressiveStrength])
      expect(number).toBeGreaterThan(0);
    expect(ductility > 0).toBe(id === 'steel');
  }
  expect(joints.map(({ joint, costPerVolume }) => [joint.type, costPerVolume > 0])).toEqual([
    ['merged', true],
    ['bolted', true],
    ['glued', true],
    ['slide', true],
    ['separate', false],
  ]);
  for (const number of [bonds.glueStrength, bonds.anchorBoltStrength, bonds.fullStrengthOverlap])
    expect(number).toBeGreaterThan(0);
});
