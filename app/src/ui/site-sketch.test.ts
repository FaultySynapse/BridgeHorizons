import { expect, test } from 'vitest';
import type { Backdrop } from '../backdrop';
import type { MaterialId, Site, Vehicle } from '../engine';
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
    'forestRiver',
  );
  // Up is negative in SVG.
  expect(sketch).toContain('class="gap" d="M-10 0L10 -2"');
  expect(sketch.match(/class="concrete"/g)).toHaveLength(3);
  // The water leaves the top of the pier dry.
  expect(Number(/class="water"[^>]* y="([^"]+)"/.exec(sketch)?.[1])).toBeGreaterThan(3);
  expect(sketch.match(/class="wheel"/g)).toHaveLength(3);
});

test('shows what has to stay clear', () => {
  const site = { anchors: [block(-14, -10, 0), block(10, 14, 0)] };
  const route = { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } };
  const clear = [{ left: -5, right: 7, bottom: -4, top: -1 }];
  const sketch = sketchSite(site, route, vehicle, 'truck', 'forestRiver', clear);
  expect(sketch).toMatch(/class="clear" x="-5" y="1" width="12" height="3"/);
  expect(sketchSite(site, route, vehicle, 'truck', 'forestRiver')).not.toContain('class="clear"');
});

test('its frame holds the whole site and a vehicle longer than the bank', () => {
  const site = { anchors: [block(-14, -10, 0), block(10, 14, 2)] };
  const sketch = sketchSite(
    site,
    { from: { x: -14, y: 0 }, to: { x: 14, y: 2 } },
    vehicle,
    'truck',
    'forestRiver',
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
    const sketch = sketchSite(site, route, vehicle, look, 'forestRiver');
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
  const sketch = sketchSite(site as Site, route, vehicle, 'truck', 'forestRiver');
  expect(sketch.match(/class="concrete"/g)).toHaveLength(1);
  expect(sketch.match(/class="soil"/g)).toHaveLength(1);
});

test('shows what is in the gap and behind it, deeper where the place is', () => {
  const site = { anchors: [block(-14, -10, 0), block(10, 14, 0)] };
  const route = { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } };
  const draw = (backdrop: Backdrop) => sketchSite(site, route, vehicle, 'truck', backdrop);
  const depth = (sketch: string, floor: string) => {
    const y = Number(new RegExp(`class="${floor}"[^>]* y="([^"]+)"`).exec(sketch)?.[1]);
    const [, top = 0, , height = 0] = (/viewBox="([^"]+)"/.exec(sketch)?.[1] ?? '')
      .split(' ')
      .map(Number);
    expect(y).toBeLessThan(top + height);
    return y;
  };
  const river = draw('forestRiver');
  expect(river).toContain('class="hills"');
  const canyon = draw('canyon');
  expect(canyon).toContain('class="rocks"');
  expect(depth(canyon, 'water')).toBeGreaterThan(depth(river, 'water'));
  const road = draw('cityRoad');
  expect(road).toContain('class="near"');
  expect(road).not.toContain('class="water"');
  expect(depth(road, 'road')).toBeGreaterThan(2);
});

test('water stands in the lowest place of ground that goes on, not on what lies under it', () => {
  const layer = (material: MaterialId, tops: [number, number][], depth: number) => ({
    body: {
      material,
      curve: 'layer' as const,
      stations: tops.map(([x, y]) => ({ position: { x, y: y - depth / 2 }, height: depth })),
    },
  });
  const slope: [number, number][] = [
    [-10, -1],
    [0, -6],
    [10, -1],
  ];
  const deeper = slope.map(([x, y]): [number, number] => [x, y - 4]);
  const anchors = [
    block(-14, -10, 0),
    layer('soil', slope, 4),
    layer('rock', deeper, 3),
    block(10, 14, 0),
  ];
  const route = { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } };
  const sketch = sketchSite({ anchors }, route, vehicle, 'truck', 'valley');
  // 1 m deep, and up is negative in SVG.
  expect(Number(/class="water"[^>]* y="([^"]+)"/.exec(sketch)?.[1])).toBeCloseTo(5);
});

test('the road ends where the ground begins to slope down', () => {
  const tops = [
    [-20, 0],
    [-12, 0],
    [-10, -1],
    [-6, -4],
  ] as const;
  const rock: Site['anchors'][number] = {
    body: {
      material: 'rock',
      curve: 'layer',
      stations: tops.map(([x, y]) => ({ position: { x, y: y - 3 }, height: 6 })),
    },
  };
  const route = { from: { x: -20, y: 0 }, to: { x: 14, y: 0 } };
  const site = { anchors: [rock, block(10, 14, 0)] };
  expect(sketchSite(site, route, vehicle, 'truck', 'valley')).toContain('d="M-12 0L10 0"');
});

test('the yard is bare earth under cranes', () => {
  const site = { anchors: [block(-14, -10, 0), block(10, 14, 0)] };
  const route = { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } };
  const sketch = sketchSite(site, route, vehicle, 'truck', 'yard');
  expect(sketch).toContain('class="dirt"');
  expect(sketch).toContain('class="crane"');
  expect(sketch).not.toMatch(/class="(water|road)" x="-300" y="[^"]*" width="600"/);
});
