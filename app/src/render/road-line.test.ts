import { expect, test } from 'vitest';
import type { AnalysisMesh } from '../engine';
import { movedRamps, movedRoad, standingRamps, topsOf } from './road-line';

/** A block from 0 to 4 m with a hole from 1 to 3 m, and an end that leans outwards. */
const outline = new Float64Array([0, 0, 4, 0, 4.2, 2, 0, 2]);
const hole = new Float64Array([1, 0.5, 1, 1.5, 3, 1.5, 3, 0.5]);

/** The same ring the other way round. */
function reversed(ring: Float64Array<ArrayBuffer>) {
  const points = [];
  for (let i = 0; i < ring.length; i += 2) points.unshift(ring[i] ?? 0, ring[i + 1] ?? 0);
  return new Float64Array(points);
}

/** Each piece from left to right. */
function pieces(line: number[]) {
  const pieces = [];
  for (let i = 0; i < line.length; i += 4) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = line.slice(i, i + 4);
    pieces.push(x0 < x1 ? [x0, y0, x1, y1] : [x1, y1, x0, y0]);
  }
  return pieces;
}

test('finds the tops whichever way the rings go round', () => {
  const tops = [
    [0, 2, 4.2, 2],
    [1, 0.5, 3, 0.5],
  ];
  expect(pieces(topsOf({ outline, holes: [hole] }))).toEqual(tops);
  expect(pieces(topsOf({ outline: reversed(outline), holes: [reversed(hole)] }))).toEqual(tops);
});

test('leaves out an end that is too steep to drive on', () => {
  const leaning = new Float64Array([0, 0, 4, 0, 3.9, 2, 0, 2]);
  expect(pieces(topsOf({ outline: leaning, holes: [] }))).toEqual([[0, 2, 3.9, 2]]);
});

test('moves the road with the structure', () => {
  const mesh: AnalysisMesh = {
    nodes: new Float64Array([0, 0, 2, 0, 2, 1, 0, 1]),
    triangles: new Uint32Array([0, 1, 2, 0, 2, 3]),
    road: new Uint32Array([2, 3]),
  };
  const displacements = [0, 0, 0, 0, 0.1, -0.2, 0, -0.1];
  expect(movedRoad(mesh, displacements, 10)).toEqual([3, -1, 0, 0]);
  expect(movedRoad({ ...mesh, road: new Uint32Array() }, displacements, 10)).toEqual([]);
});

test('ramps move with the road that they lie on, and stay on the ground', () => {
  const ramps = new Float64Array([1, 1, 1.5, 1, 0, 0.25, 5, 0, 6, 0, 0.5, 0.25]);
  const mesh = {
    nodes: new Float64Array([0, 1, 2, 1, 0, 0, 2, 0]),
    // From right to left.
    road: new Uint32Array([1, 0]),
  } as AnalysisMesh;
  expect(standingRamps(ramps)).toEqual([1, 1, 0, 1.5, 1, 0.25, 5, 0, 0.5, 6, 0, 0.25]);
  // The right end of the road goes down by 0.8 m, and the ramp is 5/8 of the way there.
  const moved = movedRamps(ramps, mesh, [0, 0, 0, -0.8, 9, 9, 9, 9], 2);
  const expected = [1, 0, 0, 1.5, 0, 0.25, 5, 0, 0.5, 6, 0, 0.25];
  expect(moved.map((value) => Math.round(value * 1e6) / 1e6)).toEqual(expected);
});
