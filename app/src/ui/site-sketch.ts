import { type Backdrop, SETTINGS, type Setting } from '../backdrop';
import type { Point, Rectangle, Route, Site, Vehicle } from '../engine';
import type { VehicleLook } from '../vehicle-look';

/** Reaches past the edges of any picture. */
const FAR = 300;
/** The most that the gap is drawn deeper than usual, in metres. The picture is small. */
const DEEPER = 3;
/** Room for the vehicle and some sky, in metres. */
const ABOVE = 5;
/** How far below the road ground may be to count as level with it, in metres. */
const LEVEL = 0.3;
const WHEEL = 0.55;
const CAR_WHEEL = 0.36;

const HORIZONS: Record<Setting['horizon'], (foot: number) => string> = {
  hills,
  buildings,
  rocks,
  cranes,
};
const DRAW: Record<VehicleLook, typeof truck> = { car, truck };

/**
 * A small picture of a place from the side, as SVG: its ground, the gap and what has to cross. It is
 * to scale. Where its frame is wider than the site, there is more land.
 *
 * PLACEHOLDER: ground is drawn with straight sides that go all the way down.
 */
export function sketchSite(
  { anchors }: Site,
  { from, to }: Route,
  vehicle: Vehicle,
  look: VehicleLook,
  backdrop: Backdrop,
  clear: readonly Rectangle[] = [],
): string {
  const { floor, below, stream, horizon } = SETTINGS[backdrop];
  const outlines = anchors.map(({ body }) => outline(body.stations));
  const xs = outlines.flat().map(({ x }) => x);
  const lowest = lowestOf(outlines);
  const tops = outlines.map((points) => Math.max(...points.map(({ y }) => y)));
  // Where the road ends on either side.
  const near = edge(outlines, from, Math.max);
  const far = edge(outlines, to, Math.min);
  const front = near - 1;
  const length = Math.max(...vehicle.axles.map(({ position }) => position));
  const left = Math.min(...xs, front - length - 3);
  const right = Math.max(...xs);
  const top = Math.max(from.y, to.y) + ABOVE;
  const bank = Math.min(from.y, to.y);
  // Low enough to see everything that can be built on.
  const foot =
    stream !== undefined
      ? lowest + stream
      : Math.min(bank - 2.6, ...tops.map((y) => y - 0.6)) - Math.min(DEEPER, Math.max(0, below));
  const bottom = stream === undefined ? Math.min(bank - 6, foot - 0.9) : lowest - 4;

  const parts = [
    HORIZONS[horizon](bank),
    box(floor, -FAR, FAR, foot, -FAR),
    box('earth', -FAR, near, from.y, -FAR),
    box('earth', far, FAR, to.y, -FAR),
    ...outlines.map((points, i) => shape(anchors[i]?.body.material ?? 'concrete', points)),
    box('road', -FAR, near, from.y + 0.25, from.y - 0.25),
    box('road', far, FAR, to.y + 0.25, to.y - 0.25),
    ...clear.map(({ left, right, top, bottom }) => box('clear', left, right, top, bottom)),
    `<path class="gap" d="M${near} ${-from.y}L${far} ${-to.y}"/>`,
    DRAW[look](vehicle, front, from.y + 0.25, length),
  ];
  const view = `${left} ${-top} ${right - left} ${top - bottom}`;
  return `<svg viewBox="${view}" aria-hidden="true">${parts.join('')}</svg>`;
}

/** The ground is always centred on its line. */
function outline(stations: readonly { position: Point; height: number }[]): Point[] {
  const top = stations.map(({ position: { x, y }, height }) => ({ x, y: y + height / 2 }));
  const foot = top.map(({ x }) => ({ x, y: -FAR })).reverse();
  return [...top, ...foot];
}

/** The lowest place that nothing lies on. */
function lowestOf(outlines: Point[][]): number {
  const surface = (x: number) =>
    Math.max(
      ...outlines.flatMap((points) =>
        points.slice(1, points.length / 2).flatMap((b, i) => {
          const a = points[i] ?? b;
          return a.x <= x && x <= b.x ? [a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)] : [];
        }),
      ),
    );
  return Math.min(...outlines.flat().map(({ x }) => surface(x)));
}

/** How far the ground under the end of the road reaches, or that end itself if there is none. */
function edge(outlines: Point[][], end: Point, pick: (...xs: number[]) => number): number {
  const under = outlines.find((points) => {
    const xs = points.map(({ x }) => x);
    return Math.min(...xs) <= end.x && end.x <= Math.max(...xs);
  });
  if (!under) return end.x;
  // Its far part may slope down already. The outline has its top first.
  const level = under.slice(0, under.length / 2).filter(({ y }) => y > end.y - LEVEL);
  return pick(end.x, ...level.map(({ x }) => x));
}

