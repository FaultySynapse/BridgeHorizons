import { expect, test } from 'vitest';
import { spotAt, valuesAt } from './spot';

/** A 2 m by 1 m rectangle of two triangles. */
const mesh = {
  nodes: new Float64Array([0, 0, 2, 0, 2, 1, 0, 1]),
  triangles: new Uint32Array([0, 1, 2, 0, 2, 3]),
};
const result = {
  stress: new Float32Array([0, 0, 0.5, 0, 0, 0.5, 1, 1]),
  strain: new Float32Array([0, 0, 0.25, 0, 0, 0.125, 0, 0]),
  displacements: new Float32Array([0, 0, 0, -0.5, 0, 0, 0, 0]),
  weights: new Float32Array(),
  ground: new Float32Array(),
};

test('finds the triangle, and blends between its nodes', () => {
  const spot = spotAt(
    mesh,
    new Map([
      [1, 0.5],
      [2, 0.25],
      [0, 0.25],
    ]),
    2,
  );
  expect(spot).toEqual({ triangle: 0, weights: [0.25, 0.5, 0.25], z: 2 });
  if (!spot) return;
  expect(valuesAt(spot, mesh, result, 2)).toEqual({
    x: 1.5,
    y: 0.25 - 0.5,
    tension: 0.25,
    compression: 0.125,
    longer: 0.125,
    shorter: 0.03125,
  });
});

test('a place on an edge has two nodes', () => {
  const mix = new Map([
    [2, 0.5],
    [3, 0.5],
  ]);
  expect(spotAt(mesh, mix, 0)).toEqual({ triangle: 1, weights: [0, 0.5, 0.5], z: 0 });
  expect(
    spotAt(
      mesh,
      new Map([
        [1, 0.5],
        [3, 0.5],
      ]),
      0,
    ),
  ).toBeNull();
});
