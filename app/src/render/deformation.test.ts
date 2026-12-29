import { expect, test } from 'vitest';
import { chooseExaggeration } from './deformation';

const mesh = {
  nodes: new Float64Array([0, 0, 30, 0, 30, 40]),
  triangles: new Uint32Array([0, 1, 2]),
};
const moved = (x: number, y: number) => ({
  stress: new Float32Array(3),
  displacements: new Float64Array([0, 0, x, y, 0, 0]),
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
