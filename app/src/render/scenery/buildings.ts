import { BoxGeometry, type Object3D } from 'three';
import { limitTo } from './ground';
import type { Bank } from './land';
import { Batch, inMetres } from './shapes';
import { BAY, STOREY, type Surfaces } from './surfaces';

/** What the walls look like. */
export type Style = 'sash' | 'ribbon' | 'curtain';

export interface Building {
  /** The middle of its foot, in metres. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** In whole windows across and deep, and in storeys. */
  readonly bays: number;
  readonly deep: number;
  readonly storeys: number;
  readonly style: Style;
  readonly tint: number;
}

const TINTS: Record<Style, readonly number[]> = {
  sash: [0xa8705a, 0xc9b495, 0xb98f73, 0xd6cdbb, 0x94695a, 0xbfa88c],
  ribbon: [0xd2cec4, 0xb7b4ac, 0xc8bda9, 0xa9adb0],
  curtain: [0xb9ccd6, 0xa7bac4, 0xcbd6d8],
};
const ROOF = 0x83827e;
/** Of what is beside a tower on its roof. */
const PLANT_ROOM = 0xa3a29c;

/** Buildings of all styles, drawn as one per style. */
export class City {
  /** For whatever else stands around, in colours of its own. */
  readonly plain = new Batch();
  private readonly walls: Record<Style, Batch> = {
    sash: new Batch(),
    ribbon: new Batch(),
    curtain: new Batch(),
  };

  add({ x, y, z, bays, deep, storeys, style, tint }: Building): void {
    const [width, height, depth] = [bays * BAY, storeys * STOREY, deep * BAY];
    const box = new BoxGeometry(width, height, depth);
    inMetres(box, width, height, depth);
    // Whole windows further, so that neighbours do not have the same ones.
    const uv = box.getAttribute('uv');
    const shift = Math.abs(Math.round(x + z)) % 8;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) + shift * BAY, uv.getY(i) + shift * STOREY);
    }
    this.walls[style].add(box.translate(x, y + height / 2, z), tint);
    const { plain } = this;
    // A roof with an edge, which also hides the windows on top of the box.
    plain.box([width + 0.5, 0.7, depth + 0.5], [x, y + height, z], ROOF);
    if (style === 'sash') {
      plain.box([width + 0.3, 0.35, depth + 0.3], [x, y + STOREY, z], 0xb7ab98);
    } else {
      const room = [0.45 * width, 2.6, 0.5 * depth] as const;
      plain.box(room, [x + 0.12 * width, y + height + 0.7, z], PLANT_ROOM);
    }
  }

  meshes(surfaces: Surfaces): Object3D[] {
    const styles = Object.keys(this.walls) as Style[];
    return [
      ...styles.flatMap((style) => this.walls[style].meshes(surfaces(style))),
      ...this.plain.meshes(surfaces('plain')),
    ];
  }

  /** On the land of a bank, whose edge the shadows do not cross. */
  shadows({ side, top }: Bank, rim: (z: number) => number, surfaces: Surfaces): Object3D[] {
    const all = new Batch();
    for (const batch of [...Object.values(this.walls), this.plain]) all.addAll(batch);
    return all.shadows(top, surfaces('shadeOnStone'), limitTo(side, rim));
  }
}

interface Row {
  /** Where the row begins, and which way it goes from there. */
  readonly from: number;
  readonly side: -1 | 1;
  readonly length: number;
  readonly y: number;
  readonly z: number;
  /** From the lowest to the highest, in storeys. */
  readonly storeys: readonly [number, number];
  readonly styles: readonly Style[];
}

/** Buildings side by side, with an open space now and then. */
export function row(city: City, next: () => number, options: Row): void {
  const { from, side, length, y, z, storeys, styles } = options;
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T;
  let at = 0;
  while (at < length) {
    const style = pick(styles);
    const bays = 4 + Math.floor(5 * next());
    const width = bays * BAY;
    city.add({
      x: from + side * (at + width / 2),
      y,
      z: z - 2 * next(),
      bays,
      deep: 4 + Math.floor(2 * next()),
      storeys: Math.round(storeys[0] + (storeys[1] - storeys[0]) * next() ** 1.6),
      style,
      tint: pick(TINTS[style]),
    });
    at += width + (next() < 0.3 ? 11 : 0.6);
  }
}

/** Towers far behind, close together in the middle and lower to the sides. */
export function skyline(
  city: City,
  next: () => number,
  { x, y, z, count, tallest }: { x: number; y: number; z: number; count: number; tallest: number },
): void {
  for (let i = 0; i < count; i++) {
    const out = (2 * ((i + 0.5) / count) - 1) * 1.15;
    const share = Math.exp(-3 * out * out) * (0.55 + 0.45 * next());
    const style: Style = next() < 0.6 ? 'curtain' : 'ribbon';
    const bays = 6 + Math.floor(5 * next());
    const tower = {
      x: x + 330 * out,
      y,
      z: z - 130 * next(),
      style,
      tint: TINTS[style][Math.floor(next() * TINTS[style].length)] ?? 0xffffff,
    };
    const storeys = 6 + Math.round((tallest - 6) * share);
    city.add({ ...tower, bays, deep: bays, storeys });
    // Some get narrower towards the top.
    if (next() < 0.45) {
      const above = tower.y + storeys * STOREY;
      const upper = Math.round(0.28 * storeys);
      city.add({ ...tower, y: above, bays: bays - 3, deep: bays - 3, storeys: upper });
    }
  }
}
