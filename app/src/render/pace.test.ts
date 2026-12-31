import { expect, test } from 'vitest';
import { Pace } from './pace';

/** Runs with frames this many milliseconds apart, and says how many pictures and seconds it gave. */
function run(pace: Pace, apart: number, frames: number, from = 0) {
  const steps = Array.from({ length: frames }, (_, i) => pace.next(from + i * apart));
  return {
    pictures: steps.filter((step) => step > 0).length,
    seconds: steps.reduce((sum, step) => sum + step, 0),
  };
}

test('draws at most 30 times a second, and keeps the time', () => {
  const { pictures, seconds } = run(new Pace(), 1000 / 60, 601);
  expect(pictures).toBe(300);
  expect(seconds).toBeCloseTo(10, 1);
  expect(run(new Pace(), 1000 / 120, 1201).pictures).toBeLessThanOrEqual(301);
});

test('gives up on a device that cannot keep up, but not for a few slow frames', () => {
  const slow = new Pace();
  run(slow, 90, 20);
  expect(slow.tooSlow).toBe(false);
  run(slow, 90, 60, 20 * 90);
  expect(slow.tooSlow).toBe(true);
  const fine = new Pace();
  run(fine, 90, 3);
  run(fine, 1000 / 60, 300, 270);
  expect(fine.tooSlow).toBe(false);
  // One long stall, after it went well for some time.
  run(fine, 1000 / 60, 2, 5270 + 1900);
  expect(fine.tooSlow).toBe(false);
});

test('time out of sight does not count', () => {
  const pace = new Pace();
  run(pace, 1000 / 60, 200);
  expect(pace.next(60_000)).toBe(0);
  pace.rest();
  expect(pace.next(61_000)).toBe(0);
  expect(pace.tooSlow).toBe(false);
});
