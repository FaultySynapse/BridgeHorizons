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
