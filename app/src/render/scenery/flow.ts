import { Matrix4, type Mesh } from 'three';
import { loop } from './motion';
import { Batch } from './shapes';
import { TRAFFIC_ENDS } from './surfaces';
import type { Place } from './template';

/** After this many metres of road, the same cars come again. */
export const ROUND = 330;
const ROUNDS = 3;

/** What drives through under the bridge and past the camera. */
export const TRAFFIC = 'traffic';

/** Cars that drive along the road at the same speed, in metres a second. Towards the player it is more than 0. */
export function stream({ floor, motion, surfaces }: Place, flow: Batch, speed: number): Mesh[] {
  const cars = new Batch();
  for (let round = 0; round < ROUNDS; round++) {
    cars.addAll(flow, new Matrix4().makeTranslation(0, 0, -round * ROUND));
  }
  const meshes = cars.meshes(surfaces('traffic'));
  const shadows = cars.shadows(floor, surfaces('trafficShade'));
  // After the floor and what is painted on it, and before the grid.
  for (const mesh of meshes) mesh.renderOrder = -0.3;
  for (const mesh of shadows) mesh.renderOrder = -0.4;
  const traffic = [...meshes, ...shadows];
  for (const mesh of traffic) mesh.name = TRAFFIC;
  return motion.add(traffic, (object, seconds) => {
    object.position.z = TRAFFIC_ENDS.near + ROUND * loop(speed * seconds, ROUND);
  });
}
