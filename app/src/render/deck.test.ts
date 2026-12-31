import { expect, test } from 'vitest';
import type { MemberArea, MemberShape } from '../engine';
import { deckBetween } from './deck';
import { pointsOf } from './dress/plane';

const box = (left: number, right: number): MemberArea => ({
  outline: new Float64Array([left, -0.5, right, -0.5, right, 0.5, left, 0.5]),
  holes: [],
});
const deck = (...areas: MemberArea[]): MemberShape => ({
  material: 'steel',
  areas,
  middles: [],
  path: [],
  axis: [0, 20].map((x) => ({ position: { x, y: 0 }, height: 1 })),
});

test('a deck that is cut has no plates or beams in the gap', () => {
  const inGap = (shape: MemberShape) => {
    const { plates, beams } = deckBetween(shape);
    const at = [...plates, ...beams].flatMap(({ outline }) => pointsOf(outline));
    return at.some(({ x }) => x > 6.5 && x < 13.5);
  };
  expect(inGap(deck(box(0, 20)))).toBe(true);
  expect(inGap(deck(box(0, 6), box(14, 20)))).toBe(false);
});
