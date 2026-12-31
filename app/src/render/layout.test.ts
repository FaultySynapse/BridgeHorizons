import { expect, test } from 'vitest';
import { layOut } from './layout';

const ROOM = { front: 3, inner: 2, thickness: 0.6 };
const middleOf = ({ back, front }: { back: number; front: number }) => (back + front) / 2;

test('all members share one layer, and what goes around others is deeper', () => {
  const [steel, timber, concrete] = layOut(['steel', 'timber', 'concrete'], [], ROOM);
  if (!steel || !timber || !concrete) throw new Error('One is missing');
  expect(concrete.back).toBeCloseTo(2.4);
  expect(concrete.front).toBeCloseTo(3);
  for (const place of [steel, timber]) expect(middleOf(place)).toBeCloseTo(2.7);
  expect(timber.front).toBeLessThan(concrete.front);
  expect(steel.front).toBeLessThan(timber.front);
});

test('members that pass each other stand side by side, within their usual depth', () => {
  const alone = layOut(['steel', 'steel'], [], ROOM)[0];
  const passing = [
    [0, 1],
    [1, 2],
    [2, 0],
  ] as const;
  const places = layOut(['steel', 'steel', 'steel', 'steel'], passing, ROOM);
  const [first, second, third, other] = places;
  if (!alone || !first || !second || !third) throw new Error('One is missing');
  expect(first.back).toBeGreaterThan(second.front);
  expect(second.back).toBeGreaterThan(third.front);
  expect(first.front).toBeLessThanOrEqual(alone.front);
  expect(third.back).toBeGreaterThanOrEqual(alone.back);
  expect(other).toEqual(alone);
});
