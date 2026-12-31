import { Matrix4, type Mesh } from 'three';
import { Pen, type Spot } from './pen';
import { BURIED_AT, DRAWN, FACE } from './section';
import { Batch } from './shapes';
import type { Place } from './template';

/**
 * Something odd to find in the ground, drawn around its middle. PLACEHOLDER (#257): which ones there
 * are and where, until v has seen them.
 */
export interface Thing {
  readonly width: number;
  readonly height: number;
  readonly draw: (pen: Pen) => void;
}

/** Where each lies. All stay clear of the ground that the player builds on, and of the gap. */
export interface Buried {
  /** Beside the ground on the left and on the right, from the top down. */
  readonly left: readonly Thing[];
  readonly right: readonly Thing[];
}

/** Metres between one and the next, and to the ground that is built on. */
const APART = 2.2;

/** Puts them into the cut face. They only are pictures on it, so they can hold nothing. */
export function bury(place: Place, { left, right }: Buried): Mesh[] {
  const { banks, room, surfaces } = place;
  const all = new Batch();
  const pile = (things: readonly Thing[], from: number, x: (thing: Thing) => number) => {
    let top = from;
    for (const thing of things) {
      const pen = new Pen();
      thing.draw(pen);
      const middle = top - thing.height / 2;
      pen.addTo(
        all,
        new Matrix4().makeTranslation(x(thing), middle, FACE * room.front + BURIED_AT),
      );
      top -= thing.height + APART;
    }
  };
  for (const { side, outer, top } of banks) {
    pile(side < 0 ? left : right, top - 1.6, (thing) => outer + side * (1 + thing.width / 2));
  }
  const meshes = all.meshes(surfaces('buried'));
  for (const mesh of meshes) mesh.renderOrder = DRAWN.buried;
  return meshes;
}

const BONE = 0xe3d9be;
const DARK = 0x2a241d;
const GOLD = 0xe0b040;
const RUST = 0x9a5836;
const SKIN = 0xe0b294;

const mirrored = (spots: readonly Spot[]): Spot[] => spots.map(([x, y]) => [-x, y]);

function skeleton(hat: boolean): Thing {
  const draw = (pen: Pen) => {
    // Tail, back and neck.
    const spine: Spot[] = [[-7, 0.6], [-5, 0.2], [-2.6, 0.7], [-0.4, 1], [1.8, 0.8], [3.2, 1.6], [4, 2.5]]; // biome-ignore format: a line
    pen.curve(spine, 0.3, BONE);
    for (let i = 0; i < 11; i++) pen.oval([-6.6 + 0.55 * i, 0.55 + 0.02 * i], 0.24, 0.62, BONE);
    // Ribs.
    for (let i = 0; i < 6; i++) {
      const x = 0.1 + 0.44 * i;
      const deep = 1.9 - 0.16 * Math.abs(i - 2);
      pen.curve([[x, 0.9], [x + 0.35, 0.1], [x + 0.1, 0.9 - deep]], 0.15, BONE); // biome-ignore format: a line
    }
    // Hips and legs, one further back.
    pen.oval([-1, 0.6], 1.7, 1, BONE, 0.4);
    pen.line([[-0.8, 0.5], [0.3, -1.1], [-0.5, -2.4], [0.5, -2.9]], 0.28, BONE); // biome-ignore format: a line
    pen.line([[-1.2, 0.4], [-1.6, -1.2], [-2.5, -2.3], [-1.6, -2.9]], 0.26, 0xcabfa2); // biome-ignore format: a line
    // The arms, as short as they were.
    pen.line([[2.6, 0.3], [3.1, -0.2], [3.5, 0.1]], 0.14, BONE); // biome-ignore format: a line
    // The head.
    pen.area([[3.6, 2.3], [3.7, 3.4], [4.7, 3.7], [6.6, 3], [6.7, 2.4], [4.8, 2.3]], BONE); // biome-ignore format: a skull
    pen.area([[3.9, 2.1], [4.7, 1.5], [6.3, 1.5], [6.4, 1.8], [4.8, 1.95]], BONE); // biome-ignore format: a jaw
    for (let i = 0; i < 6; i++) {
      const x = 4.9 + 0.3 * i;
      pen.area([[x, 2.35], [x + 0.2, 2.35], [x + 0.1, 2]], 0xf4efdf); // biome-ignore format: a tooth
    }
    pen.oval([4.5, 3.1], 0.55, 0.5, DARK);
    if (!hat) return;
    pen.oval([4.6, 3.75], 2.7, 0.35, 0x6e4526);
    pen.blob([[3.9, 3.8], [4.1, 4.7], [4.6, 4.5], [5.1, 4.7], [5.3, 3.8]], 0x7c4f2c); // biome-ignore format: a hat
    pen.box([3.95, 3.85], 1.3, 0.2, 0xb5382c);
  };
  return { width: 14.2, height: hat ? 9 : 7.4, draw };
}

