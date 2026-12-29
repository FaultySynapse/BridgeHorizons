import { expect, test } from 'vitest';
import { chooseExaggeration, exaggerationUnderLoads } from './deformation';

const mesh = {
  nodes: new Float64Array([0, 0, 30, 0, 30, 40]),
  triangles: new Uint32Array([0, 1, 2]),
};
const moved = (x: number, y: number) => ({
  stress: new Float32Array(6),
  strain: new Float32Array(6),
  displacements: new Float64Array([0, 0, x, y, 0, 0]),
  weights: new Float32Array(),
  ground: new Float32Array(),
});

test('enlarges the largest movement to a share of the size, rounded down', () => {
  // The structure is 50 m from corner to corner, so a tenth of it is 5 m.
  expect(chooseExaggeration(mesh, moved(0.03, -0.04), 0.1)).toBe(100);
  expect(chooseExaggeration(mesh, moved(0, 0.02), 0.1)).toBe(200);
  expect(chooseExaggeration(mesh, moved(0, 0.006), 0.1)).toBe(500);
});

test('never shrinks movement, and copes with none', () => {
  expect(chooseExaggeration(mesh, moved(20, 0), 0.1)).toBe(1);
  expect(chooseExaggeration(mesh, moved(0, 0), 0.1)).toBe(1);
  expect(chooseExaggeration(mesh, moved(0, 1e-12), 0.1)).toBe(1);
  expect(chooseExaggeration(mesh, moved(Number.NaN, 0), 0.1)).toBe(1);
});

test('movement never shrinks on screen as a load gets heavier', () => {
  const shares = { usual: 0.1, most: 0.25 };
  // The usual share is 5 m of the 50 m, and the most is 12.5 m.
  const under = (y: number) => exaggerationUnderLoads(mesh, 0.05, moved(0, y), shares);
  expect(under(0.05)).toBe(100);
  expect(under(0.12)).toBe(100);
  let last = 0;
  for (let y = 0.05; y < 30; y *= 1.1) {
    const drawn = y * under(y);
    expect(drawn).toBeGreaterThanOrEqual(last - 1e-9);
    expect(drawn).toBeLessThanOrEqual(Math.max(12.5, y) + 1e-9);
    last = drawn;
  }
});
