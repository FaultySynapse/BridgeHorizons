import type { Point, VehicleState } from '../engine';

/** Where to draw a vehicle. */
export interface DrawnVehicle {
  position: Point;
  angle: number;
  /** The lowest point of each wheel. */
  wheels: Point[];
}

/**
 * Moves a vehicle along with a surface whose movement is drawn `exaggeration` times as large, so
 * that its wheels stay on it. The body moves and turns with its outermost wheels.
 */
export function drawnVehicle(vehicle: VehicleState, exaggeration: number): DrawnVehicle {
  const more = exaggeration - 1;
  const wheels = vehicle.wheels.map(({ bottom, shift }) => ({
    x: bottom.x + more * shift.x,
    y: bottom.y + more * shift.y,
  }));
  const { position, angle } = vehicle;
  const byPlace = vehicle.wheels.toSorted((a, b) => a.bottom.x - b.bottom.x);
  const [rear, front] = [byPlace[0], byPlace.at(-1)];
  if (!rear || !front || more === 0) return { position, angle, wheels };
  const apart = front.bottom.x - rear.bottom.x;
  // Standing on its nose, both are in one place.
  const share = apart > 0.1 ? (position.x - rear.bottom.x) / apart : 0.5;
  const turn = apart > 0.1 ? Math.atan((more * (front.shift.y - rear.shift.y)) / apart) : 0;
  const between = (a: number, b: number) => a + (b - a) * share;
  return {
    position: {
      x: position.x + more * between(rear.shift.x, front.shift.x),
      y: position.y + more * between(rear.shift.y, front.shift.y),
    },
    angle: angle + turn,
    wheels,
  };
}
