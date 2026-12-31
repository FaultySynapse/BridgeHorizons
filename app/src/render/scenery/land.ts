import type { MaterialId, MemberArea } from '../../engine';

/** The land on one side of the gap. */
export interface Bank {
  /** -1 for the left, and 1 for the right. */
  readonly side: -1 | 1;
  /** From where the ground that the player builds on begins, to where the open land does. */
  readonly inner: number;
  readonly outer: number;
  readonly top: number;
}

export interface Land {
  readonly banks: readonly Bank[];
  /** Between the banks. */
  readonly gap: { readonly left: number; readonly right: number; readonly middle: number };
  /** What ends above the floor, and needs something to stand on. */
  readonly footings: readonly Footing[];
  /** The height of the water, or of whatever else is at the bottom of the gap. */
  readonly floor: number;
  readonly relief: Relief;
}

/** The ground that the player builds on, seen from the side. */
export interface Relief {
  /** Where it begins, bends and ends, from left to right. */
  readonly corners: readonly number[];
  /** The highest ground at this x, or null where there is none. */
  at(x: number): { readonly y: number; readonly material: MaterialId } | null;
  /** The height of the underside of the lowest ground at this x, or null where there is none. */
  foot(x: number): number | null;
}

/** A part of the ground: what it takes up, and what it is made of. */
export interface Ground {
  readonly areas: readonly MemberArea[];
  readonly material: MaterialId;
}

export interface Footing {
  readonly left: number;
  readonly right: number;
  /** Where the ground that the player builds on ends. */
  readonly top: number;
}

/** How wide the gap is where it has only one bank, in metres. */
const OPEN = 30;

/**
 * What lies around the ground that the player builds on. Its outermost parts belong to the banks,
 * and all others stand on the floor, which is this far `below` the lowest. All in metres.
 */
export function landAround(ground: readonly Ground[], below: number): Land | null {
  const parts = ground
    .flatMap(({ areas }) => areas)
    .map(({ outline }) => {
      const [xs, ys] = [0, 1].map((axis) => outline.filter((_, i) => i % 2 === axis)) as [
        Float64Array,
        Float64Array,
      ];
      return {
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.max(...ys),
        bottom: Math.min(...ys),
      };
    });
  const [first] = parts;
  if (!first) return null;
  const leftmost = parts.reduce((a, b) => (b.left < a.left ? b : a), first);
  const rightmost = parts.reduce((a, b) => (b.right > a.right ? b : a), first);
  const banks: Bank[] = [
    { side: -1, inner: leftmost.right, outer: leftmost.left, top: leftmost.top },
  ];
  if (rightmost !== leftmost) {
    banks.push({ side: 1, inner: rightmost.left, outer: rightmost.right, top: rightmost.top });
  }
  const left = leftmost.right;
  const right = rightmost === leftmost ? left + OPEN : rightmost.left;
  const gap = { left, right, middle: (left + right) / 2 };
  const floor = Math.min(...parts.map(({ bottom }) => bottom)) - below;
  const footings = parts
    .filter(({ bottom }) => bottom > floor)
    .map(({ left, right, bottom }) => ({ left, right, top: bottom }));
  return { banks, gap, footings, floor, relief: reliefOf(ground) };
}

function reliefOf(ground: readonly Ground[]): Relief {
  const edges = ground.flatMap(({ areas, material }) =>
    areas.flatMap(({ outline }) =>
      Array.from({ length: outline.length / 2 }, (_, i) => {
        const [x1 = 0, y1 = 0] = outline.subarray(2 * i, 2 * i + 2);
        const next = (2 * i + 2) % outline.length;
        const [x2 = 0, y2 = 0] = outline.subarray(next, next + 2);
        return { x1, y1, x2, y2, material };
      }),
    ),
  );
  const crossed = (x: number) =>
    edges
      .filter(({ x1, x2 }) => x >= Math.min(x1, x2) && x <= Math.max(x1, x2))
      .map(({ x1, y1, x2, y2, material }) => {
        // Upright ones count with both of their ends.
        const t = x1 === x2 ? 0 : (x - x1) / (x2 - x1);
        const ys = x1 === x2 ? [y1, y2] : [y1 + (y2 - y1) * t];
        return { high: Math.max(...ys), low: Math.min(...ys), material };
      });
  const at: Relief['at'] = (x) => {
    const [first, ...others] = crossed(x);
    if (!first) return null;
    const { high, material } = others.reduce((a, b) => (b.high > a.high ? b : a), first);
    return { y: high, material };
  };
  const foot: Relief['foot'] = (x) => {
    const lows = crossed(x).map(({ low }) => low);
    return lows.length > 0 ? Math.min(...lows) : null;
  };
  const corners = [...new Set(edges.map(({ x1 }) => x1))].sort((a, b) => a - b);
  return { corners, at, foot };
}
