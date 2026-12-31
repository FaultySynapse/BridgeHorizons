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
import type { MemberArea, Point } from '../../engine';
import type { Box } from './pieces';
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

/** What a round brush covers that goes along these lines, and reaches this far to each side in metres. */
export function painted(
  lines: readonly { readonly points: readonly Point[]; readonly reach: number }[],
): MemberArea[] {
  const paths = lines.flatMap(({ points, reach }) => {
    const path = points.map(whole);
    const by = reach * SCALE;
    // About twenty corners all around, which looks round at the size of a brush.
    return inflatePaths([path], by, JoinType.Round, EndType.Round, 2, by / 80);
  });
  return paths.length > 0 ? treeOf(ClipType.Union, paths, []) : [];
}

/** An area in parts that are not longer than this in either direction, in metres. */
export function tilesOf(area: MemberArea, size: number): MemberArea[] {
  const [left, low, right, high] = boxOf(area);
  const [columns, rows] = [right - left, high - low].map((long) =>
    Math.max(1, Math.ceil(long / size - 1e-6)),
  ) as [number, number];
  if (columns * rows === 1) return [area];
  // In four goes, because tiles that touch would come out as one.
  const goes: MemberArea[][] = [[], [], [], []];
  const x = (i: number) => left + ((right - left) * i) / columns;
  const y = (j: number) => low + ((high - low) * j) / rows;
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      goes[(i % 2) + 2 * (j % 2)]?.push(boxFrom(x(i), y(j), x(i + 1), y(j + 1)));
    }
  }
  return goes.flatMap((tiles) => shared([area], tiles));
}

export const boxFrom = (left: number, low: number, right: number, high: number): MemberArea => ({
  outline: new Float64Array([left, low, right, low, right, high, left, high]),
  holes: [],
});

/** What surrounds it. */
export function boxOf({ outline }: MemberArea): Box {
  let [left, low, right, high] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < outline.length; i += 2) {
    const [x, y] = [outline[i] as number, outline[i + 1] as number];
    left = Math.min(left, x);
    right = Math.max(right, x);
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return [left, low, right, high];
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

const whole = ({ x, y }: Point) => ({ x: Math.round(x * SCALE), y: Math.round(y * SCALE) });

/** Outlines run anticlockwise and holes clockwise. */
const pathsOf = (areas: Areas): Paths64 =>
  areas.flatMap(({ outline, holes }) =>
    [outline, ...holes].map((ring, i) => {
      const points = pointsOf(ring);
      const path = points.map(whole);
      return signedArea(points) > 0 === (i === 0) ? path : path.reverse();
    }),
  );
