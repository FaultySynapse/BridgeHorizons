import type { Thing } from './buried';
import { type Point, rectangle } from './sculpt';

const DARK = 0x2a241d;
const RUST = 0x9a5836;
const GOLD = 0xe0b040;
const WOOD = 0x7d5230;

/** It broke where the ground is cut, and nobody has turned it off yet. */
export const WATER_MAIN: Thing = {
  width: 3,
  height: 2.2,
  draw: (model) => {
    // Gravel that it lies in.
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.4;
      const away = 0.95 + 0.4 * ((i * 0.71) % 1);
      const size = 0.24 + 0.16 * ((i * 0.37) % 1);
      model.ball([away * 1.15 * Math.cos(angle), away * Math.sin(angle), 0], [size, 0.8 * size, 0.24], i % 2 ? 0x9b948a : 0x857d72); // biome-ignore format: a stone
    }
    model.pipe([0, 0, 0.5], 1.5, 0.12, 0x4d6f8a, 0x9fc6d6);
    model.pipe([0, 0, 0.22], 1.8, 0.1, 0x3f5d75, 0x3f5d75);
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * (i + 0.5)) / 4;
      model.ball(
        [0.83 * Math.cos(angle), 0.83 * Math.sin(angle), 0.24],
        [0.12, 0.12, 0.12],
        0xb9bdbf,
      );
    }
    model.spill([0, 0, 0.42], 1.2, 9);
  },
};

/** Ducts with cables, cut through, some of them pulled out a little. */
export const CABLES: Thing = {
  width: 3.4,
  height: 1.7,
  draw: (model) => {
    model.box([0, 0.72, -0.05], [3.3, 0.12, 0.5], 0xd9a03a);
    const colours = [
      0xb5382c, 0x2f2f33, 0x3f6d92, 0xd98a2b, 0x2f2f33, 0x5f8a3a, 0xb5382c, 0x2f2f33,
    ];
    for (const [i, colour] of colours.entries()) {
      const [x, y] = [-1.2 + 0.8 * (i % 4), i < 4 ? 0.3 : -0.42];
      model.pipe([x, y, 0.12], 0.66, 0.07, 0x9a9890, 0x3a3835);
      const [out, hang] = [0.45 + 0.35 * ((i * 0.618) % 1), i % 3 === 0 ? 0.55 : 0.12];
      const way: Point[] = [[x, y, -0.1], [x, y, 0.25], [x + 0.05, y - 0.3 * hang, out], [x + 0.08, y - hang, out + 0.1]]; // biome-ignore format: a line
      model.curve(way, 0.3, colour);
      // Bare copper at the end.
      const [ex, ey, ez] = way[3] ?? [0, 0, 0];
      model.rod([[ex, ey, ez], [ex + 0.02, ey - 0.12, ez + 0.1]], 0.16, 0xc9803f); // biome-ignore format: a wire
    }
  },
};

/** With all that people keep in one. */
export const BASEMENT: Thing = {
  width: 8.6,
  height: 4,
  draw: (model) => {
    model.cave(rectangle([0, 0], 8, 3.2), 3, 0xb9ae98, 0x9d9484);
    // Concrete around it.
    for (const y of [-1.75, 1.75]) model.box([0, y, -0.1], [8.6, 0.32, 0.5], 0x9a9890);
    for (const x of [-4.15, 4.15]) model.box([x, 0, -0.1], [0.3, 3.4, 0.5], 0x9a9890);
    // A washing machine that is on.
    model.box([-3.1, -0.95, -1.4], [1.2, 1.3, 1.1], 0xe9ebec).ball([-3.1, -0.98, -0.85], [0.8, 0.8, 0.14], 0x9a9ea2); // biome-ignore format: a machine
    model.ball([-3.1, -0.98, -0.8], [0.6, 0.6, 0.14], 0x4f7a9b).box([-3.1, -0.42, -0.84], [1, 0.16, 0.04], 0x5b6b78); // biome-ignore format: a door
    // Shelves with jars.
    for (const y of [-1.1, -0.2, 0.7]) model.box([-1.1, y, -2.4], [2.1, 0.1, 0.9], WOOD);
    for (const x of [-2.1, -0.1]) model.box([x, -0.3, -2.4], [0.1, 2.6, 0.9], WOOD);
    for (let i = 0; i < 9; i++) {
      const colour = [0xb5382c, 0x5f8a3a, 0xe0b040, 0xb06f35][(i * 3) % 4] ?? 0;
      model.ball([-1.8 + 0.7 * (i % 3), -0.82 + 0.9 * Math.floor(i / 3), -2.1], [0.4, 0.5, 0.4], colour); // biome-ignore format: a jar
    }
    // The stairs.
    for (let i = 0; i < 7; i++) model.box([1.6 + 0.36 * i, -1.35 + 0.42 * i, -2.3], [0.42, 0.14, 1.1], WOOD); // biome-ignore format: a step
    // An armchair and a lamp, for some peace.
    model
      .box([1.3, -1.1, -1], [1.3, 0.7, 1], 0x7a4f86)
      .box([1.3, -0.5, -1.45], [1.3, 1, 0.3], 0x7a4f86);
    for (const x of [0.62, 1.98]) model.box([x, -0.85, -1], [0.26, 0.9, 1], 0x68427a);
    model.rod([[0.1, 1.6, -1], [0.1, 0.95, -1]], 0.05, DARK).ball([0.1, 0.8, -1], [0.4, 0.42, 0.4], 0xfff0b8); // biome-ignore format: a lamp
    model.box([3.2, -1.25, -0.9], [0.9, 0.7, 0.8], 0xb08a58).box([3.1, -0.65, -0.95], [0.7, 0.5, 0.6], 0xa07c4c, 0.1); // biome-ignore format: boxes
  },
};

