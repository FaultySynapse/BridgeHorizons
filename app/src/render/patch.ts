import { ShapeUtils } from 'three';
import type { AnalysisMesh, MemberArea } from '../engine';
import { memberShape } from './member-geometry';
import type { Spot } from './spot';

type Vertex = readonly [x: number, y: number];

/** Pieces smaller than this, in square metres, come from rounding. */
const SMALLEST = 1e-9;

/** A part of the material, as triangles: every three spots are the corners of one. */
export type Patch = Pick<Spot, 'triangle' | 'weights'>[];

/**
 * The material of one member that lies in an area, as built. Every corner is on one triangle of the
 * mesh, so that the patch bends, breaks and falls along with it.
 */
export function patchIn(area: MemberArea, mesh: AnalysisMesh, member: number): Patch {
  const { nodes, triangles, members } = mesh;
  const pieces = triangulate(area).map((corners) => ({ corners, box: boxOf(corners) }));
  const patch: Patch = [];
  const end = members?.[member] ?? 0;
  for (let triangle = members?.[member - 1] ?? 0; triangle < end; triangle++) {
    const material = [0, 1, 2].map((corner): Vertex => {
      const node = triangles[3 * triangle + corner] ?? 0;
      return [nodes[2 * node] ?? 0, nodes[2 * node + 1] ?? 0];
    });
    const box = boxOf(material);
    for (const piece of pieces) {
      if (!meet(box, piece.box)) continue;
      const shared = clip(piece.corners, material);
      const [first, ...others] = shared.map((at) => ({ triangle, weights: weigh(at, material) }));
      for (const [i, second] of others.entries()) {
        const third = others[i + 1];
        if (!first || !third) break;
        if (areaOf([shared[0], shared[i + 1], shared[i + 2]] as Vertex[]) > SMALLEST) {
          patch.push(first, second, third);
        }
      }
    }
  }
  return patch;
}

/** Triangles that cover the area, anticlockwise. */
function triangulate(area: MemberArea): Vertex[][] {
  const { shape, holes } = memberShape(area).extractPoints(1);
  const points = [shape, ...holes].flat();
  return ShapeUtils.triangulateShape(shape, holes).map((corners) => {
    const triangle = corners.map((i): Vertex => [points[i]?.x ?? 0, points[i]?.y ?? 0]);
    return areaOf(triangle) < 0 ? triangle.reverse() : triangle;
  });
}

/** What two convex shapes share. `by` is anticlockwise. */
function clip(shape: readonly Vertex[], by: readonly Vertex[]): Vertex[] {
  let left = [...shape];
  for (const [i, from] of by.entries()) {
    const to = by[(i + 1) % by.length] as Vertex;
    const inside = (at: Vertex) => areaOf([from, to, at]);
    left = left.flatMap((at, j) => {
      const next = left[(j + 1) % left.length] as Vertex;
      const [here, there] = [inside(at), inside(next)];
      const kept = here >= 0 ? [at] : [];
      if (here >= 0 === there >= 0) return kept;
      const share = here / (here - there);
      return [...kept, [at[0] + share * (next[0] - at[0]), at[1] + share * (next[1] - at[1])]];
    });
  }
  return left;
}

/** How much each corner of a triangle counts at a place in it. */
function weigh(at: Vertex, [a, b, c]: readonly Vertex[]): [number, number, number] {
  if (!a || !b || !c) return [0, 0, 0];
  const all = areaOf([a, b, c]);
  return [areaOf([at, b, c]) / all, areaOf([a, at, c]) / all, areaOf([a, b, at]) / all];
}

/** Of a triangle. Negative if it is clockwise. */
function areaOf([a, b, c]: readonly Vertex[]): number {
  if (!a || !b || !c) return 0;
  return ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
}

type Box = [left: number, bottom: number, right: number, top: number];

function boxOf(corners: readonly Vertex[]): Box {
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const meet = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
