import { expect, test } from 'vitest';
import type { AnalysisMesh, MemberArea } from '../engine';
import { patchIn } from './patch';

/** Two members of 4 m by 1 m in the same place, each of four squares of two triangles. */
function twoStrips(): AnalysisMesh {
  const strip = Array.from({ length: 5 }, (_, x) => [x, 0, x, 1]).flat();
  const squares = (first: number) =>
    [0, 2, 4, 6].flatMap((i) => [0, 2, 3, 0, 3, 1].map((corner) => first + i + corner));
  return {
    nodes: new Float64Array([...strip, ...strip]),
    triangles: new Uint32Array([...squares(0), ...squares(10)]),
    members: new Uint32Array([8, 16]),
  };
}

const ring = (...values: number[]) => new Float64Array(values);
const square = (left: number, bottom: number, size: number) =>
  ring(left, bottom, left + size, bottom, left + size, bottom + size, left, bottom + size);

/** How much is covered, and where its middle is, once the nodes are at these places. */
function measure(area: MemberArea, mesh: AnalysisMesh, member = 0) {
  const patch = patchIn(area, mesh, member);
  const corners = patch.map(({ triangle, weights }) =>
    [0, 1].map((axis) =>
      weights.reduce((sum, weight, corner) => {
        const node = mesh.triangles[3 * triangle + corner] ?? 0;
        return sum + weight * (mesh.nodes[2 * node + axis] ?? 0);
      }, 0),
    ),
  ) as [number, number][];
  let [size, x, y] = [0, 0, 0];
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = corners.slice(i, i + 3) as [number, number][];
    if (!a || !b || !c) throw new Error('Not whole triangles');
    const part = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    expect(part).toBeGreaterThan(0);
    size += part;
    x += (part * (a[0] + b[0] + c[0])) / 3;
    y += (part * (a[1] + b[1] + c[1])) / 3;
  }
  return { size, x: x / size, y: y / size, patch };
}

test('covers just the area, whichever way its outline runs', () => {
  const outline = square(1.3, 0.2, 0.5);
  const clockwise = ring(1.3, 0.2, 1.3, 0.7, 1.8, 0.7, 1.8, 0.2);
  for (const area of [outline, clockwise]) {
    const { size, x, y } = measure({ outline: area, holes: [] }, twoStrips());
    expect(size).toBeCloseTo(0.25, 9);
    expect(x).toBeCloseTo(1.55, 9);
    expect(y).toBeCloseTo(0.45, 9);
  }
});

test('leaves out holes, and what lies outside the material', () => {
  const area = { outline: ring(0.5, -1, 3.5, -1, 3.5, 2, 0.5, 2), holes: [square(1.7, 0.3, 0.4)] };
  expect(measure(area, twoStrips()).size).toBeCloseTo(3 - 0.16, 9);
  expect(patchIn({ outline: square(9, 9, 1), holes: [] }, twoStrips(), 0)).toEqual([]);
});

test('takes the material of the one member only', () => {
  const area = { outline: square(0.1, 0.1, 0.8), holes: [] };
  const [first, second] = [0, 1].map((member) => measure(area, twoStrips(), member));
  expect(first?.size).toBeCloseTo(0.64, 9);
  expect(second?.size).toBeCloseTo(0.64, 9);
  expect(Math.max(...(first?.patch ?? []).map(({ triangle }) => triangle))).toBeLessThan(8);
  expect(Math.min(...(second?.patch ?? []).map(({ triangle }) => triangle))).toBeGreaterThan(7);
});
