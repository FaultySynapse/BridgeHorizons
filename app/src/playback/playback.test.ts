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
  p.setEnd(3, true);
  p.advance(1);
  expect(p.time).toBe(2);
});
