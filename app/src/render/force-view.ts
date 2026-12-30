import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import type { ForceArrow } from './forces';

/** PLACEHOLDER: colours until the art direction is chosen (#17). Neither is on the stress scale. */
export const FORCE_COLOURS: Record<ForceArrow['from'], string> = {
  load: '#1d2733',
  ground: '#0f7a5a',
};
/** Keeps arrows readable over any stress colour. */
const RIM = '#ffffff';

/** Shares of the full length of an arrow. */
const HALF_SHAFT = 0.02;
const HALF_HEAD = 0.07;
const HEAD = 0.14;
const RIM_WIDTH = 0.017;

/** Draws forces as flat arrows on top of everything else. */
export class ForceView {
  readonly object = new Mesh(
    new BufferGeometry(),
    new MeshBasicMaterial({
      vertexColors: true,
      depthTest: false,
      transparent: true,
      toneMapped: false,
    }),
  );

  constructor() {
    this.object.renderOrder = 1;
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** `length` is that of an arrow at full force, which sets how thick they all are. */
  set(arrows: readonly ForceArrow[], length: number): void {
    // Most of the time the layer is off.
    if (arrows.length === 0 && !this.object.visible) return;
    const positions: number[] = [];
    const colours: number[] = [];
    const add = (arrow: ForceArrow, colour: string, rim: number) => {
      const corners = triangles(arrow, length, rim);
      positions.push(...corners);
      const { r, g, b } = new Color(colour);
      for (let i = 0; i < corners.length; i += 3) colours.push(r, g, b);
    };
    for (const arrow of arrows) {
      add(arrow, RIM, RIM_WIDTH * length);
      add(arrow, FORCE_COLOURS[arrow.from], 0);
    }
    this.object.geometry.dispose();
    this.object.geometry = new BufferGeometry();
    this.object.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    this.object.geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
    this.object.visible = arrows.length > 0;
  }
}

/** The shaft and the head, grown by `rim` on all sides. Anticlockwise. */
function triangles({ tail, tip }: ForceArrow, length: number, rim: number): number[] {
  const long = Math.hypot(tip.x - tail.x, tip.y - tail.y);
  const [ax, ay] = [(tip.x - tail.x) / long, (tip.y - tail.y) / long];
  // How far along from the tail, and how far to the left.
  const at = (along: number, left: number) => [
    tail.x + ax * along - ay * left,
    tail.y + ay * along + ax * left,
    0,
  ];
  const neck = long - HEAD * length;
  const shaft = HALF_SHAFT * length + rim;
  const head = HALF_HEAD * length;
  // Moving each side of the head out by the rim moves its corners further.
  const slant = Math.hypot(HEAD * length, head);
  const point = (rim * slant) / head;
  const wide = head + (rim * (slant + head)) / (HEAD * length);
  return [
    ...[at(-rim, -shaft), at(neck, -shaft), at(neck, shaft)],
    ...[at(-rim, -shaft), at(neck, shaft), at(-rim, shaft)],
    ...[at(neck - rim, -wide), at(long + point, 0), at(neck - rim, wide)],
  ].flat();
}
