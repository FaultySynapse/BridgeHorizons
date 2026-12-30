import type { MemberArea, MemberShape, Point } from '../../engine';
import type { Grain } from '../grain';
import type { Place } from '../layout';
import type { Piece, Surface } from './pieces';
import {
  add,
  areaOf,
  axisOf,
  disc,
  isIn,
  isOn,
  left,
  pointsOf,
  stretches,
  strip,
  tidy,
} from './plane';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. They say nothing about strength. */
const CHAMFER = { timber: 0.022, concrete: 0.035, steel: 0.008, cable: 0.06 };
/** At most this share of the height. A rope is as good as round. */
const CHAMFER_SHARE = { timber: 1 / 8, concrete: 1 / 8, steel: 1 / 8, cable: 1 / 3 };
/** Thickness of a flange, and at most this share of the height of its member. */
const FLANGE = 0.055;
const FLANGE_SHARE = 0.2;
/** Half the thickness of the web between flanges. */
const HALF_WEB = 0.035;
/** Ribs, on members that are at least this high. */
const RIB = { from: 0.45, spacing: 1.5, half: 0.014, recess: 0.03 };
/** Far enough apart for the graphics card to tell which of two faces is in front. */
const LIFT = 0.0006;

export interface Built {
  readonly shape: MemberShape;
  readonly place: Place;
  readonly grain: Grain;
  /** Its index, and then those that it is merged with. */
  readonly members: readonly [number, ...number[]];
}

/** A member of wood, concrete or rope, or a round one. */
export function solid({ shape, place, grain, members }: Built): Piece[] {
  const { material, axis } = shape;
  const lowest = Math.min(...axis.map(({ height }) => height));
  const chamfer = Math.min(CHAMFER[material], CHAMFER_SHARE[material] * lowest);
  const bends = axis.length > 2;
  const body = {
    surface: material,
    back: place.back,
    front: place.front,
    chamfer,
    grain,
    bends,
    members,
  };
  const all = (surface: Surface) =>
    shape.areas.map((area): Piece => ({ ...body, surface, area, isBody: true }));
  if (axis.length > 1 || material !== 'steel') return all(material);
  // A pin with a nut on it.
  const middle = axis[0]?.position ?? { x: 0, y: 0 };
  const radius = (axis[0]?.height ?? 0) / 2;
  const { front } = place;
  if (!isOn(middle, shape)) return all('plate');
  const nut = { outline: disc(middle, 0.62 * radius, 6), holes: [] };
  const end = { outline: disc(middle, 0.3 * radius, 20), holes: [] };
  return [
    ...all('plate'),
    { ...body, back: front, front: front + 0.05, area: nut },
    { ...body, back: front, front: front + 0.09, area: end, surface: 'plate' },
  ];
}

/** How far the front of the web of a steel member is from the middle of the bridge. */
export const webOf = ({ back, front }: Place) =>
  (back + front) / 2 + Math.min(HALF_WEB, (front - back) / 4);

/**
 * A steel member as a thin web with flanges around its whole edge. `covers` are those that it goes
 * into or is one with, so its flanges stop there. The higher its `rank`, the more it is in front.
 */
export function steelwork(
  { shape, place, grain, members }: Built,
  covers: readonly MemberArea[],
  rank: number,
): Piece[] {
  const heights = shape.axis.map(({ height }) => height);
  const flange = Math.min(FLANGE, FLANGE_SHARE * Math.min(...heights));
  const middle = (place.back + place.front) / 2;
  const lift = LIFT * rank;
  const half = (place.front - place.back) / 2;
  const web = Math.min(HALF_WEB, half / 2) + lift;
  const deep = (reach: number) => ({ back: middle - reach, front: middle + reach });
  const common = { surface: 'steel', grain, members } as const;
  const bends = shape.axis.length > 2;
  const pieces: Piece[] = shape.areas.map((area) => ({
    ...common,
    area,
    ...deep(web),
    bends,
    isBody: true,
  }));

  const rings = shape.areas.flatMap(({ outline, holes }) => [
    { ring: outline, isHole: false },
    ...holes.map((ring) => ({ ring, isHole: true })),
  ]);
  for (const { ring, isHole } of rings) {
    // Material is inside an outline, but outside a hole.
    const [from, to] = isHole ? [-flange, 0] : [0, flange];
    for (const stretch of stretches(tidy(pointsOf(ring)), covers, 'outside')) {
      pieces.push({
        ...common,
        area: areaOf(strip(stretch, from, to, 1.2 * flange)),
        ...deep(half + lift),
        chamfer: CHAMFER.steel,
      });
    }
  }
  if (Math.max(...heights) < RIB.from) return pieces;
  const axis = axisOf(shape.axis);
  const count = Math.round(axis.length / RIB.spacing);
  for (let i = 1; i < count; i++) {
    const { at, way, height } = axis.at((i * axis.length) / count);
    if (!isOn(at, shape) || covers.some((cover) => isIn(at, cover))) continue;
    const reach = height / 2 - flange;
    const corner = (along: number, up: number): Point =>
      add(add(at, way, along * RIB.half), left(way), up * reach);
    const area = areaOf([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
    pieces.push({ ...common, area, ...deep(half - RIB.recess) });
  }
  return pieces;
}
