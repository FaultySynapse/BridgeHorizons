import { expect, test } from 'vitest';
import { panView, zoomView } from './view';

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
