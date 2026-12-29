import { expect, test } from 'vitest';
import type { TestFrame } from './engine';
import { SAMPLE } from './sample-analysis';
import { SAMPLE_TEST, sampleTest } from './sample-test';

const { meshes, frames } = sampleTest();

/** Where a node is, in metres. */
function position(frame: TestFrame | undefined, node: number): [number, number] {
  const nodes = meshes[frame?.mesh ?? 0]?.nodes ?? [];
  const at = (axis: 0 | 1) =>
    (nodes[2 * node + axis] ?? 0) + (frame?.displacements[2 * node + axis] ?? 0);
  return [at(0), at(1)];
}

test('breaks without any piece jumping', () => {
  const [before, after] = frames.filter(({ time }) => time === SAMPLE_TEST.breakAt);
  expect([before?.mesh, after?.mesh]).toEqual([0, 1]);
  const old = (before?.stress.length ?? 0) - 1;
  for (const node of [0, 100, old]) {
    expect(position(after, node)[0]).toBeCloseTo(position(before, node)[0], 5);
    expect(position(after, node)[1]).toBeCloseTo(position(before, node)[1], 5);
  }
});

test('the halves come apart and hang from their supports without changing size', () => {
  const last = frames.at(-1);
  const nodes = meshes[1]?.nodes ?? new Float64Array();
  // The two nodes in the middle of the beam, one on each half.
  const middle = Array.from({ length: nodes.length / 2 }, (_, i) => i).filter(
    (i) => nodes[2 * i] === 0 && nodes[2 * i + 1] === 0,
  );
  const ends = middle.map((node) => position(last, node));
  expect(ends).toHaveLength(2);
  for (const [i, [x, y]] of ends.entries()) {
    const support = i === 0 ? -SAMPLE.span / 2 : SAMPLE.span / 2;
    expect(Math.hypot(x - support, y)).toBeCloseTo(SAMPLE.span / 2, 3);
    expect(y).toBeLessThan(-0.8 * (SAMPLE.span / 2));
  }
});