/** Large stones, and roots of what grows above. */
export const ROOTS: Thing = {
  width: 4.6,
  height: 2.6,
  draw: (model) => {
    const roots: Point[][] = [
      [[-0.6, 1.9, 0], [-1, 0.8, 0.2], [-1.9, 0.1, 0.1], [-2.2, -0.9, 0.05]],
      [[-0.3, 1.9, 0], [-0.2, 0.6, 0.3], [-0.6, -0.4, 0.15], [-0.4, -1.3, 0.02]],
      [[0, 1.9, 0], [0.6, 0.9, 0.2], [1.5, 0.6, 0.15], [2.2, -0.3, 0.03]],
      [[-1, 0.8, 0.2], [-0.9, 0.2, 0.2], [-1.3, -0.5, 0.04]],
      [[0.6, 0.9, 0.2], [0.7, 0.2, 0.2], [1.1, -0.6, 0.02]],
    ]; // biome-ignore format: lines
    for (const [i, root] of roots.entries()) model.curve(root, i < 3 ? 0.34 : 0.17, 0x5b4431, 0.05);
    model
      .ball([1.6, -0.9, -0.1], [1.4, 0.9, 1], 0x857d72, 0.2)
      .ball([-1.4, -1.2, -0.1], [0.8, 0.55, 0.7], 0x9b948a);
  },
};

/** Shells from when all this was sea. */
export const FOSSILS: Thing = {
  width: 4.4,
  height: 2.4,
  draw: (model) => {
    const shell = (x: number, y: number, size: number, turn: number) => {
      const way = Array.from({ length: 30 }, (_, i): Point => {
        const angle = turn + 0.42 * i;
        const away = size * (0.06 + 0.032 * i);
        return [x + away * Math.cos(angle), y + away * Math.sin(angle), 0.02];
      });
      model.rod(way, 0.08 * size, 0xd8c6a4, 0.44 * size);
    };
    shell(-1.1, 0.1, 0.95, 0);
    shell(1, 0.55, 0.55, 2);
    shell(1.4, -0.7, 0.4, 4);
  },
};

export const AMPHORA: Thing = {
  width: 2.4,
  height: 3.2,
  draw: (model) => {
    const clay = 0xb9683e;
    const profile = [[-1.5, 0.3], [-1.1, 0.75], [-0.6, 1.3], [0, 1.7], [0.45, 1.75], [0.8, 1.2], [1.05, 0.62], [1.4, 0.56]] as const; // biome-ignore format: a side
    model.turned([0, 0, -0.1], profile, clay);
    model
      .ball([0, 1.52, -0.1], [0.85, 0.2, 0.85], 0x9c5432)
      .ball([0, 1.6, -0.1], [0.5, 0.12, 0.5], DARK);
    model.ball([0, 0.22, -0.1], [1.82, 0.2, 1.82], DARK);
    for (const side of [-1, 1]) {
      model.curve([[0.3 * side, 1.2, 0], [0.95 * side, 1.15, 0.05], [0.88 * side, 0.55, 0.05]], 0.18, 0x9c5432); // biome-ignore format: a handle
    }
    for (let i = -2; i <= 2; i++)
      model.box([0.3 * i, -0.1, 0.72 - 0.06 * i * i], [0.16, 0.22, 0.06], DARK);
  },
};