export const DINOSAUR = skeleton(false);
export const COWBOY_DINOSAUR = skeleton(true);

export const CHEST: Thing = {
  width: 2.8,
  height: 2.4,
  draw: (pen) => {
    pen.blob([[-1.2, 0.6], [-1.3, 1.1], [0, 1.2], [1.3, 1.1], [1.2, 0.6]], 0x6b4426); // biome-ignore format: a lid
    pen.box([-1.2, 0.1], 2.4, 0.55, DARK);
    for (let i = 0; i < 9; i++) pen.oval([-1 + 0.25 * i, 0.18 + 0.14 * (i % 3)], 0.4, 0.4, GOLD);
    pen.box([-1.25, -1.2], 2.5, 1.4, 0x7d5230);
    for (const x of [-1.25, -0.15, 0.95]) pen.box([x, -1.2], 0.3, 1.4, 0x3f3a36);
    pen.box([-0.2, -0.4], 0.4, 0.4, GOLD);
  },
};

/** A rabbit that reads in bed. */
export const BURROW: Thing = {
  width: 6.4,
  height: 4.4,
  draw: (pen) => {
    pen.curve([[-1.8, 0], [-2.6, 1.1], [-2.3, 2.1]], 0.9, 0x3b2f24); // biome-ignore format: a tunnel
    pen.oval([0.2, -0.5], 5.8, 3.2, 0x3b2f24);
    pen.oval([0.2, -0.4], 5.4, 2.8, 0x6d5238);
    // A lamp, and its light.
    pen.line([[0.2, 1], [0.2, 0.6]], 0.06, DARK); // biome-ignore format: a line
    pen.oval([0.2, 0.3], 1.5, 1.2, 0x9c7a48).oval([0.2, 0.45], 0.4, 0.35, 0xffe6a0);
    // The bed.
    pen.box([-1.5, -1.6], 3.4, 0.4, 0x8a5d38).box([-1.7, -1.7], 0.25, 1.3, 0x74492a);
    pen.oval([-1, -1], 1, 0.5, 0xf2efe6);
    pen.oval([-0.9, 0], 0.28, 1.1, 0xb9a995, 0.25).oval([-0.6, 0], 0.28, 1.1, 0xcdbfad, -0.15);
    pen.oval([-0.75, -0.7], 0.85, 0.75, 0xcdbfad).oval([-0.55, -0.65], 0.12, 0.14, DARK);
    pen.blob([[-0.6, -1.3], [-0.3, -0.8], [0.9, -0.7], [1.8, -0.9], [1.9, -1.4]], 0x4f7a9b); // biome-ignore format: a blanket
    pen.area([[-0.1, -0.7], [0.35, -0.55], [0.35, -0.05], [-0.1, -0.2]], 0xb5382c); // biome-ignore format: a book
    // Something for later.
    pen.area([[2.1, -1.3], [2.5, -0.5], [2.7, -0.6]], 0xe07b2a); // biome-ignore format: a carrot
    pen.line([[2.6, -0.5], [2.75, -0.2]], 0.12, 0x5f8a3a); // biome-ignore format: a line
  },
};

