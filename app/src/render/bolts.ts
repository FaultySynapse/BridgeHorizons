import { CylinderGeometry, InstancedMesh, Matrix4, MeshStandardMaterial } from 'three';
import type { JointShape, MemberArea, Point } from '../engine';
import { isInside } from './bracing';
import { castShadows } from './daylight';
import type { Place } from './layout';

/** The head of a bolt on one side of the bridge. The other side has one opposite. */
export interface Bolt {
  /** The member that it is on, by index. */
  readonly member: number;
  readonly at: Point;
  /** How far the surface under it is from the middle of the bridge, in metres. */
  readonly z: number;
}

/** PLACEHOLDER (#17): sizes chosen by eye, in metres. They say nothing about strength. */
const RADIUS = 0.045;
const HEIGHT = 0.05;
const SPACING = 0.2;
/** Room between a bolt and the edge of what it goes through. */
const EDGE = 0.09;
/** The most in a row, so that large joints get larger gaps and not hundreds of bolts. */
const MOST = 8;

/** One head for all, so nobody may dispose of it. It points at the player. */
const HEAD = new CylinderGeometry(RADIUS, RADIUS, HEIGHT, 6).rotateX(Math.PI / 2);
const METAL = new MeshStandardMaterial({ color: 0x8d979c, metalness: 0.8, roughness: 0.4 });

/** Bolts in rows on every bolted joint between two members, on the one in front. */
export function boltsOf(joints: readonly JointShape[], places: readonly Place[]): Bolt[] {
  return joints.flatMap(({ joint, between: [a, b], region }) => {
    if (joint.type !== 'bolted' || !('member' in a) || !('member' in b)) return [];
    const [first, second] = [places[a.member], places[b.member]];
    if (!first || !second) return [];
    const [member, z] =
      first.front >= second.front ? [a.member, first.front] : [b.member, second.front];
    return spotsIn(region).map((at) => ({ member, at, z }));
  });
}

function spotsIn(region: MemberArea): Point[] {
  const [xs, ys] = [0, 1].map((axis) =>
    Array.from(region.outline).filter((_, i) => i % 2 === axis),
  ) as [number[], number[]];
  const spots = rowAcross(xs).flatMap((x) => rowAcross(ys).map((y) => ({ x, y })));
  const roomy = spots.filter(({ x, y }) =>
    [-EDGE, EDGE].every((d) => isIn({ x: x + d, y }, region) && isIn({ x, y: y + d }, region)),
  );
  if (roomy.length > 0) return roomy;
  // Small or narrow, but one is enough to show that it is bolted.
  const middle = { x: average(xs), y: average(ys) };
  return isIn(middle, region) ? [middle] : [];
}

const isIn = (at: Point, { outline, holes }: MemberArea) =>
  isInside(at, outline) && !holes.some((hole) => isInside(at, hole));
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Places at even steps, the same distance from both ends of these values. */
function rowAcross(values: number[]): number[] {
  const [from, to] = [Math.min(...values), Math.max(...values)];
  const count = Math.min(MOST, Math.max(1, Math.round((to - from) / SPACING) - 1));
  const step = (to - from) / (count + 1);
  return Array.from({ length: count }, (_, i) => from + (i + 1) * step);
}

/** Draws bolts, each on both sides. Dispose of the mesh when done, but not of its geometry. */
export function boltMesh(bolts: readonly Bolt[]): InstancedMesh {
  const mesh = new InstancedMesh(HEAD, METAL, 2 * bolts.length);
  bolts.forEach((bolt, i) => {
    placeBolt(mesh, i, bolt, bolt.at);
  });
  castShadows(mesh);
  return mesh;
}

/** Puts the bolt with this index somewhere along the bridge, on both sides. */
export function placeBolt(mesh: InstancedMesh, index: number, { z }: Bolt, { x, y }: Point): void {
  mesh.setMatrixAt(2 * index, new Matrix4().makeTranslation(x, y, z));
  mesh.setMatrixAt(2 * index + 1, new Matrix4().makeTranslation(x, y, -z));
}
