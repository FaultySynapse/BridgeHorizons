import { ExtrudeGeometry, type Group, MeshStandardMaterial, Shape } from 'three';
import {
  box,
  DARK,
  GLASS,
  LAMP,
  Parts,
  STEEL,
  sheet,
  TAIL,
  type VehicleModel,
  wheelPair,
} from './vehicle-parts';

/** PLACEHOLDER (#17): sizes chosen by eye, in metres, with heights from the road. */
const WHEEL_RADIUS = 0.33;
const WIDTH = 1.76;
/** How far it goes beyond its axles. */
const OVERHANG = { front: 0.85, rear: 0.8 };
const [BOTTOM, SILL, ROOF] = [0.24, 0.92, 1.46];
const [ARCH, PILLAR] = [WHEEL_RADIUS + 0.06, 0.07];

const PAINT = new MeshStandardMaterial({ color: 0xb5471b, roughness: 0.3, metalness: 0.15 });

type Outline = [number, number][];

function carBody(axles: readonly number[]): Group {
  const parts = new Parts();
  const rear = Math.min(...axles) - OVERHANG.rear;
  const front = Math.max(...axles) + OVERHANG.front;

  parts.add(PAINT, lowerBody(rear, front, axles));
  // Glass as wide as the cabin, with the roof and pillars around it.
  const [tail, back, screen, bonnet] = [rear + 0.12, rear + 0.62, front - 1.95, front - 1.12];
  const cabin = WIDTH - 0.24;
  const glass: Outline = [
    [tail, SILL],
    [bonnet, SILL],
    [screen, ROOF - 0.03],
    [back, ROOF - 0.03],
  ];
  parts.add(GLASS, sheet(glass, cabin));
  const middle = (back + screen) / 2;
  const slanted = (low: number, high: number): Outline => [
    [low, SILL],
    [low + PILLAR, SILL],
    [high + PILLAR, ROOF],
    [high, ROOF],
  ];
  for (const pillar of [
    slanted(tail - 0.02, back - 0.02),
    slanted(middle, middle),
    slanted(bonnet - PILLAR + 0.02, screen - PILLAR + 0.02),
  ]) {
    // Only at the sides, so that the windscreen stays clear.
    for (const side of [-1, 1]) {
      parts.add(PAINT, sheet(pillar, 0.06).translate(0, 0, side * (cabin / 2 - 0.02)));
    }
  }
  parts.add(PAINT, box([back - 0.04, screen + 0.04], [ROOF - 0.04, ROOF + 0.02], cabin + 0.02));

  parts.add(DARK, box([front - 0.1, front + 0.03], [BOTTOM, 0.42], WIDTH - 0.1));
  parts.add(DARK, box([rear - 0.03, rear + 0.1], [BOTTOM, 0.42], WIDTH - 0.1));
  for (const side of [-1, 1]) {
    parts.add(LAMP, box([front - 0.12, front + 0.02], [0.58, 0.7], 0.36, side * 0.62));
    parts.add(TAIL, box([rear - 0.02, rear + 0.1], [0.66, 0.8], 0.3, side * 0.68));
    // Doors, their handles, and mirrors.
    const face = side * (WIDTH / 2);
    for (const [x, low] of [
      // The rear one ends above the wheel.
      [middle - 0.72, WHEEL_RADIUS + ARCH + 0.03],
      [middle + 0.02, BOTTOM + 0.12],
      [middle + 0.92, BOTTOM + 0.12],
    ] as const) {
      parts.add(DARK, box([x, x + 0.015], [low, SILL - 0.02], 0.01, face));
    }
    for (const x of [middle - 0.58, middle + 0.14]) {
      parts.add(STEEL, box([x - 0.07, x + 0.07], [0.78, 0.81], 0.04, face));
    }
    parts.add(PAINT, box([bonnet - 0.35, bonnet - 0.2], [SILL, SILL + 0.13], 0.16, face));
  }
  return parts.group();
}

/** From the side, up to the windows, with an arch over each wheel. */
function lowerBody(rear: number, front: number, axles: readonly number[]) {
  const shape = new Shape();
  shape.moveTo(rear, BOTTOM + 0.05);
  const half = Math.sqrt(ARCH ** 2 - (WHEEL_RADIUS - BOTTOM) ** 2);
  const start = Math.asin((BOTTOM - WHEEL_RADIUS) / ARCH);
  for (const axle of axles.toSorted((a, b) => a - b)) {
    shape.lineTo(axle - half, BOTTOM);
    shape.absarc(axle, WHEEL_RADIUS, ARCH, Math.PI - start, start, true);
  }
  shape
    .lineTo(front, BOTTOM + 0.05)
    .lineTo(front, 0.68)
    .lineTo(front - 0.25, 0.8)
    .lineTo(front - 1.1, SILL)
    .lineTo(rear + 0.05, SILL)
    .lineTo(rear, 0.8);
  shape.closePath();
  const bevel = 0.04;
  return new ExtrudeGeometry(shape, {
    depth: WIDTH - 2 * bevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
  }).translate(0, 0, bevel - WIDTH / 2);
}

export const CAR_MODEL: VehicleModel = {
  radius: WHEEL_RADIUS,
  body: carBody,
  wheels: () => wheelPair({ radius: WHEEL_RADIUS, tyre: 0.21, width: WIDTH }),
};
