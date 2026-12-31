import { expect, test } from 'vitest';
import type { Site, Vehicle } from '../engine';
import { sketchSite } from './site-sketch';

const block = (from: number, to: number, top: number): Site['anchors'][number] => ({
  body: {
    material: 'concrete',
    curve: 'straight',
    stations: [from, to].map((x) => ({ position: { x, y: top - 2 }, height: 4 })),
  },
});
const vehicle: Vehicle = {
  axles: [0, 4, 9].map((position) => ({ position, mass: 1000 })),
  centreHeight: 1,
  speed: 1,
};

test('draws the gap between the banks, up to the height of the far one', () => {
  const site = { anchors: [block(-14, -10, 0), block(-1, 1, -3), block(10, 14, 2)] };
  const sketch = sketchSite(
    site,
    { from: { x: -14, y: 0 }, to: { x: 14, y: 2 } },
    vehicle,
    'truck',
  );
  // Up is negative in SVG.
  expect(sketch).toContain('class="gap" d="M-10 0L10 -2"');
  expect(sketch.match(/class="concrete"/g)).toHaveLength(3);
  // The water leaves the top of the pier dry.
  expect(Number(/class="water"[^>]* y="([^"]+)"/.exec(sketch)?.[1])).toBeGreaterThan(3);
  expect(sketch.match(/class="wheel"/g)).toHaveLength(3);
});

test('its frame holds the whole site and a vehicle longer than the bank', () => {
  const site = { anchors: [block(-14, -10, 0), block(10, 14, 2)] };
  const sketch = sketchSite(
    site,
    { from: { x: -14, y: 0 }, to: { x: 14, y: 2 } },
    vehicle,
    'truck',
  );
  const [left, top, width, height] = (/viewBox="([^"]+)"/.exec(sketch)?.[1] ?? '')
    .split(' ')
    .map(Number) as [number, number, number, number];
  const bed = Number(/class="bed" x="([^"]+)"/.exec(sketch)?.[1]);
  expect(left).toBeLessThan(bed);
  expect(left + width).toBe(14);
  // From above the vehicle on the higher bank to below the lower one.
  expect(top).toBeLessThan(-5);
  expect(top + height).toBeGreaterThan(4);
});

test('a car is drawn lower than a truck, on as many wheels as it has', () => {
  const site = { anchors: [block(-14, -10, 0), block(10, 14, 0)] };
  const route = { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } };
  const top = (look: 'car' | 'truck') => {
    const sketch = sketchSite(site, route, vehicle, look);
    expect(sketch.match(/class="wheel"/g)).toHaveLength(3);
    return Number(/class="cab"[^>]* y="([^"]+)"/.exec(sketch)?.[1]);
  };
  // Up is negative in SVG.
  expect(top('car')).toBeGreaterThan(top('truck'));
});

test('draws each bank as what it is made of', () => {
  const soft = block(10, 14, 0);
  const site = { anchors: [block(-14, -10, 0), { body: { ...soft.body, material: 'soil' } }] };
  const route = { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } };
  const sketch = sketchSite(site as Site, route, vehicle, 'truck');
  expect(sketch.match(/class="concrete"/g)).toHaveLength(1);
  expect(sketch.match(/class="soil"/g)).toHaveLength(1);
});
