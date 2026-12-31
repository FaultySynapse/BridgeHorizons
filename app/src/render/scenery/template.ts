import type { Object3D } from 'three';
import type { Room } from '../layout';
import type { Land } from './land';
import type { Motion } from './motion';
import type { Surfaces } from './surfaces';

/** Where a template has to fit in. */
export interface Place extends Land {
  readonly room: Room;
  readonly surfaces: Surfaces;
  /** How deep the water is over the lowest place between the banks, in metres. */
  readonly stream: number;
  /** Takes what moves. It must not move into where the bridge goes, but may on the floor below it. */
  readonly motion: Motion;
}

/**
 * Builds everything around the ground of a scenario but the sky. It has to work for any ground, so
 * it takes all places from the `Place`. All but the floor stays behind the front of the bridge.
 */
export type Template = (place: Place) => Object3D[];
