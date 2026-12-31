import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { castShadows } from './daylight';

/** What a kind of vehicle is drawn as. */
export interface VehicleModel {
  /** Of its wheels, in metres. */
  readonly radius: number;
  /** All but the wheels, facing right. `axles` are places along it, and 0 is the road. */
  body(axles: readonly number[]): Group;
  /** The two wheels of an axle, around its middle. */
  wheels(): Group;
}

export const DARK = new MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.8 });
export const GLASS = new MeshStandardMaterial({ color: 0x1c2a33, roughness: 0.08, metalness: 0.6 });
export const STEEL = new MeshStandardMaterial({ color: 0x9aa3a6, roughness: 0.4, metalness: 0.7 });
export const LAMP = new MeshStandardMaterial({ color: 0xf4efe0, roughness: 0.2 });
export const TAIL = new MeshStandardMaterial({ color: 0x8e1510, roughness: 0.3 });

/** Collects shapes by material, to draw each material as one. */
export class Parts {
  private readonly byMaterial = new Map<MeshStandardMaterial, BufferGeometry[]>();

  readonly add = (material: MeshStandardMaterial, ...geometries: BufferGeometry[]): void => {
    const before = this.byMaterial.get(material) ?? [];
    this.byMaterial.set(material, [...before, ...geometries.map(plain)]);
  };

  group(): Group {
    const group = new Group();
    for (const [material, geometries] of this.byMaterial) {
      group.add(new Mesh(mergeGeometries(geometries), material));
    }
    group.traverse(castShadows);
    return group;
  }
}

/** Wheels at both sides of a vehicle of this width, with tyres this wide, in metres. */
export function wheelPair(size: { radius: number; tyre: number; width: number }): Group {
  const { radius, tyre, width } = size;
  const parts = new Parts();
  for (const side of [-1, 1]) {
    const z = side * (width / 2 - tyre / 2);
    const face = z + (side * tyre) / 2;
    parts.add(DARK, disc(radius, tyre, z, 28));
    parts.add(STEEL, disc(0.58 * radius, 0.02, face, 20), disc(0.2 * radius, 0.1, face, 12));
    // They show that it turns.
    for (let i = 0; i < 6; i++) {
      const turn = (i * Math.PI) / 3;
      const hole = disc(0.09 * radius, 0.03, face, 8);
      const out = 0.38 * radius;
      parts.add(DARK, hole.translate(out * Math.cos(turn), out * Math.sin(turn), 0));
    }
  }
  return parts.group();
}

/** A flat outline, given anticlockwise, across the whole vehicle. */
export function sheet(outline: [number, number][], width: number): BufferGeometry {
  const shape = new Shape();
  outline.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  return new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false }).translate(
    0,
    0,
    -width / 2,
  );
}

export function box(
  [x0, x1]: readonly [number, number],
  [y0, y1]: readonly [number, number],
  width: number,
  z = 0,
): BufferGeometry {
  return new BoxGeometry(x1 - x0, y1 - y0, width).translate((x0 + x1) / 2, (y0 + y1) / 2, z);
}

function disc(radius: number, width: number, z: number, sides: number): BufferGeometry {
  return new CylinderGeometry(radius, radius, width, sides).rotateX(Math.PI / 2).translate(0, 0, z);
}

/** Without corners in common, because only some kinds of shapes share theirs. */
function plain(geometry: BufferGeometry): BufferGeometry {
  return geometry.index ? geometry.toNonIndexed() : geometry;
}
