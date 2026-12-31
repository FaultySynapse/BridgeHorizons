import {
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  type Material,
  Matrix4,
  Mesh,
  Quaternion,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Triangle,
  Vector2,
  Vector3,
} from 'three';
import { SUN } from '../../daylight';
import { Batch, type Spot } from '../shapes';

/** `z` is how far it sticks out of the ground, in metres. What is below 0 is hidden in it. */
export type Point = readonly [x: number, y: number, z: number];
type Size = readonly [width: number, height: number, depth: number];

const UP = new Vector3(0, 1, 0);

/** Puts models together from simple parts, in metres. They face the player. */
export class Sculpt {
  private readonly solid = new Batch();
  /** What water does, which is drawn on its own. */
  private readonly wet = new Batch();
  private readonly openings: BufferGeometry[] = [];

  /** A ball, or an egg, around its middle. */
  ball([x, y, z]: Point, [width, height, depth]: Size, colour: number, turn = 0): this {
    const fine = finenessOf(Math.max(width, height));
    const ball = new SphereGeometry(0.5, 2 * fine, fine + 1).scale(width, height, depth);
    return this.put(ball.rotateZ(turn).translate(x, y, z), colour);
  }

  /** A box around its middle. */
  box([x, y, z]: Point, size: Size, colour: number, turn = 0): this {
    const [width, height, depth] = size;
    const corners: Spot[] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]; // biome-ignore format: a box
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const turned = corners.map(([u, v]) => {
      const [a, b] = [u * width, v * height];
      return [x + a * cos - b * sin, y + a * sin + b * cos] as const;
    });
    return this.plate(turned, [z - depth / 2, z + depth / 2], colour);
  }

  /** A flat shape with a thickness, from back to front. */
  plate(corners: readonly Spot[], [back, front]: readonly [number, number], colour: number): this {
    const shape = new Shape(corners.map(([x, y]) => new Vector2(x, y)));
    const bevel = Math.min(0.03, 0.2 * (front - back));
    const plate = new ExtrudeGeometry(shape, {
      depth: front - back - 2 * bevel,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelOffset: -bevel,
      bevelSegments: 1,
    });
    return this.put(plate.translate(0, 0, back + bevel), colour);
  }

  /** The same, with an edge that runs smoothly through these. */
  smooth(through: readonly Spot[], depths: readonly [number, number], colour: number): this {
    const points = through.map(([x, y]) => new Vector3(x, y, 0));
    const curve = new CatmullRomCurve3(points, true).getPoints(5 * through.length);
    const edge = curve.slice(0, -1).map(({ x, y }) => [x, y] as const);
    return this.plate(edge, depths, colour);
  }

  /** Round bars from each point to the next, with round ends. It can get thinner along its way. */
  rod(through: readonly Point[], width: number, colour: number, end = width): this {
    const points = through.map((point) => new Vector3(...point));
    const wide = (i: number) => width + ((end - width) * i) / Math.max(1, points.length - 1);
    for (const [i, from] of points.entries()) {
      const size = wide(i);
      this.ball([from.x, from.y, from.z], [size, size, size], colour);
      const to = points[i + 1];
      if (to) this.tube(from, to, [size, wide(i + 1)], colour);
    }
    return this;
  }

  /** The same along a smooth line. */
  curve(through: readonly Point[], width: number, colour: number, end = width): this {
    const line = new CatmullRomCurve3(through.map((point) => new Vector3(...point)));
    const points = line.getPoints(4 * through.length);
    return this.rod(
      points.map(({ x, y, z }) => [x, y, z] as const),
      width,
      colour,
      end,
    );
  }

  /** Something round that was made on a wheel, from its width at each height. */
  turned([x, y, z]: Point, profile: readonly Spot[], colour: number): this {
    const line = new CatmullRomCurve3(profile.map(([up, wide]) => new Vector3(wide / 2, up, 0)));
    const points = line.getPoints(24).map((point) => new Vector2(point.x, point.y));
    return this.put(new LatheGeometry(points, 20).translate(x, y, z), colour);
  }

  /** A pipe that is cut, with its open end towards the player. */
  pipe([x, y, z]: Point, width: number, thick: number, colour: number, inside: number): this {
    const outer = new CylinderGeometry(width / 2, width / 2, z + 1, 24).rotateX(Math.PI / 2);
    this.put(outer.translate(x, y, (z - 1) / 2 - 0.001), colour);
    const bore = width - 2 * thick;
    const dark = new CylinderGeometry(bore / 2, bore / 2, 0.002, 24).rotateX(Math.PI / 2);
    return this.put(dark.translate(x, y, z), inside);
  }

  /** A room in the ground that is cut open, with a back and sides. */
  cave(outline: readonly Spot[], deep: number, back: number, sides = back): this {
    const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
    const corners = shape.getPoints();
    this.openings.push(new ShapeGeometry(shape));
    this.put(new ShapeGeometry(shape).translate(0, 0, -deep), back);
    const isLeft = corners.reduce((sum, a, i) => {
      const b = corners[(i + 1) % corners.length] ?? a;
      return sum + a.x * b.y - b.x * a.y;
    }, 0);
    const places = corners.flatMap((a, i) => {
      const next = corners[(i + 1) % corners.length] ?? a;
      const [from, to] = isLeft > 0 ? [a, next] : [next, a];
      const [p, q, r, s] = [
        [from.x, from.y, 0],
        [to.x, to.y, 0],
        [to.x, to.y, -deep],
        [from.x, from.y, -deep],
      ] as const;
      // They face inwards.
      return [p, q, s, q, r, s].flat();
    });
    const wall = new BufferGeometry();
    wall.setAttribute('position', new Float32BufferAttribute(places, 3));
    wall.setAttribute(
      'uv',
      new Float32BufferAttribute(new Float32Array((places.length / 3) * 2), 2),
    );
    wall.computeVertexNormals();
    return this.put(wall, sides);
  }

  /** Water that shoots out of a place and falls, getting wider, until it is lost in the ground. */
  spill([x, y, z]: Point, width: number, fall: number): this {
    const steps = 14;
    const [places, uvs]: [number[], number[]] = [[], []];
    const ring = 10;
    const at = (step: number, i: number) => {
      const t = step / steps;
      // It leaves level and then falls ever faster.
      const out = 0.95 * Math.min(1, 2.2 * t) * (2 - Math.min(1, 2.2 * t)) * 0.8;
      const middle = new Vector3(x, y - fall * t * t, z + out);
      const half = (width / 2) * (1 + 0.7 * t);
      const angle = (2 * Math.PI * i) / ring;
      const flat = 1 - 0.45 * t;
      return {
        place: [
          middle.x + half * Math.cos(angle),
          middle.y + half * Math.sin(angle) * (1 - Math.min(1, 3 * t)),
          middle.z + half * Math.sin(angle) * flat * Math.min(1, 3 * t),
        ],
        uv: [(2 * i) / ring, t],
      };
    };
    for (let step = 0; step < steps; step++) {
      for (let i = 0; i < ring; i++) {
        const [a, b, c, d] = [at(step, i), at(step, i + 1), at(step + 1, i), at(step + 1, i + 1)];
        for (const corner of [a, c, b, b, c, d]) {
          places.push(...corner.place);
          uvs.push(...corner.uv);
        }
      }
    }
    const water = new BufferGeometry();
    water.setAttribute('position', new Float32BufferAttribute(places, 3));
    water.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    water.computeVertexNormals();
    this.wet.add(water, 0xffffff);
    return this;
  }

  /** Adds all of another, moved to a place. */
  addAll(other: Sculpt, place: Matrix4): this {
    this.solid.addAll(other.solid, place);
    this.wet.addAll(other.wet, place);
    for (const opening of other.openings) this.openings.push(opening.clone().applyMatrix4(place));
    return this;
  }

  /** Where the ground is open. It comes before the models, and after the shadows, which would close it. */
  holes(material: Material): Mesh[] {
    return this.openings.map((opening) => new Mesh(opening.clone(), material));
  }

  models(material: Material): Mesh[] {
    return this.solid.meshes(material);
  }

  water(material: Material): Mesh[] {
    return this.wet.meshes(material);
  }

  /** The shadow of what comes out of the cut through the ground, which is at this z. */
  shadows(cut: number, material: Material): Mesh[] {
    const meshes = this.solid.meshes(material);
    for (const mesh of meshes) {
      mesh.geometry = without(mesh.geometry, (corners) => corners.every(({ z }) => z < cut + 0.01));
      const { geometry } = mesh;
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      for (let i = 0; i < position.count; i++) {
        const out = Math.max(0, position.getZ(i) - cut) / SUN.z;
        position.setXYZ(
          i,
          position.getX(i) - out * SUN.x,
          position.getY(i) - out * SUN.y,
          cut + 0.004,
        );
        normal.setXYZ(i, 0, 0, 1);
      }
    }
    return meshes;
  }

  private tube(
    from: Vector3,
    to: Vector3,
    [first, last]: readonly [number, number],
    colour: number,
  ) {
    const along = to.clone().sub(from);
    const length = along.length();
    if (length < 1e-6) return;
    const tube = new CylinderGeometry(last / 2, first / 2, length, 2 * finenessOf(first), 1, true);
    const turn = new Quaternion().setFromUnitVectors(UP, along.divideScalar(length));
    tube.applyMatrix4(new Matrix4().makeRotationFromQuaternion(turn));
    this.put(tube.translate(...from.clone().lerp(to, 0.5).toArray()), colour);
  }

  private put(geometry: BufferGeometry, colour: number): this {
    this.solid.add(without(geometry, isFacingAway), colour);
    return this;
  }
}

