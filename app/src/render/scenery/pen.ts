import {
  type BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  type Matrix4,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { Batch } from './shapes';

export type Spot = readonly [x: number, y: number];

/**
 * Draws flat pictures that face the player, in metres. What is drawn later covers what was there, so
 * the material must not write depth.
 */
export class Pen {
  private readonly batch = new Batch();

  /** An area with straight sides. */
  area(corners: readonly Spot[], colour: number): this {
    const shape = new Shape(corners.map(([x, y]) => new Vector2(x, y)));
    return this.put(new ShapeGeometry(shape), colour);
  }

  /** An area whose edge runs smoothly through these. */
  blob(through: readonly Spot[], colour: number): this {
    return this.area(smooth(through, true), colour);
  }

  oval([x, y]: Spot, width: number, height: number, colour: number, turn = 0): this {
    const oval = new CircleGeometry(0.5, 32).scale(width, height, 1);
    return this.put(oval.rotateZ(turn).translate(x, y, 0), colour);
  }

  /** From its lower left corner. */
  box([x, y]: Spot, width: number, height: number, colour: number): this {
    const [right, top] = [x + width, y + height];
    return this.area([[x, y], [right, y], [right, top], [x, top]], colour); // biome-ignore format: a box
  }

  /** With round ends and corners. */
  line(through: readonly Spot[], width: number, colour: number): this {
    for (const [i, [x, y]] of through.entries()) {
      this.put(new CircleGeometry(width / 2, 14).translate(x, y, 0), colour);
      const next = through[i + 1];
      if (!next) continue;
      const [dx, dy] = [next[0] - x, next[1] - y];
      const share = width / 2 / (Math.hypot(dx, dy) || 1);
      const [ax, ay] = [-dy * share, dx * share];
      this.area(
        [
          [x + ax, y + ay],
          [x - ax, y - ay],
          [next[0] - ax, next[1] - ay],
          [next[0] + ax, next[1] + ay],
        ],
        colour,
      );
    }
    return this;
  }

  curve(through: readonly Spot[], width: number, colour: number): this {
    return this.line(smooth(through, false), width, colour);
  }

  /** Adds all of it to others, moved to a place. */
  addTo(other: Batch, place: Matrix4): void {
    other.addAll(this.batch, place);
  }

  private put(geometry: BufferGeometry, colour: number): this {
    this.batch.add(geometry, colour);
    return this;
  }
}

function smooth(through: readonly Spot[], closed: boolean): Spot[] {
  const points = through.map(([x, y]) => new Vector3(x, y, 0));
  const curve = new CatmullRomCurve3(points, closed);
  return curve.getPoints(9 * through.length).map(({ x, y }) => [x, y] as const);
}
