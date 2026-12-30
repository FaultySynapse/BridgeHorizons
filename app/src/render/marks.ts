import {
  BufferGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  MeshBasicMaterial,
} from 'three';

/** How a marked area looks: flat, and on top of everything behind it. */
export interface Look {
  readonly fill: MeshBasicMaterial;
  readonly line: LineBasicMaterial;
}

export function look(color: number, opacity: number): Look {
  const shared = { color, transparent: true, depthTest: false, toneMapped: false };
  return {
    fill: new MeshBasicMaterial({ ...shared, opacity }),
    line: new LineBasicMaterial(shared),
  };
}

export function ringGeometry(ring: ArrayLike<number>): BufferGeometry {
  const positions = Array.from({ length: ring.length / 2 }, (_, i) => [
    ring[2 * i] as number,
    ring[2 * i + 1] as number,
    0,
  ]).flat();
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
}