/** In how many parts something round of this size goes, from its front to its side. */
const finenessOf = (metres: number) =>
  metres < 0.25 ? 3 : metres < 0.7 ? 4 : metres < 1.6 ? 6 : 8;

/** Without the triangles that nobody needs. */
function without(geometry: BufferGeometry, isNeedless: (corners: Vector3[]) => boolean) {
  const position = geometry.getAttribute('position');
  const kept: number[] = [];
  const at = (i: number) => geometry.index?.getX(i) ?? i;
  for (let i = 0; i < (geometry.index ?? position).count; i += 3) {
    const corners = [at(i), at(i + 1), at(i + 2)];
    const places = corners.map((corner) => new Vector3().fromBufferAttribute(position, corner));
    if (!isNeedless(places)) kept.push(...corners);
  }
  return geometry.setIndex(kept).toNonIndexed();
}

/** Those on the far side are never seen, as the camera does not turn. */
function isFacingAway([a, b, c]: Vector3[]): boolean {
  if (!a || !b || !c) return true;
  const normal = new Triangle(a, b, c).getNormal(new Vector3());
  // From the edge of a wide screen, one sees some of what faces a little away.
  return normal.lengthSq() === 0 || normal.z <= -0.7;
}

/** For edges of caves: a smooth line through these, as corners. */
export function rounded(through: readonly Spot[]): Spot[] {
  const curve = new CatmullRomCurve3(
    through.map(([x, y]) => new Vector3(x, y, 0)),
    true,
  );
  return curve
    .getPoints(6 * through.length)
    .slice(0, -1)
    .map(({ x, y }) => [x, y] as const);
}

export function oval([x, y]: Spot, width: number, height: number, corners = 28): Spot[] {
  return Array.from({ length: corners }, (_, i) => {
    const angle = (2 * Math.PI * i) / corners;
    return [x + (width / 2) * Math.cos(angle), y + (height / 2) * Math.sin(angle)] as const;
  });
}

export function rectangle([x, y]: Spot, width: number, height: number): Spot[] {
  return [[x - width / 2, y - height / 2], [x + width / 2, y - height / 2], [x + width / 2, y + height / 2], [x - width / 2, y + height / 2]]; // biome-ignore format: a box
}