export const GNOME: Thing = {
  width: 1.7,
  height: 3,
  draw: (pen) => {
    for (const side of [-1, 1]) pen.oval([0.32 * side, -1.35], 0.7, 0.35, DARK);
    pen.blob([[-0.65, -1.2], [-0.6, -0.2], [0, 0.2], [0.6, -0.2], [0.65, -1.2]], 0x3f6d92); // biome-ignore format: a coat
    pen.box([-0.65, -0.95], 1.3, 0.18, DARK).box([-0.12, -0.98], 0.24, 0.24, GOLD);
    pen.oval([0, 0.25], 0.85, 0.8, SKIN);
    pen.blob([[-0.5, 0.2], [-0.35, -0.5], [0, -0.85], [0.35, -0.5], [0.5, 0.2], [0, 0]], 0xf0ede4); // biome-ignore format: a beard
    pen.oval([0, 0.2], 0.24, 0.2, 0xd08a70);
    for (const side of [-1, 1]) pen.oval([0.2 * side, 0.38], 0.09, 0.11, DARK);
    pen.area([[-0.5, 0.45], [0.5, 0.45], [0.15, 1.45]], 0xb5382c); // biome-ignore format: a hat
  },
};

/** One of the passengers is a mole. */
export const METRO: Thing = {
  width: 17,
  height: 5.2,
  draw: (pen) => {
    pen.box([-8.5, -2.6], 17, 5.2, 0x8b8a84).box([-8.5, -2.1], 17, 4.3, 0x26282b);
    pen.box([-8.5, -2.1], 17, 0.25, 0x5b5a56);
    for (let x = -7.6; x < 8; x += 3) pen.box([x, 1.95], 1, 0.14, 0xffe6a0);
    pen.box([-6.9, -1.5], 13.8, 3, 0xd7dadb).box([-6.9, -1], 13.8, 0.35, 0xb5382c);
    for (const x of [-5.4, -3.6, 3.6, 5.4]) pen.oval([x, -1.55], 0.75, 0.75, 0x3a3d40);
    for (const [i, x] of [-6.4, -3.8, -1.2, 1.4, 4].entries()) {
      pen.box([x, -0.2], 2.2, 1.3, 0xf6e3a8);
      const isMole = i === 3;
      pen.oval([x + 1.1, 0.2], isMole ? 0.85 : 0.55, 0.65, isMole ? 0x4a423c : 0x5b6b78);
      pen.box([x + 0.65, -0.2], 0.9, 0.25, isMole ? 0x4a423c : 0x5b6b78);
      if (!isMole) continue;
      pen.oval([x + 1.6, 0.2], 0.24, 0.2, 0xe09a90).oval([x + 1.25, 0.32], 0.09, 0.09, 0xffffff);
      pen.box([x + 0.65, 0.48], 0.9, 0.1, DARK).box([x + 0.8, 0.5], 0.6, 0.42, DARK);
    }
  },
};

export const AMPHORA: Thing = {
  width: 2.4,
  height: 3.2,
  draw: (pen) => {
    const side: Spot[] = [[0.35, 1.5], [0.3, 0.9], [0.95, 0.4], [0.75, -0.7], [0.2, -1.5]]; // biome-ignore format: a side
    for (const way of [side, mirrored(side)]) {
      const [x] = way[0] ?? [0];
      pen.curve([[x, 1.2], [2.9 * x, 1], [2.4 * x, 0.35]], 0.16, 0x9c5432); // biome-ignore format: a handle
    }
    pen.area([...side, ...mirrored(side).reverse()], 0xb9683e);
    pen.box([-0.5, 1.4], 1, 0.2, 0x9c5432).box([-0.85, 0], 1.7, 0.16, DARK);
    for (let i = 0; i < 5; i++) pen.box([-0.7 + 0.3 * i, -0.35], 0.16, 0.22, DARK);
  },
};

export const BICYCLE: Thing = {
  width: 3.6,
  height: 2.3,
  draw: (pen) => {
    for (const x of [-1.1, 1.1]) {
      const rim: Spot[] = Array.from({ length: 21 }, (_, i) => {
        const angle = (i * Math.PI) / 10;
        return [x + 0.62 * Math.cos(angle), -0.45 + 0.62 * Math.sin(angle)];
      });
      for (let i = 0; i < 5; i++) pen.line([rim[2 * i] ?? [0, 0], rim[2 * i + 10] ?? [0, 0]], 0.03, 0xa9a59b); // biome-ignore format: a spoke
      pen.line(rim, 0.12, DARK);
    }
    pen.line([[-1.1, -0.45], [-0.5, 0.45], [0.75, 0.45], [-0.1, -0.45], [-1.1, -0.45]], 0.11, RUST); // biome-ignore format: a frame
    pen.line([[-0.1, -0.45], [-0.6, 0.75]], 0.1, RUST).line([[1.1, -0.45], [0.7, 0.85], [1.05, 0.95]], 0.1, RUST); // biome-ignore format: a frame
    pen.line([[-0.85, 0.78], [-0.4, 0.78]], 0.17, DARK).oval([-0.1, -0.45], 0.32, 0.32, DARK); // biome-ignore format: a saddle
  },
};

