import type { AnalysisMesh, Point } from '../../engine';
import type { Box, Piece } from './pieces';
import { trianglesOf } from './triangles';

/** Triangles of which every corner is held by a triangle of an analysed mesh. */
export interface Clinging {
  /** For each corner, the triangle that holds it. */
  readonly holders: number[];
  /** Three for each corner: how much each corner of the holder counts. */
  readonly weights: number[];
  readonly position: number[];
  readonly normal: number[];
  readonly uv: number[];
}

/** What holds a piece. */
export interface Holding {
  /**
   * The piece in parts that bend along with the material under them. Near `gaps`, it is cut up along
   * the triangles, so that it comes apart or ends there as they do. That takes many more triangles,
   * so nothing else is. Leaves out what has no material under it. The same part is always the same
   * object.
   */
  near(gaps: readonly Box[]): Clinging[];
}

interface Part {
  readonly corners: Triangle;
  readonly way: readonly number[];
  readonly box: Box;
  /** Undefined until it is needed, and null if not all of it has material under it. */
  whole: Clinging | null | undefined;
  cut: Clinging | null;
}

const nothing = (): Clinging => ({ holders: [], weights: [], position: [], normal: [], uv: [] });

/** Size of the squares that triangles are looked up by, in metres. */
const CELL = 0.5;
/**
 * How far material may lie outside the mesh, in metres. Meshes follow curves a little more closely
 * than drawings do.
 */
const OUTSIDE = 0.04;
/** Triangles smaller than half of this come from rounding, in square metres. */
const SLIVER = 4e-6;
/** Rounding, in metres. */
const NEAR = 1e-6;

interface Holder {
  readonly triangle: number;
  /** Anticlockwise. */
  readonly corners: readonly [Point, Point, Point];
  readonly doubleArea: number;
  /**
   * For each edge, x, y and a constant that add up to how far a place is inside of it, in metres, and
   * how far beyond it this triangle still holds what is there.
   */
  readonly edges: readonly number[];
}

type Corner = [x: number, y: number, z: number, u: number, v: number];
type Triangle = readonly [Corner, Corner, Corner];

/** The longest edge that still follows a bent member well, in metres. */
const FINE = 0.8;

/**
 * Finds what holds pieces in a mesh as built. Breaks leave the triangles as they are, so this holds
 * for all meshes of a test.
 */
export class Clinger {
  private readonly cells: Map<string, Holder[]>[];

