import { expect, test } from 'vitest';
import init, { handbook } from './pkg/bh_wasm.js';
import wasm from './pkg/bh_wasm_bg.wasm?inline';
import type { Handbook } from './types';

test('the core gives the numbers of the handbook under the names that the app reads', async () => {
  await init({ module_or_path: wasm });
  const book: Handbook = handbook({ anchors: [] });
  const { materials, joints, ...bonds } = book;
  expect(materials.map(({ id }) => id)).toEqual(['steel', 'concrete', 'timber', 'cable', 'soil']);
  for (const { id, onlyPulls, slidesAt, costPerVolume, ...numbers } of materials) {
    expect(onlyPulls).toBe(id === 'cable');
    if (id === 'soil') expect(slidesAt).toBeGreaterThan(0);
    else expect(slidesAt).toBeNull();
    expect(costPerVolume > 0).toBe(id !== 'soil');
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
