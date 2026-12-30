import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { asphalt } from './materials';
import type { Ramps, RoadLine } from './road-line';

/** In metres. */
const THICKNESS = 0.1;
/** How far ramps stay behind the front, so that they end inside what they lead to, in metres. */
const INSET = 0.01;
/** Where the picture of the road is plain asphalt, in metres from its edge. */
const PLAIN = [0.01, 0.12] as const;
/** How solid a road looks that the game picked, and the player did not mark. */
export const PICKED_OPACITY = 0.55;

/** The surface on top of road. It lies on the structure, so that it hides no stress. */
export class RoadView {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly width: number;

  /** `width` is the out-of-plane size of the structure in metres. */
  constructor(width: number) {
    this.width = width;
    // Flat, so that it needs no normals, which would have to change with every movement.
    const surface = { map: asphalt(width), roughness: 0.95, flatShading: true, transparent: true };
    this.object = new Mesh(new BufferGeometry(), new MeshStandardMaterial(surface));
    this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** `picked` says that the game chose it. */
  set(line: RoadLine, ramps: Ramps, picked: boolean): void {
    this.object.visible = line.length + ramps.length > 0;
    if (!this.object.visible) return;
    this.object.material.opacity = picked ? PICKED_OPACITY : 1;
    const positions: number[] = [];
    const places: number[] = [];
    /** `near` and `far` are where its lower and upper edge are across the picture. */
    const quad = (corners: [number, number, number][], near: number, far: number) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        positions.push(...(corners[i] ?? []));
        places.push(corners[i]?.[0] ?? 0, i < 2 ? near : far);
      }
    };
    /** Something on top of a piece from `a` to `b`, as high as `left` and `right`. */
    const block = (
      a: readonly [number, number],
      b: readonly [number, number],
      [left, right]: readonly [number, number],
      front: number,
    ) => {
      quad(
        [
          [a[0], left, front],
          [b[0], right, front],
          [b[0], right, -front],
          [a[0], left, -front],
        ],
        0,
        this.width,
      );
      quad(
        [
          [a[0], a[1], front],
          [b[0], b[1], front],
          [b[0], right, front],
          [a[0], left, front],
        ],
        ...PLAIN,
      );
    };
    const front = this.width / 2;
    for (let i = 0; i < line.length; i += 4) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = line.slice(i, i + 4);
      // From left to right, so that the faces look outwards.
      const [a, b] =
        x0 < x1 ? [[x0, y0] as const, [x1, y1] as const] : [[x1, y1] as const, [x0, y0] as const];
      block(a, b, [a[1] + THICKNESS, b[1] + THICKNESS], front);
    }
    for (let i = 0; i < ramps.length; i += 6) {
      const [x0 = 0, y0 = 0, rise0 = 0, x1 = 0, y1 = 0, rise1 = 0] = ramps.slice(i, i + 6);
      // They start flat, and end as high as the strip on what they lead to.
      const top = (y: number, rise: number) => y + rise + Math.min(rise / 3, THICKNESS);
      block([x0, y0], [x1, y1], [top(y0, rise0), top(y1, rise1)], front - INSET);
    }
    this.object.geometry.dispose();
    this.object.geometry = new BufferGeometry();
    this.object.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    this.object.geometry.setAttribute('uv', new Float32BufferAttribute(places, 2));
  }
}