  constructor({ nodes, triangles, members }: AnalysisMesh) {
    let triangle = 0;
    this.cells = Array.from(members ?? [], (end) => {
      const own: { triangle: number; corners: [Point, Point, Point] }[] = [];
      const edges = new Map<string, number>();
      for (; triangle < end; triangle++) {
        const corners = [0, 1, 2].map((corner) => {
          const node = triangles[3 * triangle + corner] ?? 0;
          return { x: nodes[2 * node] ?? 0, y: nodes[2 * node + 1] ?? 0 };
        }) as [Point, Point, Point];
        own.push({ triangle, corners });
        // By place, because nodes come apart where it breaks.
        for (const key of edgesOf(corners)) edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      const cells = new Map<string, Holder[]>();
      for (const { triangle, corners } of own) {
        const [a, b, c] = corners;
        const doubleArea = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
        if (doubleArea <= 0) continue;
        const lines = edgesOf(corners).flatMap((key, i) => {
          const [from, to] = [corners[i] as Point, corners[(i + 1) % 3] as Point];
          const size = Math.hypot(to.x - from.x, to.y - from.y);
          const [nx, ny] = [(from.y - to.y) / size, (to.x - from.x) / size];
          const reach = edges.get(key) === 1 ? OUTSIDE : NEAR;
          return [nx, ny, -nx * from.x - ny * from.y, reach];
        });
        const holder = { triangle, corners, doubleArea, edges: lines };
        const xs = corners.map(({ x }) => x);
        const ys = corners.map(({ y }) => y);
        for (const key of cellsOf(xs, ys, OUTSIDE)) {
          const cell = cells.get(key);
          if (cell) cell.push(holder);
          else cells.set(key, [holder]);
        }
      }
      return cells;
    });
  }

  /** Works out what holds a piece only once, and for each part of it when first needed. */
  hold(piece: Piece): Holding {
    const { position, normal, uv } = trianglesOf(piece);
    const parts: Part[] = [];
    for (let i = 0; i < position.length; i += 9) {
      const way = normal.slice(i, i + 3);
      for (const corners of split([cornersAt(position, uv, i)])) {
        parts.push({ corners, way, box: boxOf(corners), whole: undefined, cut: null });
      }
    }
    const known = new Map<string, Holder | null>();
    const holderAt = ([x, y]: Corner) => {
      const key = `${x} ${y}`;
      const found = known.get(key);
      if (found !== undefined) return found;
      const holder = this.holderAt(x, y, piece.members);
      known.set(key, holder);
      return holder;
    };
    const wholeOf = (part: Part) => {
      if (part.whole !== undefined) return part.whole;
      const holders = part.corners.flatMap((corner) => holderAt(corner) ?? []);
      part.whole = null;
      if (holders.length < 3) return null;
      part.whole = nothing();
      for (const [k, holder] of holders.entries()) {
        put(part.whole, part.corners[k] as Corner, part.way, holder);
      }
      return part.whole;
    };
    const cutOf = (part: Part) => {
      if (part.cut) return part.cut;
      part.cut = nothing();
      this.cut(part.corners, part.way, piece.members, part.cut);
      return part.cut;
    };
    return {
      near: (gaps) =>
        parts.map((part) => {
          const isWhole = !gaps.some((gap) => meet(part.box, gap));
          return (isWhole && wholeOf(part)) || cutOf(part);
        }),
    };
  }

  /** Adds the parts of a triangle that lie on material, each on one triangle of the mesh. */
  private cut(
    corners: Triangle,
    way: readonly number[],
    members: readonly number[],
    made: Clinging,
  ): void {
    const [left, low, right, high] = boxOf(corners);
    const keys = cellsOf([left, right], [low, high], 0);
    for (const member of members) {
      const near = new Set(keys.flatMap((key) => this.cells[member]?.get(key) ?? []));
      for (const holder of near) {
        const part = clip(corners, holder);
        for (let k = 1; k + 1 < part.length; k++) {
          const three = [part[0], part[k], part[k + 1]] as Triangle;
          if (isSliver(three)) continue;
          for (const corner of three) put(made, corner, way, holder);
        }
      }
    }
  }

  private holderAt(x: number, y: number, members: readonly number[]): Holder | null {
    let best: Holder | null = null;
    let most = -Infinity;
    const [key = ''] = cellsOf([x], [y], 0);
    for (const member of members) {
      for (const holder of this.cells[member]?.get(key) ?? []) {
        const { edges } = holder;
        let least = Infinity;
        for (let i = 0; i < 12; i += 4) {
          const inside = insideOf(edges, i, x, y);
          least = Math.min(least, inside < -(edges[i + 3] as number) ? -Infinity : inside);
        }
        if (least > most) [best, most] = [holder, least];
      }
    }
    return best;
  }
}

/** The three corners that begin at this number. */
function cornersAt(position: readonly number[], uv: readonly number[], i: number): Triangle {
  const at = (k: number): Corner => {
    const [p, q] = [i + 3 * k, (2 * i) / 3 + 2 * k];
    return [
      position[p] ?? 0,
      position[p + 1] ?? 0,
      position[p + 2] ?? 0,
      uv[q] ?? 0,
      uv[q + 1] ?? 0,
    ];
  };
  return [at(0), at(1), at(2)];
}

function put(made: Clinging, corner: Corner, way: readonly number[], holder: Holder): void {
  const [x, y, z, u, v] = corner;
  const [a, b, c] = holder.corners;
  const first = ((b.x - x) * (c.y - y) - (c.x - x) * (b.y - y)) / holder.doubleArea;
  const second = ((c.x - x) * (a.y - y) - (a.x - x) * (c.y - y)) / holder.doubleArea;
  made.holders.push(holder.triangle);
  made.weights.push(first, second, 1 - first - second);
  made.position.push(x, y, z);
  made.normal.push(...way);
  made.uv.push(u, v);
}

/** By their ends, in either direction. */
function edgesOf([a, b, c]: readonly [Point, Point, Point]): [string, string, string] {
  const name = (p: Point, q: Point) => {
    const [one, two] = [p, q].map(({ x, y }) => `${x.toFixed(6)} ${y.toFixed(6)}`) as [
      string,
      string,
    ];
    return one < two ? `${one} ${two}` : `${two} ${one}`;
  };
  return [name(a, b), name(b, c), name(c, a)];
}

function cellsOf(xs: readonly number[], ys: readonly number[], more: number): string[] {
  const range = (values: readonly number[]) => [
    Math.floor((Math.min(...values) - more) / CELL),
    Math.floor((Math.max(...values) + more) / CELL),
  ];
  const [left = 0, right = 0] = range(xs);
  const [low = 0, high = 0] = range(ys);
  const keys: string[] = [];
  for (let i = left; i <= right; i++) for (let j = low; j <= high; j++) keys.push(`${i} ${j}`);
  return keys;
}

function boxOf(corners: Triangle): Box {
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const meet = (a: Box, b: Box) =>
  a[0] <= b[2] + OUTSIDE &&
  b[0] <= a[2] + OUTSIDE &&
  a[1] <= b[3] + OUTSIDE &&
  b[1] <= a[3] + OUTSIDE;

/** How far a place is inside of the edge that begins at this number, in metres. */
const insideOf = (edges: readonly number[], i: number, x: number, y: number) =>
  (edges[i] as number) * x + (edges[i + 1] as number) * y + (edges[i + 2] as number);

/** Halves the longest edges along the bridge until none is too long. */
function split(triangles: readonly Triangle[]): Triangle[] {
  const size = (a: Corner, b: Corner) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  return triangles.flatMap((corners): Triangle[] => {
    const [p, q, r] = corners;
    const sizes = [size(p, q), size(q, r), size(r, p)];
    const longest = Math.max(...sizes);
    if (longest <= FINE) return [corners];
    const turned: Triangle[] = [corners, [q, r, p], [r, p, q]];
    const [a, b, c] = turned[sizes.indexOf(longest)] ?? corners;
    const middle = a.map((value, k) => (value + (b[k] ?? 0)) / 2) as Corner;
    return split([
      [a, middle, c],
      [middle, b, c],
    ]);
  });
}

/** The part of a shape that a triangle holds, whatever its depth. */
function clip(shape: readonly Corner[], { edges }: Holder): readonly Corner[] {
  let left = shape;
  for (let i = 0; i < 12 && left.length > 0; i += 4) {
    const reach = edges[i + 3] as number;
    const inside = left.map(([x, y]) => insideOf(edges, i, x, y) + reach);
    if (inside.every((value) => value >= 0)) continue;
    const next: Corner[] = [];
    left.forEach((at, j) => {
      const after = left[(j + 1) % left.length] as Corner;
      const [here = 0, there = 0] = [inside[j], inside[(j + 1) % left.length]];
      if (here >= 0) next.push(at);
      if (here >= 0 === there >= 0) return;
      const share = here / (here - there);
      next.push(at.map((value, k) => value + share * ((after[k] ?? 0) - value)) as Corner);
    });
    left = next;
  }
  return left;
}

function isSliver([a, b, c]: Triangle): boolean {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < SLIVER;
}
