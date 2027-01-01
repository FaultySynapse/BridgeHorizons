import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
} from 'three';
import type { View } from './view';

const LIGHT = 0xf2f7fb;
const DARK = 0x7f97ab;
/** Fine lines blur into a solid colour beyond this many steps away. */
const MINOR_VISIBLE_STEPS = 100;

/** How far apart the lines are, in metres. */
export interface GridLines {
  readonly step: number;
  /** The same for the stronger ones. They lie on others. */
  readonly major: number;
  /** Whether they lie over the front of members, and not just behind it. */
  readonly over: boolean;
}

/** The drawing grid, in the plane z = 0 of its own group. It follows the view, so it never ends. */
export class Grid {
  readonly object = new Group();
  private lines: GridLines;
  private view: View = { target: { x: 0, y: 0 }, distance: 1 };
  private readonly minor = lines(0.3);
  private readonly major = lines(0.5);
  private reach = 0;

  constructor(lines: GridLines) {
    this.lines = lines;
    this.object.add(this.minor, this.major);
  }

  /** Light lines show on the scenery, and dark ones where it is pale. */
  setPale(pale: boolean): void {
    for (const { material } of [this.minor, this.major]) material.color.set(pale ? DARK : LIGHT);
  }

  setLines(lines: GridLines): void {
    this.lines = lines;
    this.reach = 0;
    this.follow(this.view);
  }

  follow(view: View): void {
    this.view = view;
    const { target, distance } = view;
    const { step, major } = this.lines;
    this.object.position.x = Math.round(target.x / major) * major;
    this.object.position.y = Math.round(target.y / major) * major;
    this.minor.visible = distance < step * MINOR_VISIBLE_STEPS;

    const reach = gridReach(distance);
    if (reach === this.reach) return;
    this.reach = reach;
    setLines(this.minor, step, reach);
    setLines(this.major, major, reach);
  }
}

/**
 * How far lines extend from the centre: enough to fill a wide screen, but not so far that they
 * pass behind the camera, where some graphics drivers drop them. Changes only at powers of two.
 */
export function gridReach(distance: number): number {
  return 2 ** Math.ceil(Math.log2(distance * 1.25));
}

function lines(opacity: number): LineSegments<BufferGeometry, LineBasicMaterial> {
  const material = new LineBasicMaterial({
    color: LIGHT,
    transparent: true,
    opacity,
    toneMapped: false,
  });
  const object = new LineSegments(new BufferGeometry(), material);
  // The grid always surrounds the view.
  object.frustumCulled = false;
  return object;
}

function setLines(object: LineSegments, step: number, reach: number): void {
  const count = Math.ceil(reach / step);
  const end = count * step;
  const positions: number[] = [];
  for (let i = -count; i <= count; i++) {
    const at = i * step;
    positions.push(at, -end, 0, at, end, 0, -end, at, 0, end, at, 0);
  }
  object.geometry.dispose();
  object.geometry = new BufferGeometry();
  object.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
}
