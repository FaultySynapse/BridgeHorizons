import type { Anchor, GroundMaterial, Point } from '../engine';

/** Heights at some places, from left to right. Between them it rises and falls evenly, without kinks. */
export type Profile = readonly (readonly [x: number, y: number])[];

/** A stretch of ground that is of one material at its surface. */
export interface Bed {
  readonly to: number;
  readonly material: GroundMaterial | 'concrete';
  /** Where rock begins below it. Without this, it goes all the way down. */
  readonly rock?: Profile;
}

/** How far apart the points of a layer are at most, in metres. */
const STEP = 2;

/**
 * Ground that goes on from one side to the other, instead of blocks with a drop between them. Its beds
 * follow each other from `from` on. All of it is held still along `foot`, as on solid rock.
 */
export function terrain(
  surface: Profile,
  { from, beds, foot }: { from: number; beds: readonly Bed[]; foot: Profile },
): Anchor[] {
  return beds.flatMap(({ to, material, rock }, i) => {
    const range = [beds[i - 1]?.to ?? from, to] as const;
    // Layers on top of each other share their stations, or their edges would not meet on a slope.
    const xs = stationsAt(range, [surface, rock ?? [], foot]);
    const top = layer(material, xs, surface, rock ?? foot);
    const isHard = material === 'rock' || material === 'concrete';
    // Soft ground leans on what is beside it.
    const upper: Anchor = isHard ? { body: top } : { body: top, goesOn: 'both' };
    return rock ? [upper, { body: layer('rock', xs, rock, foot) }] : [upper];
  });
}

/** Places to measure at: both ends, each point of the profiles, and enough between them. */
function stationsAt([from, to]: readonly [number, number], profiles: readonly Profile[]): number[] {
  const corners = profiles
    .flat()
    .map(([x]) => x)
    .filter((x) => x > from && x < to);
  const ends = [...new Set([from, ...corners, to])].sort((a, b) => a - b);
  return ends.flatMap((x, i) => {
    const before = ends[i - 1];
    if (before === undefined) return [x];
    const count = Math.ceil((x - before) / STEP);
    return Array.from({ length: count }, (_, k) => before + ((x - before) * (k + 1)) / count);
  });
}

function layer(
  material: Bed['material'],
  xs: readonly number[],
  top: Profile,
  bottom: Profile,
): Anchor['body'] {
  const stations = xs.map((x) => {
    const [high, low] = [heightAt(top, x), heightAt(bottom, x)];
    return { position: { x, y: (high + low) / 2 }, height: high - low };
  });
  return { material, curve: 'layer', stations };
}

/** The height of a profile at `x`. It stays level beyond its ends. */
export function heightAt(profile: Profile, x: number): number {
  const next = profile.findIndex(([at]) => at >= x);
  const [after, before] = [profile[next], profile[next - 1]];
  if (!after) return profile.at(-1)?.[1] ?? 0;
  if (!before) return after[1];
  const t = (x - before[0]) / (after[0] - before[0]);
  return before[1] + (after[1] - before[1]) * t * t * (3 - 2 * t);
}

/** The top of an anchor, from left to right. */
export function topOf({ body: { stations } }: Anchor): Point[] {
  return stations.map(({ position: { x, y }, height }) => ({ x, y: y + height / 2 }));
}
