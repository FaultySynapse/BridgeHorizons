import { expect, test } from 'vitest';
import { placeBeside } from './place-beside';

const SCREEN = { left: 0, top: 0, right: 400, bottom: 800 };
const VIEW = { ...SCREEN, top: 100, bottom: 600 };
const place = (x: number, y: number, width: number, height: number, rooms = [VIEW, SCREEN]) =>
  placeBeside({ x, y }, { width, height }, rooms, 20);

test('goes to the right, else to the left, else below, else above', () => {
  expect(place(50, 300, 200, 100)).toEqual({ left: 70, top: 250, height: 100 });
  expect(place(350, 300, 200, 100)).toEqual({ left: 130, top: 250, height: 100 });
  expect(place(200, 300, 200, 100)).toEqual({ left: 100, top: 320, height: 100 });
  expect(place(200, 550, 200, 100)).toEqual({ left: 100, top: 430, height: 100 });
});

test('stays within the room', () => {
  expect(place(50, 110, 200, 100).top).toBe(108);
  expect(place(50, 590, 200, 100).top).toBe(492);
  expect(place(130, 300, 300, 100).left).toBe(8);
});

test('takes a larger room, or else less height, before it covers the place', () => {
  // Too high for beside the place in the first room, and just right for the second.
  expect(place(200, 350, 300, 420)).toEqual({ left: 50, top: 370, height: 420 });
  expect(place(200, 300, 300, 700)).toEqual({ left: 50, top: 320, height: 472 });
  expect(place(200, 500, 300, 700)).toEqual({ left: 50, top: 8, height: 472 });
});
