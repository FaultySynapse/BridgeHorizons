import { expect, test } from 'vitest';
import { placeMenu } from './point-menu';

const SIZE = { width: 280, height: 60 };
const HEADER = { left: 0, right: 360, top: 0, bottom: 100 };
const PHONE = { left: 0, right: 360, bottom: 420, panels: [HEADER] };

test('floats above the point, clear of a fingertip', () => {
  expect(placeMenu({ x: 180, y: 300 }, SIZE, PHONE)).toEqual({ x: 40, y: 204 });
});

test('stays on the screen beside its edges', () => {
  expect(placeMenu({ x: 5, y: 300 }, SIZE, PHONE).x).toBe(8);
  expect(placeMenu({ x: 355, y: 300 }, SIZE, PHONE).x).toBe(72);
});

test('goes below a point that is near the top', () => {
  expect(placeMenu({ x: 180, y: 150 }, SIZE, PHONE)).toEqual({ x: 40, y: 186 });
});

test('gets nearer on the roomier side where there is room for neither', () => {
  const low = { ...PHONE, bottom: 250 };
  expect(placeMenu({ x: 180, y: 155 }, SIZE, low).y).toBe(186);
  expect(placeMenu({ x: 180, y: 190 }, SIZE, low).y).toBe(104);
  // Never over the header, however little room there is.
  expect(placeMenu({ x: 180, y: 110 }, SIZE, { ...PHONE, bottom: 140 }).y).toBe(104);
});

test('keeps off only the panels that it would lie under', () => {
  const layers = { left: 700, right: 1000, top: 60, bottom: 250 };
  const desk = { left: 0, right: 1000, bottom: 600, panels: [{ ...HEADER, bottom: 60 }, layers] };
  expect(placeMenu({ x: 300, y: 200 }, SIZE, desk).y).toBe(104);
  expect(placeMenu({ x: 800, y: 300 }, SIZE, desk).y).toBe(336);
});

test('stays on the screen for a point that is not', () => {
  expect(placeMenu({ x: 180, y: 900 }, SIZE, PHONE).y).toBe(356);
  expect(placeMenu({ x: 180, y: -200 }, SIZE, PHONE).y).toBe(104);
});
