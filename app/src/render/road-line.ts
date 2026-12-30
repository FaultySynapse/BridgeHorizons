import type { AnalysisMesh, MemberArea, Outline } from '../engine';

/** Pieces of a surface to drive on, as x and y of both ends of each, in metres. */
export type RoadLine = number[];

/** Rise per metre from which a top is the end of a member and not a slope. As `FACE` in the core. */
const FACE = 1.9;

/** The tops of a member, for a road that has not been analysed. */
export function topsOf({ outline, holes }: MemberArea): RoadLine {
  // The material is on the left of each ring this way.
  return [
    facingUp(outline, areaOf(outline) > 0),
    ...holes.map((h) => facingUp(h, areaOf(h) < 0)),
  ].flat();
}

/** The road of an analysed structure, moved `exaggeration` times as far as it really moves. */
export function movedRoad(
  { nodes, road }: AnalysisMesh,
  displacements: ArrayLike<number>,
  exaggeration: number,
): RoadLine {
  const line: RoadLine = [];
  for (const node of road ?? []) {
    for (const i of [2 * node, 2 * node + 1]) {
      line.push((nodes[i] ?? 0) + exaggeration * (displacements[i] ?? 0));
    }
  }
  return line;
}

/** Pieces of ramp, as x, y and the height above that at both ends of each, in metres. */
export type Ramps = number[];

/** Numbers for each piece of `Road.ramps`. */
const PIECE = 6;
/** How far from the road a ramp can be and still lie on it, in metres. */
const NEAR = 0.02;

/** A place on the road: how far it is from node `a` to node `b`, as a share. */
interface Place {
  a: number;
  b: number;
  share: number;
}
/** What each piece lies on, or null for the ground. Kept, because only a break changes it. */
let lastPlaces: { ramps: Float64Array; road: Uint32Array; on: (Place | null)[] } | null = null;

/** Ramps where they are built. */
export function standingRamps(ramps: Float64Array): Ramps {
  return moveRamps(ramps, () => [0, 0]);
}

/**
 * Ramps of an analysed structure. Each moves with the road that it lies on, also after a break, and
 * those on the ground stay.
 */
export function movedRamps(
  ramps: Float64Array,
  { nodes, road }: AnalysisMesh,
  displacements: ArrayLike<number>,
  exaggeration: number,
): Ramps {
  if (!road) return standingRamps(ramps);
  const at = (values: ArrayLike<number>, node: number) =>
    [values[2 * node] ?? 0, values[2 * node + 1] ?? 0] as const;
  /** The pair of nodes with this place between them, and how far along it is. */
  const lyingOn = (x: number, y: number): Place | null => {
    for (let i = 0; i < road.length; i += 2) {
      const [a, b] = [road[i] ?? 0, road[i + 1] ?? 0];
      const [[x0, y0], [x1, y1]] = [at(nodes, a), at(nodes, b)];
      const share = (x - x0) / (x1 - x0);
      if (share >= 0 && share <= 1 && Math.abs(y0 + share * (y1 - y0) - y) < NEAR)
        return { a, b, share };
    }
    return null;
  };
  let places = lastPlaces;
  if (places?.ramps !== ramps || places.road !== road) {
    places = { ramps, road, on: middlesOf(ramps).map(([x, y]) => lyingOn(x, y)) };
    lastPlaces = places;
  }
  const { on } = places;
  return moveRamps(ramps, (piece) => {
    const place = on[piece];
    if (!place) return [0, 0];
    const { a, b, share } = place;
    const [[u0, v0], [u1, v1]] = [at(displacements, a), at(displacements, b)];
    return [exaggeration * (u0 + share * (u1 - u0)), exaggeration * (v0 + share * (v1 - v0))];
  });
}

function middlesOf(ramps: Float64Array): [number, number][] {
  const middles: [number, number][] = [];
  for (let i = 0; i < ramps.length; i += PIECE) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = ramps.subarray(i, i + PIECE);
    middles.push([(x0 + x1) / 2, (y0 + y1) / 2]);
  }
  return middles;
}

/** `move` tells how far each piece has moved as a whole, so that none is torn at a break. */
function moveRamps(ramps: Float64Array, move: (piece: number) => [number, number]): Ramps {
  const moved: Ramps = [];
  for (let i = 0; i < ramps.length; i += PIECE) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, rise0 = 0, rise1 = 0] = ramps.subarray(i, i + PIECE);
    const [u, v] = move(i / PIECE);
    moved.push(x0 + u, y0 + v, rise0, x1 + u, y1 + v, rise1);
  }
  return moved;
}

function facingUp(ring: Outline, materialOnLeft: boolean): RoadLine {
  const line: RoadLine = [];
  forEachEdge(ring, (x0, y0, x1, y1) => {
    const run = materialOnLeft ? x0 - x1 : x1 - x0;
    if (run > 0 && Math.abs(y1 - y0) <= FACE * run) line.push(x0, y0, x1, y1);
  });
  return line;
}

/** Positive if the ring goes round anticlockwise. */
function areaOf(ring: Outline): number {
  let twice = 0;
  forEachEdge(ring, (x0, y0, x1, y1) => {
    twice += x0 * y1 - x1 * y0;
  });
  return twice / 2;
}

function forEachEdge(
  ring: Outline,
  visit: (x0: number, y0: number, x1: number, y1: number) => void,
): void {
  for (let i = 0; i < ring.length; i += 2) {
    const next = (i + 2) % ring.length;
    visit(ring[i] ?? 0, ring[i + 1] ?? 0, ring[next] ?? 0, ring[next + 1] ?? 0);
  }
}
