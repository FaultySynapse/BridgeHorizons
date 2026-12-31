import type { MaterialId, MemberArea, Point } from '../../engine';
import type { Place } from '../layout';
import { grown, shared, without } from './areas';
import type { Piece } from './pieces';
import { add, areaOf, axisOf, disc, isIn, left, pointsOf, stretches, strip, tidy } from './plane';
import { carve, depthOf, middleOf, type Workpiece } from './workpiece';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. They say nothing about strength. */
const CHAMFER = {
  timber: 0.022,
  plank: 0.008,
  concrete: 0.035,
  steel: 0.008,
  cable: 0.06,
  soil: 0.03,
  silt: 0.03,
  rock: 0.03,
};
/** At most this share of the height. A rope is as good as round. */
const chamferShare = (material: MaterialId) => (material === 'cable' ? 1 / 3 : 1 / 8);
/** Thickness of a flange, and at most this share of the height of its member. */
const FLANGE = 0.055;
const FLANGE_SHARE = 0.2;
/** Half the thickness of the web between flanges. */
const HALF_WEB = 0.035;
/** Ribs, on members that are at least this high. */
const RIB = { from: 0.45, spacing: 1.5, half: 0.014, recess: 0.03 };

/** A member of wood, concrete or rope, or a round one. */
export function solid(workpiece: Workpiece): Piece[] {
  const { shape, place, areas, grain, members } = workpiece;
  const { material, axis } = shape;
  const lowest = Math.min(...axis.map(({ height }) => height));
  const chamfer = Math.min(CHAMFER[material], chamferShare(material) * lowest);
  if (axis.length > 1 || material !== 'steel')
    return carve(workpiece, {
      surface: workpiece.planks ? 'plank' : material,
      chamfer: workpiece.planks ? CHAMFER.plank : chamfer,
    });
  const body = carve(workpiece, { surface: 'plate', chamfer });
  const middle = axis[0]?.position ?? { x: 0, y: 0 };
  if (!areas.some((area) => isIn(middle, area))) return body;
  // A pin with a nut on it.
  const radius = (axis[0]?.height ?? 0) / 2;
  const { front } = place;
  const on = { back: front, chamfer, grain, members, twinAbout: middleOf(place) };
  const nut = { outline: disc(middle, 0.62 * radius, 6), holes: [] };
  const end = { outline: disc(middle, 0.3 * radius, 20), holes: [] };
  return [
    ...body,
    { ...on, surface: material, front: front + 0.05, area: nut },
    { ...on, surface: 'plate', front: front + 0.09, area: end },
  ];
}

/** How far the front of the web of a steel member is from the middle of the bridge. */
export const webOf = ({ back, front }: Place) =>
  (back + front) / 2 + Math.min(HALF_WEB, (front - back) / 4);

/**
 * A steel member as a thin web with flanges around its whole edge. `ends` are what it is cut to fit
 * and joined to, which it has no flange along.
 */
export function steelwork(
  { shape, place, areas, grain, members }: Workpiece,
  ends: readonly MemberArea[],
): Piece[] {
  const heights = shape.axis.map(({ height }) => height);
  const flange = Math.min(FLANGE, FLANGE_SHARE * Math.min(...heights));
  const middle = middleOf(place);
  const half = depthOf(place);
  const web = Math.min(HALF_WEB, half / 2);
  const deep = (reach: number) => ({ back: middle - reach, front: middle + reach });
  const common = { surface: 'steel', grain, members } as const;
  const bends = shape.axis.length > 2;
  const pieces = areas.map(
    (area): Piece => ({
      ...common,
      area,
      ...deep(web),
      bends,
      isBody: true,
    }),
  );
  // The slopes along both edges of a narrow flange must not meet.
  const chamfer = Math.min(CHAMFER.steel, flange / 4);
  for (const area of areas) {
    const rim = without([area], grown([area], -flange));
    // Material is inside an outline, but outside a hole.
    const edges = [area.outline, ...area.holes].flatMap((ring, i) =>
      stretches(tidy(pointsOf(ring)), ends, 'outside').map((stretch) => ({
        stretch,
        reach: i === 0 ? ([0, flange] as const) : ([-flange, 0] as const),
      })),
    );
    const isClosed =
      edges.length > area.holes.length && edges.every(({ stretch }) => stretch.closed);
    const flanges = isClosed
      ? rim
      : edges.flatMap(({ stretch, reach }) =>
          shared([areaOf(strip(stretch, reach[0], reach[1]))], rim),
        );
    for (const area of flanges) {
      pieces.push({ ...common, area, ...deep(half), chamfer });
    }
  }
  if (Math.max(...heights) < RIB.from) return pieces;
  const axis = axisOf(shape.axis);
  const count = Math.round(axis.length / RIB.spacing);
  for (let i = 1; i < count; i++) {
    const { at, way, height } = axis.at((i * axis.length) / count);
    if (!areas.some((area) => isIn(at, area))) continue;
    const reach = height / 2 - flange;
    const corner = (along: number, up: number): Point =>
      add(add(at, way, along * RIB.half), left(way), up * reach);
    const area = areaOf([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
    pieces.push({ ...common, area, ...deep(half - RIB.recess) });
  }
  return pieces;
}
