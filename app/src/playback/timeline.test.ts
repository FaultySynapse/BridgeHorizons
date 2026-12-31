import { expect, test } from 'vitest';
import { Timeline } from './timeline';

const FRAME = 1 / 60;

/** The lengths at each frame while a third of a second of test arrives every `every` frames. */
function grow(timeline: Timeline, seconds: number, every: number): number[] {
  let end = timeline.length;
  return Array.from({ length: Math.round(seconds / FRAME) }, (_, i) => {
    if (i % every === 0) end += 1 / 3;
    timeline.growTo(end);
    timeline.advance(FRAME, 0);
    return timeline.length;
  });
}

test('grows smoothly while the test arrives in steps', () => {
  const timeline = new Timeline();
  timeline.reset(1);
  // As fast as it plays.
  const lengths = [1, ...grow(timeline, 6, 20)];
  const steps = lengths.slice(1).map((length, i) => length - (lengths[i] ?? 0));
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
  // Once under way, never at more than twice its average speed. Arriving at once, it would be 20 times.
  expect(Math.max(...steps)).toBeLessThan(2 * FRAME);
  const changes = steps.slice(1).map((step, i) => Math.abs(step - (steps[i] ?? 0)));
  expect(Math.max(...changes)).toBeLessThan(0.2 * FRAME);
});

test('reaches the end, without going past it, and then rests', () => {
  const timeline = new Timeline();
  timeline.reset(1);
  timeline.growTo(9);
  expect(timeline.isGrowing).toBe(true);
  for (let i = 0; i < 180; i++) {
    timeline.advance(FRAME, 0);
    expect(timeline.length).toBeLessThanOrEqual(9);
  }
  expect(timeline.length).toBe(9);
  expect(timeline.isGrowing).toBe(false);
});

test('is as long after one long frame as after many short ones', () => {
  const [one, many] = [new Timeline(), new Timeline()];
  for (const timeline of [one, many]) {
    timeline.reset(1);
    timeline.growTo(3);
  }
  one.advance(0.1, 0);
  for (let i = 0; i < 10; i++) many.advance(0.01, 0);
  expect(one.length).toBeCloseTo(many.length);
});

test('never ends before the moment on screen', () => {
  const timeline = new Timeline();
  timeline.reset(1);
  timeline.growTo(3);
  timeline.advance(FRAME, 2.5);
  expect(timeline.length).toBe(2.5);
});

test('keeps its length while held, and goes on from there', () => {
  const timeline = new Timeline();
  timeline.reset(1);
  timeline.held = true;
  timeline.growTo(3);
  timeline.advance(1, 0);
  expect([timeline.length, timeline.isGrowing]).toEqual([1, false]);
  timeline.held = false;
  timeline.advance(FRAME, 0);
  expect(timeline.isGrowing).toBe(true);
  expect(timeline.length).toBeLessThan(1.1);
});
