import type { MemberArea, MemberShape } from '../../engine';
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
  /** Where it runs on into another without an edge that is broken off. */
  readonly smooth: MemberArea[];
}

export const middleOf = ({ back, front }: Pick<Place, 'back' | 'front'>) => (back + front) / 2;
export const depthOf = ({ back, front }: Pick<Place, 'back' | 'front'>) => (front - back) / 2;

/** Closer than this, two depths are the same, in metres. */
const SAME = 1e-4;

/**
 * The pieces that a member of solid material is left as. It is a stack of layers, each with what is
 * cut out at that depth. Only what can be seen of a layer has a face.
 */
export function carve(
  { place, areas, cuts, smooth, grain, members, shape }: Workpiece,
  look: Pick<Piece, 'surface' | 'chamfer'>,
): Piece[] {
  const [middle, half] = [middleOf(place), depthOf(place)];
  const depths = [0, half, ...cuts.flatMap(({ from, to }) => [from, to])]
    .filter((depth) => depth >= 0 && depth <= half)
    .sort((a, b) => a - b)
    .filter((depth, i, all) => i === 0 || depth - (all[i - 1] ?? 0) > SAME);
  const layers = depths.slice(1).map((to, i) => {
    const from = depths[i] ?? 0;
    const gone = cuts.filter((cut) => cut.from < to - SAME && cut.to > from + SAME);
    return {
      from,
      to,
      left: without(
        areas,
        gone.flatMap((cut) => cut.areas),
      ),
    };
  });
  // Only edges of the member itself are broken off, not those of what is cut into its face.
  const inFace = cuts.filter(({ to }) => to > half - SAME).flatMap((cut) => cut.areas);
  const flat = joined([...smooth, ...grown(inFace, 0.001)]);
  return layers.flatMap(({ from, to, left }, i) => {
    const [below, above] = [layers[i - 1], layers[i + 1]];
    const front = above && without(left, above.left);
    const back = below ? without(left, below.left) : [];
    return left.map(
      (area, k): Piece => ({
        ...look,
        area,
        back: middle + from,
        front: middle + to,
        chamfer: above ? 0 : (look.chamfer ?? 0),
        smooth: above ? [] : flat,
        grain,
        bends: shape.axis.length > 2,
        members,
        isBody: true,
        // One that reaches from side to side has its other half on the other side.
        ...(middle !== 0 && { twinAbout: middle }),
        // Those of the whole layer, with the first of its areas.
        shows: { ...(front && { front: k === 0 ? front : [] }), back: k === 0 ? back : [] },
      }),
    );
  });
}
