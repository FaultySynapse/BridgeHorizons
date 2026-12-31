import type { Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';

/** A straight part of a drag. */
interface Stretch {
  readonly from: Point;
  readonly to: Point;
  /** How far to each side it reaches, in metres. */
  readonly reach: number;
}

/** Where a brush went, and how far to each side it reached, in metres. */
export interface Swath {
  readonly points: readonly Point[];
  readonly reach: number;
}

/** A drag that takes in everything that it passes. */
export class Stroke<T> {
  /** Where it began, for a press that does not move. */
  readonly start: ScreenPoint;
  /** What is along the path so far. */
  readonly over = new Set<T>();
  /** Where the pointer went. On the structure, so that it still holds after a zoom. */
  private readonly path: Stretch[] = [];
  /** Where the pointer was last, or null once the view has moved under it. */
  private last: Point | null = null;
  /** What was drawn when `over` was worked out, and for how much of the path. */
  private among: unknown = null;
  private read = 0;

  constructor(start: ScreenPoint) {
    this.start = start;
  }

  get hasMoved(): boolean {
    return this.path.length > 1;
  }

  /**
   * All that the brush went over so far. It begins anew where the view has moved. Leaves out points
   * that make no visible difference, so that a slow drag does not get slower to draw.
   */
  get swaths(): Swath[] {
    const swaths: { points: Point[]; reach: number }[] = [];
    let end: Point | null = null;
    for (const { from, to, reach } of this.path) {
      const swath = swaths.at(-1);
      if (swath && from === end) {
        const [kept, newest] = swath.points.slice(-2);
        if (kept && newest && distance(kept, newest) < reach / 2) swath.points.pop();
        swath.points.push(to);
      } else swaths.push({ points: [to], reach });
      end = to;
    }
    return swaths;
  }

  /** The pointer went to a place. */
  extend(to: Point, reach: number): void {
    this.path.push({ from: this.last ?? to, to, reach });
    this.last = to;
  }

  /** The view has moved. The drag goes on from where the pointer is now, without a line to there. */
  interrupt(): void {
    this.last = null;
  }

  /**
   * Finds what is along the part of the path that is new, or along all of it once `among`, which is
   * what is drawn, is another. Returns whether that is a change.
   */
  follow(among: unknown, along: (from: Point, to: Point, reach: number) => Iterable<T>): boolean {
    const isRedrawn = among !== this.among;
    const before = this.over.size;
    if (isRedrawn) {
      this.over.clear();
      this.read = 0;
      this.among = among;
    }
    for (const { from, to, reach } of this.path.slice(this.read)) {
      for (const thing of along(from, to, reach)) this.over.add(thing);
    }
    this.read = this.path.length;
    return (isRedrawn && before > 0) || this.over.size !== before;
  }
}

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
