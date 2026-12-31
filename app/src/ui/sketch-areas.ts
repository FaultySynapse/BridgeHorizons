import type { MemberArea, Point } from '../engine';

/** The shape of the picture, as width over height. */
const ASPECT = 4 / 3;

/**
 * A small picture of the structure around a place as SVG, with some areas or a point standing out. It
 * shows as much as the player sees there, only smaller.
 */
export function sketchAreas(
  areas: readonly MemberArea[],
  point: Point | null,
  around: { areas: readonly MemberArea[]; centre: Point; width: number },
): string {
  const { centre, width } = around;
  const height = width / ASPECT;
  const view = [centre.x - width / 2, -centre.y - height / 2, width, height].map(round).join(' ');
  const dot = point
    ? `<circle class="target" cx="${round(point.x)}" cy="${round(-point.y)}" r="${round(width / 10)}"/>`
    : '';
  return [
    `<svg viewBox="${view}" aria-hidden="true">`,
    ...around.areas.map((area) => shape('other', area)),
    ...areas.map((area) => shape('target', area)),
    dot,
    '</svg>',
  ].join('');
}

function shape(kind: string, { outline, holes }: MemberArea): string {
  return `<path class="${kind}" fill-rule="evenodd" d="${[outline, ...holes].map(ring).join('')}"/>`;
}

function ring(points: ArrayLike<number>): string {
  const pairs = Array.from(
    { length: points.length / 2 },
    (_, i) => `${round(points[2 * i] ?? 0)} ${round(-(points[2 * i + 1] ?? 0))}`,
  );
  return `M${pairs.join('L')}Z`;
}

/** To the centimetre, which is far finer than the picture. */
function round(metres: number): number {
  return Math.round(metres * 100) / 100;
}
