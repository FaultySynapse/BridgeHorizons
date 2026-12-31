import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Glide } from './glide';

let waiting: ((time: number) => void)[] = [];
beforeEach(() => {
  waiting = [];
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) =>
    waiting.push(callback),
  );
});
afterEach(() => vi.unstubAllGlobals());

/** Draws a frame at a moment in seconds. */
function frame(time: number): void {
  for (const callback of waiting.splice(0)) callback(1000 * time);
}

function setUp() {
  const seen: number[] = [];
  const glide: Glide = new Glide(1, () => seen.push(glide.value));
  return { glide, seen };
}

test('moves gently to a value, and then asks for no more frames', () => {
  const { glide, seen } = setUp();
  glide.moveTo(100);
  expect(glide.value).toBe(0);
  for (const time of [5, 5.25, 5.5, 5.75, 6.1]) frame(time);
  expect(seen).toEqual([0, 15.625, 50, 84.375, 100]);
  expect(waiting).toHaveLength(0);
});

test('turns back from where it is, and still in one move', () => {
  const { glide, seen } = setUp();
  glide.moveTo(100);
  frame(0);
  frame(0.5);
  glide.moveTo(0);
  expect(waiting).toHaveLength(1);
  frame(0.6);
  frame(1.1);
  frame(1.6);
  expect(seen).toEqual([0, 50, 50, 25, 0]);
});

test('a value set during a move is where that ends, and otherwise counts at once', () => {
  const { glide } = setUp();
  glide.set(10);
  expect(glide.value).toBe(10);
  expect(waiting).toHaveLength(0);
  glide.moveTo(20);
  frame(0);
  glide.set(40);
  expect(glide.value).toBe(10);
  frame(2);
  expect(glide.value).toBe(40);
});
