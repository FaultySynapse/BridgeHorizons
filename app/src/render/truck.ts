import {
  type BufferGeometry,
  ExtrudeGeometry,
  type Group,
  MeshStandardMaterial,
  Path,
  Shape,
} from 'three';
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

/**
 * PLACEHOLDER (#17): sizes chosen by eye, in metres, with heights from the road. Only the places of
 * the axles come from the simulation.
 */
const WHEEL_RADIUS = 0.5;
const TYRE_WIDTH = 0.36;
const WIDTH = 2.5;
/** How far it goes beyond its first and last axle. */
const OVERHANG = 0.95;
const CAB = { length: 1.9, width: 2.4, bottom: 0.55, sill: 1.75, roof: 2.95 };
const CARGO = { bottom: 1.15, top: 3.25, gap: 0.15 };
const FRAME = { bottom: 0.8, top: 1.1, width: 1.1 };
const RIB_SPACING = 0.5;

const PAINT = new MeshStandardMaterial({ color: 0xb5471b, roughness: 0.35 });
const PANEL = new MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.55 });

/** All of a truck but its wheels, facing right. `axles` are places along it, and 0 is the road. */
function truckBody(axles: readonly number[]): Group {
  const parts = new Parts();
  const add = parts.add;
  const foremost = Math.max(...axles);
  const [rear, front] = [Math.min(...axles) - OVERHANG, foremost + OVERHANG];
  const back = front - CAB.length;
  const cargoEnd = back - CARGO.gap;

  add(PAINT, cab(back, front, foremost));
  add(DARK, box([rear, front - 0.3], [FRAME.bottom, FRAME.top], FRAME.width));
  addCabDetails(add, back, front);

  add(PANEL, box([rear, cargoEnd], [CARGO.bottom, CARGO.top], WIDTH));
  const ribs = Math.max(1, Math.round((cargoEnd - rear) / RIB_SPACING));
  for (let i = 0; i <= ribs; i++) {
    const x = rear + 0.03 + ((cargoEnd - rear - 0.06) * i) / ribs;
    add(PANEL, box([x - 0.03, x + 0.03], [CARGO.bottom, CARGO.top], WIDTH + 0.05));
  }
  // A little lower and higher than the box, because two surfaces in one place flicker.
  for (const y of [CARGO.bottom - 0.02, CARGO.top - 0.08]) {
    add(STEEL, box([rear - 0.01, cargoEnd + 0.01], [y, y + 0.1], WIDTH + 0.07));
  }
  for (const side of [-1, 1]) {
    add(TAIL, box([rear - 0.04, rear], [0.9, 1.05], 0.35, side * 0.95));
    for (const [from, to] of gapsBetween(axles)) {
      // A rail along each open stretch, so that nothing gets under the wheels.
      for (const y of [0.5, 0.75]) add(STEEL, box([from, to], [y, y + 0.09], 0.05, side * 1.15));
    }
  }
  for (const axle of axles) {
    if (axle !== foremost) add(DARK, mudguard(axle));
  }

  return parts.group();
}

/** The open stretches between wheels that are long enough for a rail, from rear to front. */
export function gapsBetween(axles: readonly number[]): [number, number][] {
  const inOrder = axles.toSorted((a, b) => a - b);
  const room = WHEEL_RADIUS + 0.15;
  return inOrder.slice(1).flatMap((next, i): [number, number][] => {
    const [from, to] = [(inOrder[i] ?? 0) + room, next - room];
    return to - from > 0.8 ? [[from, to]] : [];
  });
}

/** Seen from the side, with a slanted windscreen and an arch over the wheel. */
function cab(back: number, front: number, axle: number): BufferGeometry {
  const { bottom, sill, roof, width } = CAB;
  const arch = WHEEL_RADIUS + 0.1;
  const half = Math.sqrt(arch ** 2 - (bottom - WHEEL_RADIUS) ** 2);
  const start = Math.asin((bottom - WHEEL_RADIUS) / arch);
  const side = new Shape();
  side
    .moveTo(front, bottom)
    .lineTo(front, sill)
    .lineTo(front - 0.2, roof - 0.12);
  side
    .lineTo(front - 0.4, roof)
    .lineTo(back, roof)
    .lineTo(back, bottom);
  side.lineTo(axle - half, bottom);
  side.absarc(axle, WHEEL_RADIUS, arch, Math.PI - start, start, true);
  side.closePath();
  return new ExtrudeGeometry(side, { depth: width, bevelEnabled: false }).translate(
    0,
    0,
    -width / 2,
  );
}

function addCabDetails(add: Parts['add'], back: number, front: number): void {
  const { sill, roof, width } = CAB;
  // The same slant as the front of the cab, just ahead of it.
  const lean = 0.2 / (roof - 0.12 - sill);
  const [low, high] = [sill + 0.05, roof - 0.2];
  const at = (y: number) => front - lean * (y - sill);
  add(
    GLASS,
    sheet(
      [
        [at(low) - 0.05, low],
        [at(low) + 0.015, low],
        [at(high) + 0.015, high],
        [at(high) - 0.05, high],
      ],
      width - 0.25,
    ),
    sheet(
      [
        [front - 1.15, sill + 0.05],
        [front - 0.2, sill + 0.05],
        [front - 0.36, roof - 0.25],
        [front - 1.15, roof - 0.25],
      ],
      width + 0.02,
    ),
  );
  add(
    DARK,
    box([front - 0.05, front + 0.12], [0.45, 0.8], width + 0.04),
    box([front - 0.02, front + 0.02], [0.95, 1.5], width - 0.9),
    // The line of the door.
    box([front - 1.24, front - 1.22], [1.15, roof - 0.15], width + 0.015),
    box([back - 0.1, back], [FRAME.top, roof - 0.5], 0.3, -0.8),
  );
  for (const side of [-1, 1]) {
    add(LAMP, box([front - 0.02, front + 0.03], [0.95, 1.15], 0.35, side * 0.95));
    add(DARK, box([front - 0.08, front + 0.02], [1.95, 2.45], 0.2, side * (width / 2 + 0.17)));
    add(STEEL, box([front - 1.15, front - 1], [1.5, 1.54], 0.05, side * (width / 2 + 0.02)));
  }
}

function mudguard(axle: number): BufferGeometry {
  const ring = new Shape();
  const [inner, outer] = [WHEEL_RADIUS + 0.06, WHEEL_RADIUS + 0.1];
  ring.absarc(axle, WHEEL_RADIUS, outer, 0.35, Math.PI - 0.35, false);
  const inside = new Path().absarc(axle, WHEEL_RADIUS, inner, Math.PI - 0.35, 0.35, true);
  for (const { x, y } of inside.getPoints(12)) ring.lineTo(x, y);
  ring.closePath();
  const depth = WIDTH - 0.04;
  return new ExtrudeGeometry(ring, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export const TRUCK_MODEL: VehicleModel = {
  radius: WHEEL_RADIUS,
  body: truckBody,
  wheels: () => wheelPair({ radius: WHEEL_RADIUS, tyre: TYRE_WIDTH, width: WIDTH }),
};
