import { expect, test, vi } from 'vitest';
import { Gestures } from './gestures';

const at = (x: number, y = 0) => ({ x, y });

function setup(grabs: boolean) {
  const handlers = {
    hover: vi.fn(),
    grab: vi.fn(() => grabs),
    move: vi.fn(),
    drop: vi.fn(),
    cancel: vi.fn(),
    tap: vi.fn(),
    pan: vi.fn(),
    pinch: vi.fn(),
  };
  return { handlers, gestures: new Gestures(handlers) };
}

test('a grabbed press follows the pointer and drops where it lifts', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), true);
  gestures.move(1, at(30));
  gestures.up(1, at(40));
  expect(handlers.move).toHaveBeenCalledWith(at(30), true);
  expect(handlers.drop).toHaveBeenCalledWith(at(40), true);
  expect(handlers.pan).not.toHaveBeenCalled();
});

test('a press nobody grabs pans', () => {
  const { handlers, gestures } = setup(false);
  gestures.down(1, at(0), true);
  gestures.move(1, at(30));
  gestures.up(1, at(30));
  expect(handlers.pan).toHaveBeenCalledWith(at(0), at(30));
  expect(handlers.drop).not.toHaveBeenCalled();
  expect(handlers.tap).not.toHaveBeenCalled();
});

test('other mouse buttons pan even while drawing', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), false);
  gestures.move(1, at(30));
  expect(handlers.grab).not.toHaveBeenCalled();
  expect(handlers.pan).toHaveBeenCalledOnce();
});

test('a second finger cancels the grab and pinches about the midpoint', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), true);
  gestures.down(2, at(100), true);
  gestures.move(2, at(200));
  expect(handlers.cancel).toHaveBeenCalledOnce();
  expect(handlers.pinch).toHaveBeenCalledWith(at(50), at(100), 2);
});

test('nothing is drawn or panned by the finger left after a pinch', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), true);
  gestures.down(2, at(100), true);
  gestures.up(2, at(100));
  gestures.move(1, at(50));
  gestures.up(1, at(50));
  expect(handlers.drop).not.toHaveBeenCalled();
  expect(handlers.move).not.toHaveBeenCalled();
  expect(handlers.pan).not.toHaveBeenCalled();

  gestures.down(3, at(0), true);
  gestures.up(3, at(0));
  expect(handlers.drop).toHaveBeenCalledOnce();
});

test('a third finger ends the pinch', () => {
  const { handlers, gestures } = setup(false);
  for (const id of [1, 2, 3]) gestures.down(id, at(id * 10), true);
  gestures.move(1, at(90));
  gestures.up(3, at(30));
  gestures.move(1, at(50));
  expect(handlers.pinch).not.toHaveBeenCalled();
});

test('an interrupted press cancels instead of dropping', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), true);
  gestures.interrupt(1);
  expect(handlers.cancel).toHaveBeenCalledOnce();
  expect(handlers.drop).not.toHaveBeenCalled();
});

test('fingers that meet do not produce an invalid scale', () => {
  const { handlers, gestures } = setup(false);
  gestures.down(1, at(0), true);
  gestures.down(2, at(10), true);
  gestures.move(2, at(0));
  gestures.move(2, at(10));
  for (const [, , scale] of handlers.pinch.mock.calls as unknown[][]) expect(scale).toBe(1);
});

test('a press that only wobbles is a tap, and does not pan', () => {
  const { handlers, gestures } = setup(false);
  gestures.down(1, at(0), true);
  gestures.move(1, at(5));
  gestures.up(1, at(5));
  expect(handlers.tap).toHaveBeenCalledWith(at(5));
  expect(handlers.pan).not.toHaveBeenCalled();
});

test('a grabbed press that only wobbles reports that it has not moved', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), true);
  gestures.move(1, at(5));
  gestures.up(1, at(5));
  expect(handlers.move).toHaveBeenCalledWith(at(5), false);
  expect(handlers.drop).toHaveBeenCalledWith(at(5), false);
});

test('coming back to where a drag began still counts as moved', () => {
  const { handlers, gestures } = setup(true);
  gestures.down(1, at(0), true);
  gestures.move(1, at(50));
  gestures.up(1, at(0));
  expect(handlers.drop).toHaveBeenCalledWith(at(0), true);
});