/** A mole at work, with a helmet and a lamp. */
export const MOLE: Thing = {
  width: 6,
  height: 3,
  draw: (pen) => {
    pen.curve([[-2.9, 0.5], [-1, -0.2], [1.4, -0.1]], 2, 0x33291f); // biome-ignore format: a tunnel
    pen.area([[1.4, 0.45], [2.9, 1], [2.9, -0.9]], 0x8f7a45); // biome-ignore format: light
    pen.blob([[-1, -0.9], [-0.9, 0.2], [0.2, 0.5], [1, 0.2], [1.4, -0.2], [0.8, -0.9]], 0x57493f); // biome-ignore format: a body
    pen.oval([1.4, -0.15], 0.3, 0.26, 0xe09a90).oval([0.8, 0.15], 0.1, 0.1, 0xffffff);
    pen.blob([[0.1, 0.42], [0.3, 0.9], [0.9, 0.85], [1.15, 0.35]], 0xe8b93a); // biome-ignore format: a helmet
    pen.oval([1.1, 0.55], 0.26, 0.26, 0xfff2c0);
    pen.line([[0.3, -0.6], [1.7, -0.75]], 0.12, 0x8a5d38); // biome-ignore format: a handle
    pen.curve([[1.5, -0.2], [1.8, -0.75], [1.6, -1.3]], 0.14, 0xa9adb0); // biome-ignore format: a pick
    for (const x of [-0.6, 0.4]) pen.oval([x, -0.95], 0.5, 0.25, 0xe09a90);
  },
};

export const PHONE_BOX: Thing = {
  width: 1.6,
  height: 3.4,
  draw: (pen) => {
    pen.box([-0.75, -1.7], 1.5, 3.1, 0xb5382c).oval([0, 1.4], 1.5, 0.55, 0xb5382c);
    pen.box([-0.6, 1.02], 1.2, 0.26, 0xf0ede4);
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i < 3; i++)
        pen.box([-0.52 + 0.36 * i, -1.2 + 0.43 * row], 0.3, 0.35, 0x86a3ad);
    }
    // Someone has been waiting for a while.
    pen.oval([0.05, 0.1], 0.5, 0.52, BONE).box([-0.08, -0.32], 0.26, 0.2, BONE);
    for (const x of [-0.05, 0.16]) pen.oval([x, 0.1], 0.12, 0.14, DARK);
    pen.line([[0.05, -0.3], [0.05, -1.1]], 0.1, BONE).line([[0.38, 0.3], [0.38, -0.15]], 0.13, DARK); // biome-ignore format: a line
  },
};

