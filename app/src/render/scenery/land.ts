import type { MemberArea } from '../../engine';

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
export function landAround(ground: readonly MemberArea[], below: number): Land | null {
  const parts = ground.map(({ outline }) => {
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
  return { banks, gap, footings, floor };
}