function box(kind: string, left: number, right: number, top: number, bottom: number): string {
  return `<rect class="${kind}" x="${left}" y="${-top}" width="${right - left}" height="${top - bottom}"/>`;
}

function shape(kind: string, points: readonly Point[]): string {
  return `<path class="${kind}" d="M${points.map(({ x, y }) => `${x} ${-y}`).join('L')}Z"/>`;
}

function hills(foot: number): string {
  const row = (kind: string, start: number, width: number, height: number) => {
    const count = Math.ceil((2 * FAR) / width);
    const waves = `q${width / 4} ${-height} ${width / 2} 0t${width / 2} 0`.repeat(count);
    return `<path class="${kind}" d="M${start - FAR} ${-foot - height / 2}${waves}V${FAR}H${-FAR}Z"/>`;
  };
  return row('hills', 3, 34, 3.2) + row('trees', 0, 13, 1.1);
}

function buildings(foot: number): string {
  const row = (kind: string, width: number, heights: readonly number[]) => {
    const count = Math.ceil((2 * FAR) / width);
    const tops = Array.from({ length: count }, (_, i) => {
      const top = foot + (heights[i % heights.length] ?? 0);
      return `V${-top}h${width}`;
    });
    return `<path class="${kind}" d="M${-FAR} ${FAR}${tops.join('')}V${FAR}Z"/>`;
  };
  return row('far', 3.1, [3.4, 4.6, 2.8, 3.9, 2.2]) + row('near', 4.3, [1.7, 2.6, 1.2, 2.1]);
}

/** Flat on top, with steep sides. */
function rocks(foot: number): string {
  const row = (kind: string, start: number, width: number, height: number) => {
    const count = Math.ceil((2 * FAR) / width);
    const [flat, side] = [0.4 * width, 0.1 * width];
    const rock = `h${flat}l${side} ${-height}h${flat}l${side} ${height}`.repeat(count);
    return `<path class="${kind}" d="M${start - FAR} ${-foot}${rock}V${FAR}H${-FAR}Z"/>`;
  };
  return row('rocks', 5, 26, 3.4) + row('sand', 0, 15, 0.7);
}

/** Tower cranes over trees, and bare ground in front of them. */
function cranes(foot: number): string {
  const width = 21;
  const one = (left: number) => {
    const top = -foot - 4.3;
    return `M${left} ${-foot}V${top}h-2v-.45h2v-.5h.5v.5h7v.45h-7V${-foot}z`;
  };
  const count = Math.ceil((2 * FAR) / width);
  const all = Array.from({ length: count }, (_, i) => one(4 + i * width - FAR)).join('');
  return `${hills(foot)}<path class="crane" d="${all}"/>${box('dirt', -FAR, FAR, foot, -FAR)}`;
}

/** Its cab is above the first axle, and what it carries above the others. */
function truck({ axles }: Vehicle, front: number, road: number, length: number): string {
  const cab = front - 2.1;
  return [
    box('bed', front - length - 1.9, cab - 0.2, road + 3, road + WHEEL + 0.3),
    box('cab', cab, front, road + 2.7, road + WHEEL),
    box('glass', front - 0.9, front, road + 2.3, road + 1.6),
    ...wheels(axles, front - 1, road, WHEEL),
  ].join('');
}

/** A low body with a cabin that is slanted at both ends. */
function car({ axles }: Vehicle, front: number, road: number, length: number): string {
  const rear = front - length - 1.7;
  const [sill, roof] = [road + 0.95, road + 1.5];
  const cabin = [
    { x: rear + 0.3, y: sill },
    { x: rear + 0.8, y: roof },
    { x: front - 2, y: roof },
    { x: front - 1.2, y: sill },
  ];
  return [
    shape('glass', cabin),
    box('cab', rear, front, sill, road + CAR_WHEEL - 0.1),
    ...wheels(axles, front - 0.85, road, CAR_WHEEL),
  ].join('');
}

/** Of a vehicle with its first axle at `first`. */
function wheels(axles: Vehicle['axles'], first: number, road: number, radius: number): string[] {
  return axles.map(
    ({ position }) =>
      `<circle class="wheel" cx="${first - position}" cy="${-road - radius}" r="${radius}"/>`,
  );
}
