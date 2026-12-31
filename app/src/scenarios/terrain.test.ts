import { expect, test } from 'vitest';
import type { Profile } from './terrain';
import { heightAt, terrain, topOf } from './terrain';

const HILL: Profile = [
  [0, 0],
  [10, 6],
];

test('a profile goes through its points, is level there and beyond, and rises evenly between', () => {
  expect([-5, 0, 5, 10, 20].map((x) => heightAt(HILL, x))).toEqual([0, 0, 3, 6, 6]);
  expect(heightAt(HILL, 0.1)).toBeLessThan(0.01);
});

test('beds lie side by side, with rock right below them', () => {
  const [clay, rock, knoll] = terrain(HILL, {
    from: -4,
    foot: [[0, -9]],
    beds: [
      { to: 5, material: 'soil', rock: [[0, -5]] },
      { to: 12, material: 'rock' },
    ],
  });
  if (!clay || !rock || !knoll) throw new Error('One is missing');
  expect([clay, rock, knoll].map(({ body }) => body.material)).toEqual(['soil', 'rock', 'rock']);
  expect([clay, rock, knoll].map(({ goesOn }) => goesOn)).toEqual(['both', undefined, undefined]);
  const ends = (anchor: typeof clay) => [topOf(anchor)[0], topOf(anchor).at(-1)];
  expect(ends(clay)).toEqual([
    { x: -4, y: 0 },
    { x: 5, y: 3 },
  ]);
  expect(ends(rock)).toEqual([
    { x: -4, y: -5 },
    { x: 5, y: -5 },
  ]);
  expect(ends(knoll)[0]).toEqual({ x: 5, y: 3 });
  // The underside of the clay is where the rock begins.
  for (const { position, height } of clay.body.stations) {
    expect(position.y - height / 2).toBeCloseTo(-5);
  }
});

test('clay meets the rock below it all along a slope', () => {
  const [clay, rock] = terrain(
    [
      [0, 0],
      [7, -2],
      [20, -4],
    ],
    {
      from: -4,
      foot: [[0, -14]],
      beds: [
        {
          to: 20,
          material: 'soil',
          rock: [
            [0, -3],
            [10, -9],
          ],
        },
      ],
    },
  );
  if (!clay || !rock) throw new Error('One is missing');
  const under = clay.body.stations.map(({ position: { x, y }, height }) => [x, y - height / 2]);
  const top = topOf(rock);
  expect(under.length).toBe(top.length);
  under.forEach(([x, y], i) => {
    expect(top[i]?.x).toBe(x);
    expect(top[i]?.y).toBeCloseTo(y as number);
  });
});