/** With the flag of a pirate, and holes where it met the rocks. */
export const SHIPWRECK: Thing = {
  width: 15,
  height: 11,
  draw: (pen) => {
    for (const [x, top] of [
      [-3, 4.2],
      [1.4, 5],
      [4.6, 3],
    ] as const) {
      // biome-ignore format: masts
      pen.line([[x, -1.5], [x + 0.5, top]], 0.26, 0x5f4128); // biome-ignore format: a mast
      const [low, high] = [-0.4, top - 0.8];
      pen.line([[x - 1.6, high], [x + 2.2, high + 0.2]], 0.16, 0x5f4128); // biome-ignore format: a yard
      pen.area([[x - 1.4, high], [x + 2, high + 0.2], [x + 1.6, low + 0.6], [x + 0.9, low + 1.2], [x + 0.4, low], [x - 0.4, low + 0.8], [x - 1.2, low + 0.2]], 0xc9c0a6); // biome-ignore format: a sail
    }
    pen.area([[1.95, 5.2], [4, 5.1], [3.7, 4.5], [4, 3.9], [1.9, 4]], DARK); // biome-ignore format: a flag
    pen.oval([2.8, 4.65], 0.55, 0.5, BONE).box([2.65, 4.25], 0.3, 0.2, BONE);
    for (const x of [2.68, 2.92]) pen.oval([x, 4.65], 0.13, 0.14, DARK);
    pen.line([[5.8, -0.4], [7.4, 0.9]], 0.24, 0x5f4128); // biome-ignore format: a bowsprit
    pen.area([[-6.9, 1], [-4.3, 0.8], [-4, -0.8], [4.2, -0.9], [6.2, 0], [5.2, -2.6], [3.6, -4.2], [-4.6, -4.4], [-6.3, -2.6]], 0x74502f); // biome-ignore format: a hull
    for (const y of [-1.7, -2.5, -3.3]) pen.line([[-6, y], [5, y + 0.1]], 0.08, 0x4d3520); // biome-ignore format: a plank
    for (let i = 0; i < 5; i++) pen.box([-3.8 + 1.6 * i, -1.6], 0.6, 0.5, DARK);
    pen.blob([[1.6, -3.7], [2, -2.6], [3, -2.3], [3.6, -3], [2.9, -3.8]], DARK); // biome-ignore format: a hole
    pen.box([-6.3, -0.5], 1.4, 0.7, 0xe0b040);
  },
};

export const DUCK: Thing = {
  width: 2.8,
  height: 2.6,
  draw: (pen) => {
    pen.blob([[-1.3, 0.2], [-1, -0.9], [0, -1.2], [1, -0.9], [1.1, -0.1], [0.2, 0], [-0.6, -0.1]], 0xf2c53d); // biome-ignore format: a body
    pen.oval([0.5, 0.45], 1.35, 1.3, 0xf2c53d);
    pen.area([[1.05, 0.55], [1.4, 0.4], [1.1, 0.15], [0.9, 0.3]], 0xe07b2a); // biome-ignore format: a beak
    pen.oval([0.7, 0.7], 0.18, 0.22, DARK).oval([-0.2, -0.45], 0.95, 0.5, 0xd9a92c, 0.3);
  },
};

export const ANCHOR: Thing = {
  width: 3.2,
  height: 3.8,
  draw: (pen) => {
    const iron = 0x23282c;
    pen.oval([0, 1.5], 0.75, 0.75, iron).oval([0, 1.5], 0.4, 0.4, 0x8a8576);
    pen.line([[0, 1.1], [0, -1.6]], 0.28, iron).line([[-0.8, 0.7], [0.8, 0.7]], 0.24, iron); // biome-ignore format: a shank
    pen.curve([[-1.4, -0.4], [-1, -1.3], [0, -1.7], [1, -1.3], [1.4, -0.4]], 0.28, iron); // biome-ignore format: arms
    for (const side of [-1, 1]) {
      pen.area([[1.55 * side, -0.05], [1.65 * side, -0.8], [0.95 * side, -0.6]], iron); // biome-ignore format: a fluke
    }
  },
};

/** Its pilot has given up on being found. */
export const SAUCER: Thing = {
  width: 9.4,
  height: 4.6,
  draw: (pen) => {
    pen.oval([0, 0.6], 3.6, 3.2, 0x9cc4c8).oval([-0.6, 1.4], 0.9, 0.5, 0xd5e8ea, 0.5);
    pen.box([-0.45, 0], 0.9, 0.7, 0x6c9a4c).oval([0, 0.95], 1.15, 1, 0x86b85e);
    for (const side of [-1, 1]) pen.oval([0.26 * side, 0.95], 0.3, 0.42, DARK, 0.4 * side);
    pen.line([[-0.45, 0.35], [-0.6, 0.65], [-0.35, 0.72]], 0.13, 0x86b85e); // biome-ignore format: an arm
    pen.oval([0, -0.4], 9.2, 2, 0x8b949b).oval([0, -0.15], 8.4, 1.2, 0xaab3b9);
    pen.oval([0, -1.1], 4.2, 1, 0x6b747b);
    for (let i = -3; i <= 3; i++) {
      pen.oval([1.2 * i, -0.45 + 0.03 * i * i], 0.45, 0.35, i % 2 ? 0xe0503c : 0xf6d860);
    }
  },
};

