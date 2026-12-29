import { expect, test } from 'vitest';
import type { VehicleState } from '../engine';
import { drawnVehicle } from './vehicle-pose';

/** On a surface that has sunk by 1 cm under the front axle and 3 cm under the rear one. */
const truck: VehicleState = {
  position: { x: 3, y: 1.38 },
  angle: 0.005,
  wheels: [
    { bottom: { x: 5, y: -0.01 }, shift: { x: 0, y: -0.01 }, onStructure: { x: 0, y: 0 } },
    { bottom: { x: 1, y: -0.03 }, shift: { x: 0, y: -0.03 }, onStructure: { x: 0, y: 0 } },
  ],
};

test('is where the simulation says when movement has its real size', () => {
  const { position, angle, wheels } = drawnVehicle(truck, 1);
  expect({ position, angle }).toEqual({ position: truck.position, angle: truck.angle });
  expect(wheels).toEqual(truck.wheels.map(({ bottom }) => bottom));
});

test('stays on a surface whose movement is enlarged', () => {
  const { position, angle, wheels } = drawnVehicle(truck, 10);
  expect(wheels[0]?.y).toBeCloseTo(-0.1);
  expect(wheels[1]?.y).toBeCloseTo(-0.3);
  // As far above the middle between its wheels as before, and turned with them.
  expect(position.y - -0.2).toBeCloseTo(truck.position.y - -0.02);
  expect(angle).toBeCloseTo(0.05, 3);
});

test('stands on the structure as built when movement is not shown', () => {
  const { wheels } = drawnVehicle(truck, 0);
  for (const { y } of wheels) expect(y).toBeCloseTo(0);
});

test('can be drawn standing on its nose', () => {
  const [front] = truck.wheels;
  if (!front) throw new Error('No wheel');
  const upright = { ...truck, wheels: [front, front] };
  expect(drawnVehicle(upright, 10).position.y).toBeCloseTo(1.38 - 0.09);
});
