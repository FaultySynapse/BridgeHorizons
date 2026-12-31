import { Box3, Mesh, type Object3D } from 'three';
import { expect, test } from 'vitest';
import type { VehicleState } from '../engine';
import { gapsBetween } from './truck';
import { VehicleView } from './vehicle-view';

/** A truck with its first axle at `x`, on a slope of this angle through the origin. */
function truck(axles: number[], x: number, angle = 0): VehicleState {
  const on = (along: number, up: number) => ({
    x: along * Math.cos(angle) - up * Math.sin(angle),
    y: along * Math.sin(angle) + up * Math.cos(angle),
  });
  return {
    position: on(x - 3, 1.4),
    angle,
    wheels: axles.map((back) => ({ bottom: on(x - back, 0), shift: { x: 0, y: 0 } })),
  } as VehicleState;
}
const boundsOf = (object: Object3D) => new Box3().setFromObject(object, true);
const AXLES = [0, 3.8, 5.1];

test('stands on the road, reaches past its axles, and stays between the railings', () => {
  const view = new VehicleView('truck');
  view.set(truck(AXLES, 10));
  const { min, max } = boundsOf(view.object);
  expect(min.y).toBeCloseTo(0, 2);
  expect(max.y).toBeLessThan(3.5);
  expect(max.x).toBeGreaterThan(10.5);
  expect(max.x).toBeLessThan(11.5);
  expect(min.x).toBeLessThan(4.9 - 0.5);
  expect(Math.max(max.z, -min.z)).toBeLessThan(1.9);
});

test('has the same shape when it is first seen on a slope', () => {
  const [level, sloping] = [new VehicleView('truck'), new VehicleView('truck')];
  level.set(truck(AXLES, 10));
  sloping.set(truck(AXLES, 10, 0.4));
  sloping.set(truck(AXLES, 10));
  const [a, b] = [boundsOf(level.object), boundsOf(sloping.object)];
  expect(b.min.distanceTo(a.min)).toBeLessThan(1e-6);
  expect(b.max.distanceTo(a.max)).toBeLessThan(1e-6);
});

test('tilts with a slope, and follows movement that is drawn larger', () => {
  const angle = 0.4;
  const up = { x: -Math.sin(angle), y: Math.cos(angle) };
  const state = truck(AXLES, 10, angle);
  const shift = { x: 0.01, y: -0.05 };
  const wheels = state.wheels.map((wheel) => ({ ...wheel, shift }));
  const view = new VehicleView('truck');
  view.setExaggeration(11);
  view.set({ ...state, wheels });
  const [body, ...drawn] = view.object.children;
  // All wheels move alike, so the body moves as they do and turns no further.
  expect(body?.rotation.z).toBeCloseTo(angle);
  expect(body?.position.x).toBeCloseTo(state.position.x + 0.1);
  expect(body?.position.y).toBeCloseTo(state.position.y - 0.5);
  wheels.forEach(({ bottom }, i) => {
    expect(drawn[i]?.position.x).toBeCloseTo(bottom.x + 0.1 + 0.5 * up.x);
    expect(drawn[i]?.position.y).toBeCloseTo(bottom.y - 0.5 + 0.5 * up.y);
  });
});

test('its wheels roll as far as it drives', () => {
  const view = new VehicleView('truck');
  view.set(truck(AXLES, 0));
  const turns = () => view.object.children.slice(1).map(({ rotation }) => rotation.z);
  const before = turns();
  view.set(truck(AXLES, Math.PI));
  // Its wheels are 0.5 m in radius, and turn clockwise as it goes to the right.
  for (const [i, turn] of turns().entries()) {
    expect(turn - (before[i] ?? 0)).toBeCloseTo(-2 * Math.PI);
  }
  expect(turns()).toHaveLength(3);
});

test('is built again for a vehicle with other axles', () => {
  const view = new VehicleView('truck');
  view.set(truck(AXLES, 10));
  let [kept, gone] = [0, 0];
  view.object.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    kept++;
    part.geometry.addEventListener('dispose', () => gone++);
  });
  view.set(truck([0, 1.5, 3, 6, 7.5, 9], 10));
  expect(gone).toBe(kept);
  expect(view.object.children).toHaveLength(7);
  expect(boundsOf(view.object).min.x).toBeLessThan(1);
  view.set(null);
  expect(view.object.visible).toBe(false);
});

test('leaves room for wheels between its side rails', () => {
  expect(gapsBetween([0, -5.1, -3.8])).toEqual([[-3.8 + 0.65, -0.65]]);
});

test('a car is small and low, and rolls on small wheels', () => {
  const view = new VehicleView('car');
  view.set(truck([0, 2.6], 10));
  const { min, max } = boundsOf(view.object);
  expect(min.y).toBeCloseTo(0, 2);
  expect(max.y).toBeGreaterThan(1.2);
  expect(max.y).toBeLessThan(1.7);
  // It faces right, with its first axle at 10.
  expect(max.x).toBeCloseTo(10.85, 1);
  expect(min.x).toBeCloseTo(6.6, 1);
  expect(Math.max(max.z, -min.z)).toBeLessThan(1.1);
  view.set(truck([0, 2.6], 10 + 0.33 * Math.PI));
  expect(view.object.children[1]?.rotation.z).toBeCloseTo(-10 / 0.33 - Math.PI);
});
