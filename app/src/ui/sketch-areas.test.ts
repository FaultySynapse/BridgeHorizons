import { expect, test } from 'vitest';
import { sketchAreas } from './sketch-areas';

const area = { outline: new Float64Array([0, 1, 2, 1, 2, 3]), holes: [] };

test('draws what is around the place, and what stands out on top, with y up', () => {
  const svg = sketchAreas([area], null, { areas: [area], centre: { x: 5, y: 2 }, width: 8 });
  expect(svg).toContain('viewBox="1 -5 8 6"');
  expect(svg.match(/<path class="(\w+)"/g)).toEqual([
    '<path class="other"',
    '<path class="target"',
  ]);
  expect(svg).toContain('d="M0 -1L2 -1L2 -3Z"');
  expect(svg).not.toContain('<circle');
});

test('a point is a dot', () => {
  const svg = sketchAreas([], { x: 5, y: 2 }, { areas: [], centre: { x: 5, y: 2 }, width: 8 });
  expect(svg).toContain('<circle class="target" cx="5" cy="-2" r="0.8"/>');
});
