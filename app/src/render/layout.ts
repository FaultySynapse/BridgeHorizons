import type { JointShape } from '../engine';

/** Where a member is across the bridge, on one side of it. The other side is its mirror image. */
export interface Place {
  /** Distances from the middle of the bridge, in metres. */
  readonly back: number;
  readonly front: number;
}

export interface Room {
  /** How far the front of the bridge is from its middle, in metres. */
  readonly front: number;
  /** The same for what vehicles need. No side comes closer to the middle than this. */
  readonly inner: number;
  /** How thick a layer is where there is room for it. */
  readonly thickness: number;
}

/** What the layout needs to know of a member. */
export interface Laid {
  readonly circle: boolean;
  readonly road: boolean;
  /** Its greatest height, in metres. */
  readonly height: number;
}

/** How far a circle sticks out of what it holds together, in metres. */
const STICKS_OUT = 0.06;

type Overlap = Pick<JointShape, 'between' | 'joint'>;

/**
 * Gives every member its layer. It is for looks only: the simulation knows nothing of it.
 *
 * Members that are merged share a layer. Others that overlap lie side by side, slender ones in front
 * so that none is hidden, and road furthest in so that everything else passes beside it. A circle
 * reaches through all that it touches.
 */
export function layOut(
  members: readonly Laid[],
  overlaps: readonly Overlap[],
  room: Room,
): Place[] {
  const pairs = overlaps.flatMap(({ between: [a, b], joint }) =>
    'member' in a && 'member' in b ? [{ a: a.member, b: b.member, type: joint.type }] : [],
  );
  const group = members.map((_, i) => i);
  const find = (i: number): number => {
    const parent = group[i] ?? i;
    return parent === i ? i : find(parent);
  };
  for (const { a, b, type } of pairs) if (type === 'merged') group[find(a)] = find(b);

  const isCircle = (i: number) => members[i]?.circle === true;
  const beside = new Map<number, Set<number>>();
  const roads = new Set<number>();
  members.forEach((member, i) => {
    if (!member.circle) beside.set(find(i), beside.get(find(i)) ?? new Set());
    if (member.road) roads.add(find(i));
  });
  for (const { a, b } of pairs) {
    const [p, q] = [find(a), find(b)];
    if (p === q || isCircle(a) || isCircle(b)) continue;
    beside.get(p)?.add(q);
    beside.get(q)?.add(p);
  }

  const layers = new Map<number, number>();
  const heightOf = (one: number) =>
    Math.max(...members.map(({ height }, i) => (find(i) === one && !isCircle(i) ? height : 0)));
  const inOrder = [...beside.keys()]
    .map((one) => ({ one, road: roads.has(one), height: heightOf(one) }))
    .sort((a, b) => Number(a.road) - Number(b.road) || a.height - b.height);
  for (const { one } of inOrder) {
    const taken = [...(beside.get(one) ?? [])].flatMap((other) => layers.get(other) ?? []);
    let layer = roads.has(one) ? Math.max(-1, ...taken) + 1 : 0;
    while (taken.includes(layer)) layer++;
    layers.set(one, layer);
  }

  const deepest = Math.max(0, ...layers.values()) + 1;
  const thickness = Math.min(room.thickness, (room.front - room.inner) / deepest);
  const placeOf = (layer: number): Place => ({
    back: room.front - (layer + 1) * thickness,
    front: room.front - layer * thickness,
  });
  return members.map((_, i) => {
    if (!isCircle(i)) return placeOf(layers.get(find(i)) ?? 0);
    const held = pairs
      .filter(({ a, b }) => a === i || b === i)
      .map(({ a, b }) => (a === i ? b : a))
      .filter((other) => !isCircle(other))
      .map((other) => placeOf(layers.get(find(other)) ?? 0));
    if (held.length === 0) return placeOf(0);
    return {
      back: Math.min(...held.map(({ back }) => back)) - STICKS_OUT,
      front: Math.max(...held.map(({ front }) => front)) + STICKS_OUT,
    };
  });
}
