import {
  BufferAttribute,
  type BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUN } from '../daylight';
import { random } from '../textures';
import { byPlace } from './shapes';
import type { SurfaceName, Surfaces } from './surfaces';

/** A place for a plant, and how tall it is, in metres. */
export interface Planted {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly height: number;
}

export type Plant = 'fir' | 'oak' | 'bush';

/** Each is one metre tall, and darker below. */
const SHAPES: Record<Plant, () => BufferGeometry> = {
  fir: () => {
    const tiers = [
      [0.12, 0.24, 0.42],
      [0.32, 0.19, 0.38],
      [0.54, 0.13, 0.46],
    ].map(([foot = 0, radius = 0, height = 0], i) => {
      const cone = new ConeGeometry(radius, height, 9, 1, true);
      return painted(cone.rotateY(i).translate(0, foot + height / 2, 0), 0x24361f, 0x5b7443);
    });
    return mergeGeometries([trunk(0.2, 0.018), ...tiers]);
  },
  oak: () => {
    const next = random(71);
    const crowns = [
      [0, 0.66, 0, 0.3],
      [-0.17, 0.55, 0.08, 0.22],
      [0.19, 0.52, 0.03, 0.22],
      [0.02, 0.5, -0.17, 0.22],
    ].map(([x = 0, y = 0, z = 0, size = 0]) =>
      painted(clump(next, size).translate(x, y, z), 0x34461f, 0x7d9150),
    );
    return mergeGeometries([trunk(0.45, 0.03), ...crowns]);
  },
  bush: () => painted(clump(random(73), 0.55).translate(0, 0.42, 0), 0x4a5230, 0x8d9560),
};

/** Puts plants of one kind on level ground, with their shadows on it. */
export function plant(
  kind: Plant,
  places: readonly Planted[],
  surfaces: Surfaces,
  shade: SurfaceName,
  seed = 101,
): Object3D[] {
  if (places.length === 0) return [];
  const next = random(seed);
  const plants = new InstancedMesh(SHAPES[kind](), surfaces('foliage'), places.length);
  const disc = new CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  const shadows = new InstancedMesh(disc, surfaces(shade) as Material, places.length);
  const turn = new Quaternion();
  // Shadows are ovals that point away from the sun.
  const away = new Quaternion().setFromEuler(new Euler(0, Math.atan2(-SUN.x, -SUN.z), 0));
  const [across, along] = kind === 'fir' ? [0.14, 0.4] : [0.3, 0.45];
  places.forEach(({ x, y, z, height }, i) => {
    turn.setFromEuler(new Euler(0, 6.3 * next(), 0));
    const wide = height * (0.85 + 0.35 * next());
    const at = new Vector3(x, y, z);
    plants.setMatrixAt(i, new Matrix4().compose(at, turn, new Vector3(wide, height, wide)));
    plants.setColorAt(i, new Color().setHSL(0.18 + 0.1 * next(), 0.25, 0.68 + 0.22 * next()));
    const reach = 0.8 * along * height;
    at.add(new Vector3(-SUN.x * reach, 0.04 + 0.0004 * i, -SUN.z * reach));
    const size = new Vector3(across * height, 1, along * height);
    shadows.setMatrixAt(i, new Matrix4().compose(at, away, size));
  });
  return [plants, shadows];
}

function trunk(height: number, radius: number): BufferGeometry {
  const log = new CylinderGeometry(0.7 * radius, radius, height, 6, 1, true);
  return painted(log.translate(0, height / 2, 0), 0x3d3226, 0x5c4c3a);
}

/** A ball with bumps. */
function clump(next: () => number, size: number): BufferGeometry {
  const ball = new IcosahedronGeometry(size, 1);
  // Neighbouring triangles share their corners after this, and look smooth.
  ball.deleteAttribute('normal');
  ball.deleteAttribute('uv');
  const round = mergeVertices(ball);
  const position = round.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const swell = 0.82 + 0.36 * next();
    position.setXYZ(
      i,
      swell * position.getX(i),
      0.85 * swell * position.getY(i),
      swell * position.getZ(i),
    );
  }
  round.computeVertexNormals();
  return round;
}

/** Blends from one colour at its foot to another at its top. */
function painted(geometry: BufferGeometry, low: number, high: number): BufferGeometry {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox ?? { min: new Vector3(), max: new Vector3(0, 1, 0) };
  const position = geometry.getAttribute('position');
  const colours = new Float32Array(3 * position.count);
  const [from, to] = [new Color(low), new Color(high)];
  for (let i = 0; i < position.count; i++) {
    const share = (position.getY(i) - min.y) / (max.y - min.y);
    from
      .clone()
      .lerp(to, share)
      .toArray(colours, 3 * i);
  }
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  byPlace(geometry);
  return geometry;
}
