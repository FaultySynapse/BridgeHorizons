import { expect, test } from 'vitest';
import { around, fitBounds, panView, pixelsPerMetre, spaceAround, zoomView } from './view';

const view = { target: { x: 10, y: 4 }, distance: 40 };

test('panning moves the target against the drag', () => {
  expect(panView(view, { x: 1, y: 1 }, { x: 3, y: 0 })).toEqual({
    target: { x: 8, y: 5 },
    distance: 40,
  });
});

test('zooming in halves the distance to the camera and to the fixed point', () => {
  expect(zoomView(view, { x: 0, y: 0 }, 2)).toEqual({ target: { x: 5, y: 2 }, distance: 20 });
});

test('zooming at a limit leaves the view still', () => {
  const closest = zoomView(view, { x: 0, y: 0 }, 1e6);
  expect(closest.distance).toBeGreaterThan(0);
  expect(zoomView(closest, { x: 100, y: 0 }, 2)).toEqual(closest);
  const furthest = zoomView(view, { x: 0, y: 0 }, 1e-6);
  expect(Number.isFinite(furthest.distance)).toBe(true);
  expect(zoomView(furthest, { x: 100, y: 0 }, 0.5)).toEqual(furthest);
});

test.each([
  ['a wide screen', 16 / 9],
  ['a phone held upright', 0.46],
])('fitting shows a long, low structure on %s', (_, aspect) => {
  const { target, distance } = fitBounds(
    { min: { x: 0, y: 2 }, max: { x: 150, y: 6 } },
    40,
    aspect,
  );
  expect(target).toEqual({ x: 75, y: 4 });
  const halfHeight = distance * Math.tan((20 * Math.PI) / 180);
  expect(halfHeight * aspect).toBeGreaterThan(75);
  expect(halfHeight).toBeGreaterThan(2);
});

test('fitting a single point leaves room to place the next one', () => {
  const point = { x: 3, y: 4 };
  const { distance } = fitBounds({ min: point, max: point }, 40, 0.46);
  expect(distance * Math.tan((20 * Math.PI) / 180) * 0.46).toBeGreaterThanOrEqual(5);
});

test('the space around a road that climbs takes in both of its ends', () => {
  const road = { from: { x: -14, y: 0 }, to: { x: 14, y: 2 } };
  expect(spaceAround(road, 5)).toEqual({ min: { x: -14, y: -5 }, max: { x: 14, y: 7 } });
});

test('what is around two places takes in both, wherever they lie', () => {
  const site = { min: { x: -14, y: -5 }, max: { x: 14, y: 5 } };
  const beside = { min: { x: 10, y: 1 }, max: { x: 20, y: 12 } };
  const inside = { min: { x: -1, y: 0 }, max: { x: 1, y: 1 } };
  expect(around(site, beside)).toEqual({ min: { x: -14, y: -5 }, max: { x: 20, y: 12 } });
  expect(around(inside, site)).toEqual(site);
});

test('tells how large a metre is on screen', () => {
  // From as far away as half the view is high, which an angle of 90° is.
  const view = { target: { x: 3, y: 4 }, distance: 10 };
  expect(pixelsPerMetre(view, 90, 800)).toBeCloseTo(40, 9);
  expect(pixelsPerMetre({ ...view, distance: 5 }, 90, 800)).toBeCloseTo(80, 9);
});
