import type { MaterialId, MemberArea, Point } from '../../engine';
import type { Grain } from '../grain';

/** What surrounds something in the design plane. */
export type Box = readonly [left: number, low: number, right: number, high: number];

export type Surface =
  | MaterialId
  | 'plank'
  | 'peg'
  | 'plate'
  | 'iron'
  | 'weld'
  | 'gap'
  | 'glue'
  | 'ground'
  | 'grout'
  | 'pad'
  | 'bolt';

/** A flat part of a bridge, on the near side. The far side has its mirror image. */
export interface Piece {
  readonly surface: Surface;
  readonly area: MemberArea;
  /** Distances from the middle of the bridge, in metres. */
  readonly back: number;
  readonly front: number;
  /** How much is taken off the front edges, in metres. */
  readonly chamfer?: number;
  /** Where its front edges stay sharp, because it runs on into another there. */
  readonly smooth?: readonly MemberArea[];
  readonly grain: Grain;
  /** Whether the grain bends, so that long triangles would not follow it. */
  readonly bends?: boolean;
  /** Leaves out all but the front, for the floor of a groove. */
  readonly faceOnly?: boolean;
  /** The parts of its front and back that can be seen, if not all of them can. */
  readonly shows?: {
    readonly front?: readonly MemberArea[];
    readonly back?: readonly MemberArea[];
  };
  /** Has a mirror image on the other face of its member, whose middle is this far out. */
  readonly twinAbout?: number;
  /** The member that it belongs to, by index, and then others whose material it may also lie on. */
  readonly members: readonly [number, ...number[]];
  /** Whether it fills its member, so that a break shows how deep that is. */
  readonly isBody?: boolean;
  /** Where it is held, if it is stiff. Any other piece bends and breaks with the material under it. */
  readonly heldAt?: Point;
}

/** The head of a bolt in steel or in wood. */
export interface Stud {
  readonly kind: 'bolt' | 'lag';
  readonly members: readonly [number, ...number[]];
  readonly at: Point;
  /** How far the surface under it is from the middle of the bridge, in metres. */
  readonly z: number;
  /** The same for its twin on the other face, which looks the other way. */
  readonly back: number;
  readonly radius: number;
  /** Where the plate that it is on is held, if it is on one. */
  readonly heldAt?: Point;
}

/** Puts things together that have the same key, in the order in which they first come up. */
export function grouped<T, Key>(all: readonly T[], keyOf: (one: T) => Key): Map<Key, T[]> {
  const groups = new Map<Key, T[]>();
  for (const one of all) {
    const key = keyOf(one);
    const group = groups.get(key);
    if (group) group.push(one);
    else groups.set(key, [one]);
  }
  return groups;
}

/** All that one side of a bridge is made of. */
export interface Dress {
  readonly pieces: readonly Piece[];
  readonly studs: readonly Stud[];
  /** Around where members leave room for others, by index. Their pieces do not show it. */
  readonly cutBack: ReadonlyMap<number, readonly Box[]>;
}