export const MINE_CART: Thing = {
  width: 4.6,
  height: 3,
  draw: (pen) => {
    pen.box([-2.3, -1.5], 4.6, 2.9, 0x33261d);
    for (const x of [-2.2, 1.9]) pen.box([x, -1.5], 0.3, 2.9, 0x7d5230);
    pen.box([-2.3, 1.2], 4.6, 0.3, 0x7d5230).box([-2.3, -1.4], 4.6, 0.12, 0x9a9ea2);
    for (let i = 0; i < 7; i++) pen.oval([-0.9 + 0.3 * i, 0.3 + 0.2 * (i % 2)], 0.6, 0.5, GOLD);
    pen.area([[-1.4, 0.35], [1.4, 0.35], [1, -0.9], [-1, -0.9]], 0x676d72); // biome-ignore format: a cart
    pen.box([-1.45, 0.25], 2.9, 0.16, 0x4b5054);
    for (const x of [-0.65, 0.65])
      pen.oval([x, -1], 0.6, 0.6, DARK).oval([x, -1], 0.2, 0.2, 0x9a9ea2);
  },
};

/** This is where it went. */
export const LUGGAGE: Thing = {
  width: 12.4,
  height: 3,
  draw: (pen) => {
    pen.box([-6.2, -1.5], 12.4, 3, 0x33302c).box([-6, -1.1], 12, 0.35, DARK);
    for (let x = -5.7; x < 6; x += 0.95) pen.oval([x, -1.2], 0.35, 0.35, 0x85898c);
    const cases = [
      [-5.4, 1.5, 1.1, 0xb5382c],
      [-3.4, 1, 1.6, 0x3f6d92],
      [-1.9, 1.7, 0.95, 0x8a5d38],
      [0.6, 1.2, 1.5, 0x5f8a3a],
      [2.3, 1.6, 1.05, 0xe0b040],
      [4.4, 1.1, 1.3, 0x7a4f86],
    ] as const;
    for (const [x, width, height, colour] of cases) {
      const middle = x + width / 2;
      pen.line([[middle - 0.2, height - 0.7], [middle - 0.2, height - 0.5], [middle + 0.2, height - 0.5], [middle + 0.2, height - 0.7]], 0.09, 0xd5d4cd); // biome-ignore format: a handle
      pen.box([x, -0.75], width, height, colour).box([x + 0.15, -0.75], 0.12, height, 0xf0ede4);
      pen.box([x + width - 0.5, -0.4], 0.3, 0.4, 0xf0ede4);
    }
  },
};

/** A small old plane that took its landing too far. */
export const BIPLANE: Thing = {
  width: 7.4,
  height: 4,
  draw: (pen) => {
    const [red, dark] = [0xb5382c, 0x8f2b22];
    pen.area([[-3.6, 0.2], [-3.4, 1.4], [-2.9, 1.4], [-2.3, 0.4]], dark); // biome-ignore format: a fin
    pen.blob([[-3.5, 0.1], [-1, 0.5], [1.6, 0.6], [2.5, 0.2], [2.5, -0.5], [1.4, -0.8], [-1, -0.4]], red); // biome-ignore format: a body
    for (const x of [0, 1.5]) pen.line([[x, 1.6], [x + 0.2, -0.6]], 0.09, 0x5f4128); // biome-ignore format: a strut
    pen.box([-0.4, 1.5], 2.5, 0.22, dark).box([-0.3, -0.7], 2.4, 0.22, dark);
    // The pilot still wears a scarf.
    pen.oval([-0.75, 0.85], 0.55, 0.6, BONE).oval([-0.62, 0.9], 0.3, 0.2, DARK);
    pen.curve([[-0.9, 0.55], [-1.6, 0.75], [-2.2, 0.55]], 0.16, 0xf0ede4); // biome-ignore format: a scarf
    pen.oval([2.65, -0.15], 0.35, 0.5, GOLD).oval([2.75, 0.75], 0.2, 1.5, 0x7d5230);
    pen.line([[1.2, -0.8], [1.5, -1.5]], 0.12, 0x5f4128).oval([1.5, -1.5], 0.8, 0.8, DARK); // biome-ignore format: a wheel
  },
};
