import { MeshLambertMaterial, Texture } from 'three';
import { expect, test } from 'vitest';
import { drift, loop, Motion, shuttle, sway } from './motion';

test('a loop starts again after its period, in both directions', () => {
  expect(loop(3, 4)).toBeCloseTo(0.75);
  expect(loop(5, 4)).toBeCloseTo(0.25);
  expect(loop(-1, 4)).toBeCloseTo(0.75);
  expect(sway(1, 4)).toBeCloseTo(1);
});

test('a shuttle goes there, turns around and comes back without a jump', () => {
  const at = (seconds: number) => shuttle(seconds, 100, 5, 10);
  expect(at(0)).toEqual({ share: 0, turn: 0 });
  expect(at(10).share).toBeCloseTo(0.5);
  expect(at(25)).toMatchObject({ share: 1, turn: expect.closeTo(Math.PI / 2) });
  expect(at(40)).toMatchObject({ share: expect.closeTo(0.5), turn: expect.closeTo(Math.PI) });
  for (let t = 0; t < 130; t += 0.1) {
    const [now, next] = [at(t), at(t + 0.1)];
    expect(Math.abs(next.share - now.share)).toBeLessThan(0.006);
    const turned = Math.abs(next.turn - now.turn);
    // A whole turn is none.
    expect(Math.min(turned, 2 * Math.PI - turned)).toBeLessThan(0.06);
  }
});

test('water drifts on without ever jumping back, as its picture never repeats', () => {
  const motion = new Motion();
  const map = new Texture();
  drift(motion, new MeshLambertMaterial({ map }), 0.5);
  let last = 0;
  for (let t = 0.1; t < 20; t += 0.1) {
    motion.at(t);
    expect(map.offset.y - last).toBeCloseTo(-0.05, 9);
    last = map.offset.y;
  }
});
