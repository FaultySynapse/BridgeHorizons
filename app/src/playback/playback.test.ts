import { expect, test } from 'vitest';
import { Playback } from './playback';

function playback(end = 10, complete = true): Playback {
  const playback = new Playback();
  playback.setEnd(end, complete);
  return playback;
}

test('stands still until played, then follows the speed in both directions', () => {
  const p = playback();
  p.advance(1);
  expect(p.time).toBe(0);
  p.play('forward');
  p.advance(4);
  expect(p.time).toBe(4);
  p.speed = 0.25;
  p.advance(4);
  expect(p.time).toBe(5);
  p.play('backward');
  p.advance(8);
  expect(p.time).toBe(3);
  expect(p.direction).toBe('backward');
});

test('pauses at either end, and starts again from the other', () => {
  const p = playback();
  p.play('forward');
  p.advance(11);
  expect([p.time, p.direction]).toEqual([10, null]);
  p.play('forward');
  expect([p.time, p.direction]).toEqual([0, 'forward']);
  p.play('backward');
  expect(p.time).toBe(10);
  p.advance(11);
  expect([p.time, p.direction]).toEqual([0, null]);
});

test('pressing the way it already runs pauses, and the other way turns it round', () => {
  const p = playback();
  p.toggle('forward');
  p.advance(5);
  p.toggle('backward');
  expect([p.time, p.direction]).toEqual([5, 'backward']);
  p.toggle('backward');
  expect([p.time, p.direction]).toEqual([5, null]);
});

test('seeking pauses, and stays inside the test', () => {
  const p = playback();
  p.play('forward');
  p.seek(7);
  expect([p.time, p.direction]).toEqual([7, null]);
  p.seek(-1);
  expect(p.time).toBe(0);
  p.seek(11);
  expect(p.time).toBe(10);
});

test('waits at the end while more of the test is on its way', () => {
  const p = playback(1, false);
  p.play('forward');
  p.advance(2);
  expect([p.time, p.direction]).toEqual([1, 'forward']);
  p.play('forward');
  expect(p.time).toBe(1);
  p.setEnd(9, true);
  p.advance(1);
  p.advance(1);
  expect(p.time).toBeGreaterThan(2);
});

const FRAME = 1 / 60;

/**
 * How far playback gets in each frame, in frames at full speed, while parts of a sixth of a second
 * arrive after `gaps` real seconds each.
 */
function playWhile(p: Playback, gaps: number[], part = 1 / 6): number[] {
  let end = 1;
  let wall = 0;
  let next = 0;
  const moved: number[] = [];
  for (const gap of gaps) {
    for (next += gap; wall < next; wall += FRAME) {
      const before = p.time;
      p.advance(FRAME);
      moved.push((p.time - before) / FRAME);
    }
    end += part;
    p.setEnd(end, false);
  }
  return moved;
}

test('slows down gradually instead of stopping when a break takes long to work out', () => {
  const p = playback(1, false);
  p.play('forward');
  // Twice as fast as it plays at first, and then at a third of that speed.
  const moved = playWhile(p, [...Array(12).fill(1 / 12), ...Array(12).fill(1 / 2)]);
  expect(Math.min(...moved)).toBeGreaterThan(0.2);
  const changes = moved.slice(1).map((step, i) => Math.abs(step - (moved[i] ?? 0)));
  expect(Math.max(...changes)).toBeLessThan(0.05);
  // It has all but caught up, so there was no other way.
  expect(p.time).toBeGreaterThan(4);
});

test('moves on evenly even when each frame takes a third of a second', () => {
  const p = playback(1, false);
  p.play('forward');
  const settled = playWhile(p, Array(90).fill(1 / 3), 1 / 30).slice(20 * 60);
  expect(Math.min(...settled)).toBeGreaterThan(0.08);
  expect(Math.max(...settled)).toBeLessThan(0.13);
});

test('plays at full speed as long as the test is well ahead, and in reverse', () => {
  const p = playback(1, false);
  p.play('forward');
  const moved = playWhile(p, Array(30).fill(1 / 24));
  expect(Math.min(...moved)).toBeGreaterThan(0.9);
  expect(moved.at(-1)).toBeCloseTo(1);
  p.seek(0.5);
  p.play('backward');
  p.advance(0.25);
  expect(p.time).toBeCloseTo(0.25);
});

test('slow motion needs less of the test ahead', () => {
  const p = playback(0.2, false);
  p.speed = 0.1;
  p.play('forward');
  p.advance(0.5);
  expect(p.time).toBeCloseTo(0.05);
});
