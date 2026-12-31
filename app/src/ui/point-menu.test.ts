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

test('goes where it covers least of the member', () => {
  const small = { width: 100, height: 60 };
  const desk = { left: 0, right: 1000, bottom: 600, panels: [] };
  const at = { x: 500, y: 300 };
  const place = (...line: [number, number][]) =>
    placeMenu(
      at,
      small,
      desk,
      line.map(([x, y]) => ({ x, y })),
    );
  // Level, upright, and a corner that points down.
  expect(place([0, 300], [500, 300], [1000, 300])).toEqual({ x: 450, y: 204 });
  expect(place([500, 0], [500, 300], [500, 600])).toEqual({ x: 536, y: 270 });
  expect(place([460, 0], [500, 300], [540, 0])).toEqual({ x: 450, y: 336 });
  // An upright member at the right edge, so that only the other side has room.
  const narrow = { ...desk, right: 600 };
  const upright = [0, 600].map((y) => ({ x: 500, y }));
  expect(placeMenu(at, small, narrow, upright)).toEqual({ x: 364, y: 270 });
});

test('stays where it is while that is free, wherever the member goes', () => {
  const upright = [0, 600].map((y) => ({ x: 180, y }));
  const at = { x: 180, y: 300 };
  const below = { x: 40, y: 336 };
  expect(placeMenu(at, SIZE, PHONE, upright, below)).toEqual(below);
  // The controls below have grown.
  expect(placeMenu(at, SIZE, { ...PHONE, bottom: 380 }, [], below)).toEqual({ x: 40, y: 204 });
});
