import type { MemberArea, MemberShape, Point } from '../../engine';
import type { Grain } from '../grain';
import type { Place } from '../layout';
import { grown, joined, without } from './areas';
import type { Piece } from './pieces';

/** Something taken out of a member, on both of its faces alike. */
export interface Cut {
  readonly areas: readonly MemberArea[];
  /** How far from the middle of the member it starts and ends, in metres. */
  readonly from: number;
  readonly to: number;
}

/** Something taken out of a member on one of its faces only, or somewhere between them. */
export interface Hole {
  readonly areas: readonly MemberArea[];
  /** Distances from the middle of the bridge, in metres. */
  readonly back: number;
  readonly front: number;
}

/** What a member has past its end, to reach across another one. */
export interface Overhang {
  readonly area: MemberArea;
  /** A place on the member that it moves along with. */
  readonly heldAt: Point;
}

/** A member that is being shaped to fit what it meets, before it is drawn. */
export interface Workpiece {
  readonly shape: MemberShape;
  readonly place: Place;
  readonly grain: Grain;
  /** Its index, and then those that it is merged with. */
  readonly members: readonly [number, ...number[]];
  /** What is left of it once it is cut to fit others, through its whole depth. */
  areas: readonly MemberArea[];
  /** Pockets and grooves. */
  readonly cuts: Cut[];
  readonly holes: Hole[];
  readonly overhangs: Overhang[];
  /** The planks that it is made of, if it is not one solid. */
  planks: readonly Place[] | null;
  /** Where it runs on into another without an edge that is broken off. */
  readonly smooth: MemberArea[];
}

export const middleOf = ({ back, front }: Pick<Place, 'back' | 'front'>) => (back + front) / 2;
export const depthOf = ({ back, front }: Pick<Place, 'back' | 'front'>) => (front - back) / 2;

/** Closer than this, two depths are the same, in metres. */
const SAME = 1e-4;

type Look = Pick<Piece, 'surface' | 'chamfer'>;

/** The pieces that a member of solid material is left as. */
export function carve(workpiece: Workpiece, look: Look): Piece[] {
  const { place, areas, cuts, holes, overhangs, planks, grain, members, shape } = workpiece;
  const middle = middleOf(place);
  const common = { ...look, grain, members };
  const body = { ...common, isBody: true, bends: shape.axis.length > 2 };
  if (!planks && holes.length === 0 && overhangs.length === 0) {
    const gone = cuts.map(({ areas, from, to }) => ({
      areas,
      back: middle + from,
      front: middle + to,
    }));
    // One that reaches from side to side has its other half on the other side.
    const half = { ...body, ...(middle !== 0 && { twinAbout: middle }) };
    const from = { back: middle, front: place.front };
    return layersOf(workpiece, areas, from, gone, half, true);
  }
  const gone = [
    ...holes,
    ...cuts.flatMap(({ areas, from, to }) => [
      { areas, back: middle + from, front: middle + to },
      { areas, back: middle - to, front: middle - from },
    ]),
  ];
  return (planks ?? [place]).flatMap((part, i) => {
    // Each is from another place in the tree.
    const own: Grain = planks ? moved(grain, 2 * members[0] + i) : grain;
    return [
      ...layersOf(workpiece, areas, part, gone, { ...body, grain: own }),
      ...overhangs.flatMap(({ area, heldAt }) =>
        layersOf(workpiece, [area], part, gone, { ...common, grain: own, heldAt }),
      ),
    ];
  });
}

const moved =
  (grain: Grain, by: number): Grain =>
  (at) => {
    const [u, v] = grain(at);
    return [u + 1.37 * by, v + 0.41 * by];
  };

/**
 * A stack of layers, each with what is cut out at that depth. Only what can be seen of a layer has a
 * face. The first of them has none if `isHalf`, because the other half is behind it.
 */
function layersOf(
  { smooth }: Pick<Workpiece, 'smooth'>,
  areas: readonly MemberArea[],
  { back: lowest, front: highest }: Place,
  holes: readonly Hole[],
  common: Omit<Piece, 'area' | 'back' | 'front'>,
  isHalf = false,
): Piece[] {
  const depths = [lowest, highest, ...holes.flatMap(({ back, front }) => [back, front])]
    .filter((z) => z >= lowest && z <= highest)
    .sort((a, b) => a - b)
    .filter((z, i, all) => i === 0 || z - (all[i - 1] ?? 0) > SAME);
  const layers = depths.slice(1).map((front, i) => {
    const back = depths[i] ?? 0;
    const gone = holes.filter((hole) => hole.back < front - SAME && hole.front > back + SAME);
    return {
      back,
      front,
      left: without(
        areas,
        gone.flatMap((hole) => hole.areas),
      ),
    };
  });
  // Only edges of the member itself are broken off, not those of what is cut into its face.
  const inFace = holes
    .filter(({ back, front }) => front > highest - SAME && back < highest - SAME)
    .flatMap((hole) => hole.areas);
  const flat = joined([...smooth, ...grown(inFace, 0.001)]);
  return layers.flatMap(({ back, front, left }, i) => {
    const [below, above] = [layers[i - 1], layers[i + 1]];
    const inFront = above && without(left, above.left);
    const behind = below ? without(left, below.left) : isHalf ? [] : null;
    return left.map(
      (area, k): Piece => ({
        ...common,
        area,
        back,
        front,
        chamfer: above ? 0 : (common.chamfer ?? 0),
        smooth: above ? [] : flat,
        // Those of the whole layer, with the first of its areas.
        shows: {
          ...(inFront && { front: k === 0 ? inFront : [] }),
          ...(behind && { back: k === 0 ? behind : [] }),
        },
      }),
    );
  });
}
