import {
  booleanOpWithPolyTree,
  ClipType,
  EndType,
  FillRule,
  inflatePaths,
  JoinType,
  type Paths64,
  type PolyPath64,
  PolyTree64,
} from 'clipper2-ts';
import type { MemberArea } from '../../engine';
import { pointsOf, signedArea } from './plane';

/** Whole numbers per metre, which make the library exact. */
const SCALE = 1e5;
/** What is smaller comes from rounding, in square metres. */
const SPECK = 1e-5;

type Areas = readonly MemberArea[];

/** All that is in one of these but in none of the others. */
export const without = (areas: Areas, others: Areas): MemberArea[] =>
  areas.length === 0 || others.length === 0
    ? [...areas]
    : combine(ClipType.Difference, areas, others);

/** All that is in any of these, without edges between them. */
export const joined = (areas: Areas): MemberArea[] =>
  areas.length < 2 ? [...areas] : combine(ClipType.Union, areas, []);

/** All that is both in one of these and in one of the others. */
export const shared = (areas: Areas, others: Areas): MemberArea[] =>
  areas.length === 0 || others.length === 0 ? [] : combine(ClipType.Intersection, areas, others);

/** With their edges moved outwards, in metres. */
export function grown(areas: Areas, by: number): MemberArea[] {
  if (areas.length === 0) return [];
  const paths = inflatePaths(pathsOf(areas), by * SCALE, JoinType.Miter, EndType.Polygon, 2);
  return treeOf(ClipType.Union, paths, []);
}

/** In square metres. */
export const sizeOf = (areas: Areas) =>
  areas.reduce(
    (sum, { outline, holes }) =>
      sum +
      Math.abs(signedArea(pointsOf(outline))) -
      holes.reduce((inner, hole) => inner + Math.abs(signedArea(pointsOf(hole))), 0),
    0,
  );

const combine = (type: ClipType, areas: Areas, others: Areas) =>
  treeOf(type, pathsOf(areas), pathsOf(others));

function treeOf(type: ClipType, paths: Paths64, others: Paths64): MemberArea[] {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(type, paths, others, tree, FillRule.NonZero);
  const found: MemberArea[] = [];
  const visit = (node: PolyPath64) => {
    for (let i = 0; i < node.count; i++) {
      const outer = node.child(i);
      const holes: Float64Array<ArrayBuffer>[] = [];
      for (let j = 0; j < outer.count; j++) {
        const hole = outer.child(j);
        holes.push(ringOf(hole));
        visit(hole);
      }
      const area = { outline: ringOf(outer), holes };
      if (sizeOf([area]) > SPECK) found.push(area);
    }
  };
  visit(tree);
  return found;
}

function ringOf({ polygon }: PolyPath64): Float64Array<ArrayBuffer> {
  return new Float64Array((polygon ?? []).flatMap(({ x, y }) => [x / SCALE, y / SCALE]));
}

/** Outlines run anticlockwise and holes clockwise. */
const pathsOf = (areas: Areas): Paths64 =>
  areas.flatMap(({ outline, holes }) =>
    [outline, ...holes].map((ring, i) => {
      const points = pointsOf(ring);
      const path = points.map(({ x, y }) => ({
        x: Math.round(x * SCALE),
        y: Math.round(y * SCALE),
      }));
      return signedArea(points) > 0 === (i === 0) ? path : path.reverse();
    }),
  );
