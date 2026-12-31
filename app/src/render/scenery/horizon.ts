import { type BufferGeometry, Mesh, PlaneGeometry, Vector3 } from 'three';
import { noise, SIZE } from '../textures';
import { wall } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';

interface Range {
  readonly surface: SurfaceName;
  /** How far behind the bridge the first row begins, in metres. */
  readonly from: number;
  /** How much each row is higher than the one before, in metres. */
  readonly rise: number;
}

/** Three rows of hills, each higher and further away. */
export function hills({ floor, surfaces }: Place, { surface, from, rise }: Range): Mesh[] {
  return [0, 1, 2].map((row) => {
    const [width, depth] = [1500, 140];
    const plane = new PlaneGeometry(width, depth, 120, 16).rotateX(-Math.PI / 2);
    const heights = noise(61 + row, [6 + 3 * row, 5], 5);
    const position = plane.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i) / width + 0.5;
      const back = 0.5 - position.getZ(i) / depth;
      const pixel = Math.floor(back * (SIZE / 2)) * SIZE + (Math.floor(u * SIZE) % SIZE);
      const slope = Math.sin((Math.min(1, 1.4 * back) * Math.PI) / 2);
      const height = heights[pixel] ?? 0;
      position.setY(i, slope * (3 + rise * (row + 1) * height));
    }
    plane.computeVertexNormals();
    return new Mesh(
      plane.translate(0, floor - 0.5, -from - depth / 2 - 90 * row),
      surfaces(surface),
    );
  });
}

/** A rock with a flat top and rubble around its foot, this wide at the top. In metres. */
export function mesa(
  next: () => number,
  { x, y, z, width, height }: { x: number; y: number; z: number; width: number; height: number },
): BufferGeometry {
  const around = 22;
  const bumps = Array.from({ length: around }, () => 0.8 + 0.35 * next());
  const rows = Array.from({ length: around + 1 }, (_, i) => {
    const turn = (-2 * Math.PI * i) / around;
    const radius = (width / 2) * (bumps[i % around] ?? 1);
    const point = (out: number, up: number) =>
      new Vector3(
        x + (radius * out + (out > 1 ? (out - 1) * height : 0)) * Math.cos(turn),
        y + up * height,
        z + 0.7 * (radius * out + (out > 1 ? (out - 1) * height : 0)) * Math.sin(turn),
      );
    // From the middle of the top outwards and down.
    return [point(0, 1), point(0.96, 1), point(1, 0.5), point(1.04, 0.45), point(1.7, 0)];
  });
  return wall(rows);
}
