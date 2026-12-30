import { expect, test } from 'vitest';
import { type Acting, forceArrows, fullForce, weightOf } from './forces';
import type { DrawnLoad } from './load-view';

const scale = { full: 1000, length: 5 };
const nothing: Acting = {
  result: {
    stress: new Float32Array(),
    strain: new Float32Array(),
    displacements: new Float32Array(),
    weights: new Float32Array(),
    ground: new Float32Array(),
  },
  loads: [],
  vehicle: null,
};
const weights = new Float32Array([1, 2, 0, -0.5, 0, -1000]);
const ground = new Float32Array([-10, 0, 0, 0, 0, 160, 10, 0, 0, 0, -150, 200]);
const load = (mass: number, standing = true): DrawnLoad => ({
  foot: { x: 3, y: 1 },
  displacement: { x: 0, y: -0.1 },
  mass,
  selected: false,
  standing,
});

test('weight hangs from its centre, and the ground points at where it pushes', () => {
  const arrows = forceArrows(
    { ...nothing, result: { ...nothing.result, weights, ground } },
    scale,
    0,
  );
  expect(arrows).toEqual([
    { from: 'load', tail: { x: 1, y: 2 }, tip: { x: 1, y: -3 } },
    { from: 'ground', tail: { x: -10, y: -2 }, tip: { x: -10, y: 0 } },
    // 250 N is a quarter of the full force, so half the length, along the push.
    { from: 'ground', tail: { x: 11.5, y: -2 }, tip: { x: 10, y: 0 } },
  ]);
});

test('arrows follow the enlarged movement', () => {
  const [weight] = forceArrows({ ...nothing, result: { ...nothing.result, weights } }, scale, 10);
  expect(weight?.tail).toEqual({ x: 1, y: -3 });
  const [arrow] = forceArrows({ ...nothing, loads: [load(50)] }, scale, 10);
  expect(arrow?.tip).toEqual({ x: 3, y: 0 });
  expect(arrow?.tail.x).toBe(3);
  expect(arrow?.tail.y).toBeCloseTo(5 * Math.sqrt((50 * 9.81) / 1000));
});

test('wheels press where they touch the structure, and nowhere else', () => {
  const wheel = { bottom: { x: 2, y: 0.9 }, shift: { x: 0, y: -0.1 } };
  const vehicle = {
    position: { x: 0, y: 0 },
    angle: 0,
    wheels: [
      { ...wheel, onStructure: { x: 0, y: -200 } },
      { ...wheel, onStructure: { x: 0, y: 0 } },
    ],
  };
  const arrows = forceArrows({ ...nothing, vehicle }, scale, 1);
  expect(arrows).toHaveLength(1);
  expect(arrows[0]?.tip.y).toBeCloseTo(0.9);
  expect(forceArrows({ ...nothing, vehicle }, scale, 3)[0]?.tip.y).toBeCloseTo(0.7);
});

test('weak forces can still be seen, strong ones stay in view, and specks are left out', () => {
  const long = (mass: number) => {
    const [arrow] = forceArrows({ ...nothing, loads: [load(mass)] }, scale, 0);
    return arrow && arrow.tail.y - arrow.tip.y;
  };
  expect(long(0.05)).toBeUndefined();
  expect(long(1)).toBeCloseTo(0.75);
  expect(long(40)).toBeCloseTo(2 * (long(10) ?? 0));
  expect(long(1e6)).toBeCloseTo(10);
  expect(forceArrows({ ...nothing, loads: [load(50, false)] }, scale, 0)).toEqual([]);
  // Before there is a scale.
  expect(forceArrows({ ...nothing, loads: [load(50)] }, { full: Infinity, length: 5 }, 0)).toEqual(
    [],
  );
});

test('full force is all that weighs, or the ground where it pushes harder', () => {
  const result = { ...nothing.result, weights, ground };
  expect(fullForce({ result, loads: [load(100), load(100, false)] })).toBeCloseTo(1981);
  const hard = new Float32Array([0, 0, 0, 0, 3000, 4000]);
  expect(fullForce({ result: { ...result, ground: hard }, loads: [] })).toBe(5000);
  const axles = [
    { position: 0, mass: 100 },
    { position: 2, mass: 200 },
  ];
  expect(weightOf({ axles, centreHeight: 1, speed: 1 })).toBeCloseTo(2943);
});
