import { expect, test } from 'vitest';
import { SAMPLE, sampleAnalysis } from './sample-analysis';

test('the sample beam follows simple beam theory', () => {
  const { mesh, result } = sampleAnalysis();
  const { span, depth, peak, limitStrain } = SAMPLE;
  const at = (x: number, y: number) => {
    for (let i = 0; i < mesh.nodes.length; i += 2) {
      if (mesh.nodes[i] === x && mesh.nodes[i + 1] === y) return i / 2;
    }
    throw new Error('No such node');
  };
  // Tension along the bottom and compression along the top, both largest at midspan.
  expect(result.stress[at(0, -depth / 2)]).toBeCloseTo(peak);
  expect(result.stress[at(0, depth / 2)]).toBeCloseTo(-peak);
  expect(result.stress[at(-span / 2, depth / 2)]).toBeCloseTo(0);
  // 5wL⁴/384EI is 5/48 of peak curvature times span squared.
  const curvature = (peak * limitStrain) / (depth / 2);
  const middle = result.displacements[2 * at(0, 0) + 1];
  expect(middle).toBeCloseTo((-5 / 48) * curvature * span ** 2, 9);
  expect(result.displacements[2 * at(span / 2, 0) + 1]).toBeCloseTo(0, 9);
  // Plane sections stay square to the bent beam, so the top of the left end moves right.
  expect(result.displacements[2 * at(-span / 2, depth / 2)]).toBeCloseTo((curvature * span) / 3, 9);
});
