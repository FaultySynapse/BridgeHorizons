import type { CircleSizes } from './build-tools';
import type { MemberStyle } from './editor';
import type { Anchor, Challenge, Site } from './engine';
import type { Room } from './render/layout';

// Values that stand in for design decisions v has not made yet.

/** PLACEHOLDER: out-of-plane width in metres that the simulation and the cost count with. */
export const STRUCTURE_WIDTH = 4;

/**
 * PLACEHOLDER: how far the front of the bridge and the sides of the roadway are drawn from the
 * middle, and how thick a layer is, in metres. Only for looks (#15). The truck is 2.7 m wide.
 */
export const DRAWN_ROOM: Room = { front: 2.9, inner: 1.9, thickness: 0.42 };

/** PLACEHOLDER: points snap to a grid of this many metres (#25). */
export const GRID_STEP = 1;

/** PLACEHOLDER: height in metres given to every new point. The player picks a profile afterwards. */
export const DEFAULT_HEIGHT = 1;

/** PLACEHOLDER: how much one press changes a height, and the lowest height, in metres (#32). */
export const HEIGHT_STEP = 0.25;
export const LOWEST_HEIGHT = 0.25;

/**
 * PLACEHOLDER: the diameter of a new circle, its steps and the least (#120). Centres snap to a
 * finer grid than points, to fit in the middle of sloped members.
 */
export const CIRCLE: CircleSizes = { size: 0.5, sizeStep: 0.1, least: 0.1, gridStep: 0.25 };

/** PLACEHOLDER: how far past an end of a member the dot to extend it is, in metres (#93). The one
 * that changes the size of a circle is as far from its side. */
export const EXTENSION = 2;

/** PLACEHOLDER: the slender part of a tapered or arched profile, as a share of the deep part. */
export const SLENDER_SHARE = 0.5;

/** PLACEHOLDER: what is selected at the start. Scenarios may choose it later. */
export const FIRST_STYLE: MemberStyle = { material: 'concrete', curve: 'straight' };

/** PLACEHOLDER: the largest movement is drawn about this large, as a share of the structure's size. */
export const SHOWN_MOVEMENT = 0.05;

/** PLACEHOLDER: test loads can make it look this much larger before the whole view is scaled down. */
export const LARGEST_SHOWN_MOVEMENT = 0.25;

/** PLACEHOLDER: two blocks of ground with a 20 m gap, until there are scenarios (#10). */
export const SITE: Site = { anchors: [block(-14, -10), block(10, 14)] };

/** A block with its top at y = 0, held underneath. */
function block(from: number, to: number): Anchor {
  const stations = [from, to].map((x) => ({ position: { x, y: -2 }, height: 4 }));
  return { body: { material: 'concrete', curve: 'straight', stations } };
}

/** PLACEHOLDER: the test loads to choose from in Check, and the first, in kilograms (#75). */
export const LOAD_MASSES = [1, 2, 5, 10, 20, 50, 100, 200].map((tonnes) => 1000 * tonnes);
export const FIRST_LOAD = 10_000;

/** PLACEHOLDER: stands in for a scenario until there are some (#10). None of its numbers are tuned. */
export const CHALLENGE: Challenge = {
  // A loaded truck of 24 tonnes. It goes slowly enough to watch, and not to flip over where an arch
  // leaves the bank.
  vehicle: {
    axles: [
      { position: 0, mass: 6000 },
      { position: 3.8, mass: 9000 },
      { position: 5.1, mass: 9000 },
    ],
    centreHeight: 1.4,
    speed: 4,
  },
  // Across a 20 m gap with 4 m of ground on each side.
  route: { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } },
  goal: [{ type: 'vehiclesCross', within: 40 }],
  // Each can be earned, but not all at once: a timber bridge costs at least $5,000.
  achievements: [
    { type: 'costsAtMost', cost: 7000 },
    { type: 'keepsClearOfFailure', margin: 0.1 },
    { type: 'madeOnlyOf', materials: ['timber'] },
    { type: 'withoutJoints', joint: { type: 'bolted' } },
    { type: 'costsAtMost', cost: 4500 },
  ],
};

/** PLACEHOLDER: how fast a test can run, as a share of real time. The first is chosen at the start. */
export const TEST_SPEEDS = [1, 0.5, 0.25, 0.1] as const;

/** PLACEHOLDER: memory for the saved frames of a test, in bytes, until phones are measured (#8). */
export const TEST_MEMORY = 48 * 1024 * 1024;