export const BICYCLE: Thing = {
  width: 3.6,
  height: 2.3,
  draw: (model) => {
    const z = 0.16;
    for (const x of [-1.1, 1.1]) {
      const rim = Array.from({ length: 21 }, (_, i): Point => {
        const angle = (i * Math.PI) / 10;
        return [x + 0.62 * Math.cos(angle), -0.45 + 0.62 * Math.sin(angle), z];
      });
      for (let i = 0; i < 5; i++) model.rod([rim[2 * i] ?? [0, 0, 0], rim[2 * i + 10] ?? [0, 0, 0]], 0.03, 0xa9a59b); // biome-ignore format: a spoke
      model.rod(rim, 0.12, DARK);
    }
    model.rod([[-1.1, -0.45, z], [-0.5, 0.45, z], [0.75, 0.45, z], [-0.1, -0.45, z], [-1.1, -0.45, z]], 0.11, RUST); // biome-ignore format: a frame
    model.rod([[-0.1, -0.45, z], [-0.6, 0.75, z]], 0.1, RUST).rod([[1.1, -0.45, z], [0.7, 0.85, z]], 0.1, RUST); // biome-ignore format: a frame
    model.rod([[0.72, 0.85, 0], [0.8, 0.95, 0.5]], 0.09, 0x85898c); // biome-ignore format: handlebars
    model
      .ball([-0.62, 0.8, z], [0.6, 0.16, 0.3], DARK)
      .ball([-0.1, -0.45, z + 0.06], [0.34, 0.34, 0.1], 0x85898c);
    model.box([0.95, 0.55, 0.3], [0.5, 0.4, 0.5], 0x9a7b4c);
  },
};

export const ANCHOR: Thing = {
  width: 3.2,
  height: 3.8,
  draw: (model) => {
    const iron = 0x3a4147;
    const ring = Array.from({ length: 13 }, (_, i): Point => {
      const angle = (i * Math.PI) / 6;
      return [0.3 * Math.cos(angle), 1.55 + 0.3 * Math.sin(angle), 0.15];
    });
    model.rod(ring, 0.13, iron).rod([[0, 1.2, 0.15], [0, -1.6, 0.15]], 0.3, iron, 0.38); // biome-ignore format: a shank
    model.rod([[-0.9, 0.8, 0.15], [0.9, 0.8, 0.15]], 0.24, iron); // biome-ignore format: a stock
    model.curve([[-1.4, -0.4, 0.15], [-1, -1.3, 0.15], [0, -1.7, 0.15], [1, -1.3, 0.15], [1.4, -0.4, 0.15]], 0.3, iron); // biome-ignore format: arms
    for (const side of [-1, 1]) {
      const fluke = [
        [1.62 * side, 0.05],
        [1.65 * side, -0.8],
        [0.85 * side, -0.55],
      ] as const;
      model.plate(side > 0 ? [...fluke].reverse() : fluke, [-0.1, 0.4], iron);
    }
    // A bit of its chain.
    for (let i = 0; i < 6; i++) model.ball([0.35 + 0.28 * i, 1.75 - 0.05 * i * i, 0.12], [0.36, i % 2 ? 0.12 : 0.24, i % 2 ? 0.24 : 0.12], RUST, -0.2 * i); // biome-ignore format: a link
  },
};

export const MINE_CART: Thing = {
  width: 4.6,
  height: 3,
  draw: (model) => {
    model.cave([[-2.1, -1.5], [2.1, -1.5], [1.9, 1.3], [-1.9, 1.3]], 2.2, 0x2a1f18, 0x4d3525); // biome-ignore format: a tunnel
    for (const side of [-1, 1]) model.rod([[2.1 * side, -1.5, 0], [1.95 * side, 1.35, 0]], 0.34, WOOD); // biome-ignore format: a post
    model.box([0, 1.42, 0], [4.6, 0.36, 0.5], WOOD);
    for (const x of [-0.75, 0.75]) model.box([x, -1.42, -0.7], [0.12, 0.12, 2.6], 0x9a9ea2);
    for (let i = 0; i < 4; i++) model.box([0, -1.48, 0.1 - 0.6 * i], [2.2, 0.1, 0.24], 0x5b4128);
    model.plate([[-0.85, -0.95], [0.85, -0.95], [1.2, 0.2], [-1.2, 0.2]], [-1.3, 0.3], 0x676d72); // biome-ignore format: a cart
    model.box([0, 0.2, -0.5], [2.5, 0.14, 1.7], 0x4b5054);
    for (let i = 0; i < 12; i++) model.ball([-0.85 + 0.34 * (i % 6), 0.36 + 0.14 * (i % 2), 0.05 - 0.5 * Math.floor(i / 6)], [0.5, 0.42, 0.46], i % 4 ? GOLD : 0x857d72); // biome-ignore format: gold
    for (const x of [-0.75, 0.75]) model.ball([x, -1.1, 0.28], [0.2, 0.55, 0.55], DARK);
    // A lantern that someone left on.
    model.rod([[-1.2, 1.2, -0.2], [-1.2, 0.95, -0.2]], 0.05, DARK).ball([-1.2, 0.8, -0.2], [0.26, 0.34, 0.26], 0xffe6a0); // biome-ignore format: a lantern
  },
};
