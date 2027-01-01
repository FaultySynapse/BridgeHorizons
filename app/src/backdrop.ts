/** The kinds of place that a bridge can stand in. Any scenario can use any of them. */
export type Backdrop =
  | 'forestRiver'
  | 'cityRiver'
  | 'cityRoad'
  | 'shippingChannel'
  | 'canyon'
  | 'airport'
  | 'valley'
  | 'estuary'
  | 'gorge'
  | 'sound'
  | 'strait'
  | 'yard';

/** What the picture of a place and the view of it have to agree on. */
export interface Setting {
  /** What is at the bottom of the gap. */
  readonly floor: 'water' | 'road' | 'dirt';
  /** How far that is below the lowest ground that the player builds on, in metres. */
  readonly below: number;
  /**
   * How far the bed is below the water where that lies at the bottom of the gap, in metres. It is drawn
   * uneven, so this is only about right.
   */
  readonly bed?: number;
  /** How deep the water is over the lowest place of ground that goes on from bank to bank, in metres. */
  readonly stream?: number;
  readonly horizon: 'hills' | 'buildings' | 'rocks' | 'cranes';
}

/**
 * PLACEHOLDER (#248). Nothing stops a bridge from reaching down to the floor, but `below` has to leave
 * room for the ships and boats of the scenarios that `keepClear` for them.
 */
export const SETTINGS: Readonly<Record<Backdrop, Setting>> = {
  // A little above the foot of the ground, so that it stands in the water.
  forestRiver: { floor: 'water', below: -0.4, bed: 1.9, horizon: 'hills' },
  cityRiver: { floor: 'water', below: 1, bed: 2.7, horizon: 'buildings' },
  // Room for lorries.
  cityRoad: { floor: 'road', below: 2.5, horizon: 'buildings' },
  // Room for boats, though not for the largest ships.
  shippingChannel: { floor: 'water', below: 8, bed: 6, horizon: 'buildings' },
  canyon: { floor: 'water', below: 34, bed: 2.1, horizon: 'rocks' },
  airport: { floor: 'road', below: 2.5, horizon: 'buildings' },
  // All from here on follow the ground, which goes on from bank to bank.
  valley: { floor: 'water', below: 2, stream: 1, horizon: 'hills' },
  estuary: { floor: 'water', below: 2, stream: 1.5, horizon: 'hills' },
  gorge: { floor: 'water', below: 2, stream: 2, horizon: 'hills' },
  // Deep enough for ships, and low enough for them to pass under the bridge.
  sound: { floor: 'water', below: 2, stream: 29, horizon: 'buildings' },
  strait: { floor: 'water', below: 2, stream: 31, horizon: 'hills' },
  // Only for the lessons, so that they look like a place to practise. Room for lorries.
  yard: { floor: 'dirt', below: 2.5, horizon: 'cranes' },
};
