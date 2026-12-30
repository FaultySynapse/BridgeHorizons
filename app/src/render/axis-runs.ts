import type { MemberArea, Point, Station } from '../engine';
import { isInside } from './bracing';

/** Shares of a piece of the axis closer than this are the same place. */
const SAME = 1e-6;

/** The stretches of an axis where the member has material: more than one, or none, after trimming. */
export function runsWithin(axis: readonly Station[], areas: readonly MemberArea[]): Station[][] {
  const rings = areas.flatMap(({ outline, holes }) => [outline, ...holes]);
  const isMaterial = (at: Point) =>
    areas.some(
      ({ outline, holes }) => isInside(at, outline) && !holes.some((hole) => isInside(at, hole)),
    );
  const runs: Station[][] = [];
  let run: Station[] | null = null;
  axis.slice(1).forEach((end, i) => {
    const start = axis[i];
    if (!start) return;
    const cuts = [0, ...crossings(start.position, end.position, rings), 1];
    cuts.slice(1).forEach((to, j) => {
      const from = cuts[j] ?? 0;
      if (!isMaterial(between(start, end, (from + to) / 2).position)) {
        run = null;
        return;
      }
      if (!run) {
        run = [between(start, end, from)];
        runs.push(run);
      }
      run.push(between(start, end, to));
    });
  });
  return runs;
}

/** Where a line crosses any of the rings, as shares of its length, in order. */
function crossings(a: Point, b: Point, rings: readonly ArrayLike<number>[]): number[] {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const found: number[] = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [px = 0, py = 0, qx = 0, qy = 0] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
      const [ex, ey] = [qx - px, qy - py];
      const cross = dx * ey - dy * ex;
      if (cross === 0) continue;
      const along = ((px - a.x) * ey - (py - a.y) * ex) / cross;
      const across = ((px - a.x) * dy - (py - a.y) * dx) / cross;
      if (across >= 0 && across <= 1 && along > SAME && along < 1 - SAME) found.push(along);
    }
  }
  return found.sort((s, t) => s - t).filter((t, i, all) => i === 0 || t - (all[i - 1] ?? 0) > SAME);
}

function between(a: Station, b: Station, share: number): Station {
  if (share === 0) return a;
  if (share === 1) return b;
  const mix = (from: number, to: number) => from + share * (to - from);
  return {
    position: { x: mix(a.position.x, b.position.x), y: mix(a.position.y, b.position.y) },
    height: mix(a.height, b.height),
  };
}
