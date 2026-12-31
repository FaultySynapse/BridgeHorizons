import type { Spot } from '../shapes';
import type { Thing } from './buried';
import { oval, type Point, rounded, type Sculpt } from './sculpt';

const BONE = 0xe3d9be;
const DARK = 0x2a241d;
const GOLD = 0xe0b040;
const SKIN = 0xe0b294;
const WOOD = 0x7d5230;
const RED = 0xb5382c;
const WHITE = 0xf0ede4;

function skeleton(hat: boolean): Thing {
  const draw = (model: Sculpt) => {
    // Tail, back and neck.
    const spine: Point[] = [[-7, 0.6, 0], [-5, 0.2, 0.1], [-2.6, 0.7, 0.15], [-0.4, 1, 0.15], [1.8, 0.8, 0.15], [3.2, 1.6, 0.15], [4, 2.5, 0.15]]; // biome-ignore format: a line
    model.curve(spine, 0.16, BONE, 0.34);
    for (let i = 0; i < 12; i++) {
      model.ball([-6.4 + 0.52 * i, 0.5 + 0.03 * i, 0.16], [0.26, 0.5, 0.34], BONE);
    }
    // Ribs, which stand out of the ground.
    for (let i = 0; i < 6; i++) {
      const x = 0.1 + 0.44 * i;
      const deep = 1.9 - 0.16 * Math.abs(i - 2);
      const rib: Point[] = [[x, 0.9, 0.1], [x + 0.3, 0.4, 0.5], [x + 0.35, -0.2, 0.5], [x + 0.1, 0.9 - deep, 0.1]]; // biome-ignore format: a line
      model.curve(rib, 0.17, BONE, 0.09);
    }
    // Hips and legs, one further back.
    model.ball([-1, 0.6, 0.05], [1.7, 1, 0.7], BONE, 0.4);
    const legs: Point[] = [[-0.8, 0.5, 0.3], [0.3, -1.1, 0.4], [-0.5, -2.4, 0.2], [0.5, -2.9, 0.3]]; // biome-ignore format: a line
    model.rod(legs, 0.36, BONE, 0.2);
    model.rod([[-1.2, 0.4, 0], [-1.6, -1.2, 0.05], [-2.5, -2.3, 0], [-1.6, -2.9, 0.05]], 0.3, 0xcabfa2, 0.2); // biome-ignore format: a line
    // The arms, as short as they were.
    model.rod([[2.6, 0.3, 0.3], [3.1, -0.2, 0.45], [3.5, 0.1, 0.5]], 0.15, BONE); // biome-ignore format: a line
    // The head.
    const skull: Spot[] = [[3.6, 2.4], [3.8, 3.4], [4.7, 3.65], [5.6, 3.3], [6.6, 3], [6.7, 2.45], [4.8, 2.35]]; // biome-ignore format: a skull
    model.smooth(skull, [-0.3, 0.45], BONE);
    model.plate([[3.9, 2.1], [4.7, 1.5], [6.3, 1.5], [6.4, 1.8], [4.8, 1.95]], [-0.2, 0.36], BONE); // biome-ignore format: a jaw
    for (let i = 0; i < 6; i++) {
      const x = 4.95 + 0.29 * i;
      model.plate([[x, 2.45], [x + 0.1, 2], [x + 0.2, 2.45]], [0.2, 0.42], 0xf4efdf); // biome-ignore format: a tooth
    }
    model.ball([4.55, 3.05, 0.42], [0.5, 0.45, 0.12], DARK);
    model.ball([6.3, 2.85, 0.42], [0.2, 0.14, 0.1], DARK);
    if (!hat) return;
    model.ball([4.6, 3.75, 0.1], [2.9, 0.28, 1.5], 0x6e4526);
    model.smooth([[3.9, 3.75], [4.05, 4.6], [4.6, 4.5], [5.15, 4.6], [5.3, 3.75]], [-0.4, 0.55], 0x7c4f2c); // biome-ignore format: a hat
    model.box([4.6, 3.95, 0.1], [1.36, 0.2, 1], RED);
  };
  return { width: 14.2, height: hat ? 9 : 7.4, draw };
}

export const DINOSAUR = skeleton(false);
export const COWBOY_DINOSAUR = skeleton(true);

export const CHEST: Thing = {
  width: 2.8,
  height: 2.4,
  draw: (model) => {
    const tilt = -0.08;
    model.box([0, -0.55, 0], [2.4, 1.2, 1.1], WOOD, tilt);
    for (const x of [-1.05, 0, 1.05]) model.box([x, -0.55 + tilt * x, 0.01], [0.24, 1.24, 1.16], 0x3f3a36, tilt); // biome-ignore format: a band
    model.box([0.02, -0.25, 0.6], [0.36, 0.4, 0.12], GOLD, tilt);
    for (let i = 0; i < 16; i++) {
      const [x, z] = [-0.95 + 0.27 * (i % 8), 0.05 + 0.32 * Math.floor(i / 8)];
      model.ball([x, 0.1 + 0.1 * ((i * 7) % 3) - 0.08 * x, z], [0.4, 0.34, 0.34], GOLD);
    }
    model.ball([-0.4, 0.3, 0.42], [0.22, 0.22, 0.22], RED).ball([0.6, 0.22, 0.45], [0.2, 0.2, 0.2], 0x3f8f7a); // biome-ignore format: jewels
    // The lid stands open behind it.
    model.smooth([[-1.25, 0.35], [-1.2, 1], [0, 1.2], [1.2, 0.85], [1.25, 0.2]], [-0.5, 0.14], 0x6b4426); // biome-ignore format: a lid
    model.box([0, 0.62, 0.17], [2.1, 0.12, 0.06], 0x3f3a36, tilt);
    for (const [x, y] of [[1.7, -1.1], [1.95, -0.9], [-1.6, -1.05]] as const) model.ball([x, y, 0.05], [0.26, 0.26, 0.14], GOLD); // biome-ignore format: lost coins
  },
};

/** A rabbit that reads in bed. */
export const BURROW: Thing = {
  width: 6.4,
  height: 4.4,
  draw: (model) => {
    const room: Spot[] = [[-2.7, 2.1], [-3, 1.1], [-2.7, -0.4], [-1.9, -1.75], [0.2, -2], [2.3, -1.8], [3.1, -0.6], [2.4, 0.7], [0.4, 1.1], [-1.4, 0.6], [-2, 1.3], [-1.9, 2.1]]; // biome-ignore format: a room
    model.cave(rounded(room), 1.7, 0x7a5c3f, 0x5f4630);
    // A lamp that hangs from above.
    model.rod([[0.7, 1, -0.7], [0.7, 0.45, -0.7]], 0.05, DARK); // biome-ignore format: a line
    model.ball([0.7, 0.3, -0.7], [0.55, 0.4, 0.55], 0xffe6a0);
    // The bed.
    model.box([0, -1.35, -0.7], [3.3, 0.3, 1.1], 0x8a5d38);
    model.box([-1.65, -1.05, -0.7], [0.2, 1.3, 1.2], 0x74492a);
    model.box([1.65, -1.25, -0.7], [0.18, 0.8, 1.2], 0x74492a);
    model.ball([-1.15, -1, -0.65], [0.9, 0.4, 0.9], 0xf2efe6);
    model.ball([0.45, -1.05, -0.65], [2.4, 0.75, 1.15], 0x4f7a9b);
    // The rabbit.
    model.ball([-0.75, -0.6, -0.6], [0.72, 0.68, 0.62], 0xcdbfad);
    model.ball([-0.95, 0.05, -0.65], [0.22, 0.95, 0.16], 0xb9a995, 0.25);
    model.ball([-0.62, 0.08, -0.55], [0.22, 0.95, 0.16], 0xcdbfad, -0.12);
    model.ball([-0.42, -0.62, -0.42], [0.2, 0.15, 0.2], 0xe9b9ae);
    for (const x of [-0.72, -0.46]) model.ball([x, -0.48, -0.32], [0.09, 0.12, 0.07], DARK);
    model.box([0.1, -0.45, -0.4], [0.5, 0.62, 0.08], RED, 0.2);
    model.ball([-0.12, -0.6, -0.34], [0.2, 0.2, 0.2], 0xcdbfad);
    // Something for later.
    model.rod([[2.3, -1.4, -0.4], [2.45, -0.8, -0.5]], 0.07, 0xe07b2a, 0.24); // biome-ignore format: a carrot
    model.rod([[2.45, -0.75, -0.5], [2.6, -0.4, -0.5]], 0.1, 0x5f8a3a, 0.04); // biome-ignore format: a line
  },
};

export const GNOME: Thing = {
  width: 1.7,
  height: 3,
  draw: (model) => {
    for (const side of [-1, 1]) model.ball([0.32 * side, -1.35, 0.3], [0.6, 0.35, 0.8], DARK);
    model.ball([0, -0.6, 0.1], [1.35, 1.5, 1.05], 0x3f6d92);
    model
      .ball([0, -0.88, 0.12], [1.36, 0.2, 1.08], DARK)
      .box([0, -0.88, 0.65], [0.26, 0.24, 0.1], GOLD);
    for (const side of [-1, 1]) {
      model.rod([[0.5 * side, -0.2, 0.2], [0.68 * side, -0.75, 0.4]], 0.3, 0x37607f, 0.24); // biome-ignore format: an arm
      model.ball([0.68 * side, -0.85, 0.44], [0.26, 0.26, 0.26], SKIN);
    }
    model.ball([0, 0.25, 0.15], [0.85, 0.8, 0.8], SKIN);
    model.ball([0, -0.2, 0.36], [0.8, 0.95, 0.5], WHITE);
    model.ball([0, 0.22, 0.58], [0.24, 0.22, 0.22], 0xd08a70);
    for (const side of [-1, 1]) model.ball([0.18 * side, 0.4, 0.5], [0.1, 0.13, 0.1], DARK);
    model.rod([[0, 0.62, 0.12], [0.08, 1.6, 0.05]], 0.92, RED, 0.08); // biome-ignore format: a hat
  },
};

/** A mole at work, with a helmet and a lamp. */
export const MOLE: Thing = {
  width: 6,
  height: 3,
  draw: (model) => {
    const tunnel: Spot[] = [[-3, 1.2], [-1.6, 0.9], [0.4, 1], [2, 0.9], [2.6, 0], [2, -1.1], [0, -1.25], [-1.6, -0.9], [-3, -0.4]]; // biome-ignore format: a tunnel
    model.cave(rounded(tunnel), 1.5, 0x4d3c2c, 0x3f3124);
    model.ball([-0.1, -0.45, -0.5], [2.1, 1.25, 1.1], 0x57493f);
    model.ball([0.85, -0.05, -0.4], [0.95, 0.85, 0.85], 0x62534a);
    model.ball([1.34, -0.15, -0.3], [0.3, 0.26, 0.3], 0xe09a90);
    model.ball([1, 0.12, 0], [0.12, 0.14, 0.1], DARK);
    model.ball([0.78, 0.35, -0.4], [0.95, 0.6, 0.95], 0xe8b93a).ball([0.82, 0.2, -0.36], [1.15, 0.12, 1.1], 0xe8b93a); // biome-ignore format: a helmet
    model.ball([1.22, 0.42, -0.3], [0.24, 0.26, 0.26], 0xfff2c0);
    // A pick.
    model.rod([[0.4, -0.75, 0.05], [1.75, -0.35, 0.05]], 0.1, 0x8a5d38); // biome-ignore format: a handle
    model.curve([[1.55, 0.25, 0.05], [1.85, -0.3, 0.05], [1.75, -0.95, 0.05]], 0.13, 0xa9adb0); // biome-ignore format: a pick
    for (const [x, y] of [[0.45, -0.75], [0.95, -0.58], [-0.6, -1.02]] as const) model.ball([x, y, 0], [0.36, 0.26, 0.3], 0xe09a90); // biome-ignore format: paws
    for (let i = 0; i < 6; i++) model.ball([1.7 + 0.12 * i, -0.95 + 0.07 * (i % 3), -0.4 + 0.15 * (i % 4)], [0.3, 0.25, 0.3], 0x6d5640); // biome-ignore format: rubble
  },
};

export const PHONE_BOX: Thing = {
  width: 1.6,
  height: 3.4,
  draw: (model) => {
    const tilt = 0.12;
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    const at = (x: number, y: number, z: number): Point => [
      x * cos - y * sin,
      x * sin + y * cos,
      z,
    ];
    model.box(at(0, -0.15, -0.35), [1.4, 3, 1.2], RED, tilt);
    model
      .box(at(0, 1.45, -0.35), [1.55, 0.22, 1.35], RED, tilt)
      .ball(at(0, 1.5, -0.35), [1.35, 0.6, 1.2], RED, tilt);
    model.box(at(0, 1.13, 0.27), [1.15, 0.24, 0.06], WHITE, tilt);
    for (let row = 0; row < 5; row++) {
      for (const i of [-1, 0, 1]) model.box(at(0.36 * i, -1.2 + 0.46 * row, 0.255), [0.3, 0.38, 0.03], 0x86a3ad, tilt); // biome-ignore format: a pane
    }
    // Someone has been waiting for a while.
    model
      .ball(at(0.05, 0.3, 0.3), [0.5, 0.52, 0.24], BONE)
      .box(at(0.05, 0.02, 0.32), [0.28, 0.2, 0.14], BONE, tilt);
    for (const x of [-0.06, 0.16]) model.ball(at(x, 0.3, 0.41), [0.13, 0.15, 0.06], DARK);
    model.rod([at(0.05, -0.1, 0.28), at(0.05, -1.1, 0.28)], 0.1, BONE);
    for (let i = 0; i < 3; i++) model.rod([at(-0.2, -0.35 - 0.2 * i, 0.27), at(0.3, -0.35 - 0.2 * i, 0.27)], 0.07, BONE); // biome-ignore format: a rib
    model.rod([at(0.38, 0.5, 0.34), at(0.36, 0.05, 0.36)], 0.13, DARK);
  },
};

/** With the flag of a pirate, and holes where it met the rocks. */
export const SHIPWRECK: Thing = {
  width: 15,
  height: 11,
  draw: (model) => {
    for (const [x, top] of [
      [-3, 4.2],
      [1.4, 5],
      [4.6, 3],
    ] as const) {
      // biome-ignore format: masts
      model.rod([[x, -1.5, 0], [x + 0.5, top, 0.1]], 0.32, 0x5f4128, 0.2); // biome-ignore format: a mast
      const [low, high] = [-0.4, top - 0.8];
      model.rod([[x - 1.6, high, 0.25], [x + 2.2, high + 0.2, 0.25]], 0.16, 0x5f4128); // biome-ignore format: a yard
      model.plate([[x - 1.4, high], [x - 1.2, low + 0.2], [x - 0.4, low + 0.8], [x + 0.4, low], [x + 0.9, low + 1.2], [x + 1.6, low + 0.6], [x + 2, high + 0.2]], [0.24, 0.34], 0xc9c0a6); // biome-ignore format: a sail
    }
    model.plate([[1.95, 5.2], [1.9, 4], [4, 3.9], [3.7, 4.5], [4, 5.1]], [0.1, 0.18], DARK); // biome-ignore format: a flag
    model
      .ball([2.8, 4.65, 0.19], [0.55, 0.5, 0.12], BONE)
      .box([2.8, 4.34, 0.19], [0.3, 0.2, 0.08], BONE);
    for (const x of [2.68, 2.92]) model.ball([x, 4.65, 0.25], [0.13, 0.14, 0.05], DARK);
    model.rod([[5.6, -0.5, 0.1], [7.4, 0.9, 0.1]], 0.3, 0x5f4128, 0.16); // biome-ignore format: a bowsprit
    // The hull bulges, one row of planks after another.
    const rows = 6;
    for (let i = 0; i < rows; i++) {
      const [low, high] = [-4.3 + 0.62 * i, -3.6 + 0.62 * i];
      const out = 0.35 + 0.75 * Math.sin((Math.PI * (i + 1.4)) / (rows + 1.6));
      const [left, right] = [-5 - 0.34 * i, 3.7 + 0.42 * i];
      model.plate([[left, low], [right, low], [right + 0.42, high], [left - 0.34, high]], [-0.6, out], i % 2 ? 0x74502f : 0x694728); // biome-ignore format: a plank
    }
    model.plate([[-6.9, -0.7], [-4.4, -0.7], [-4.2, 0.9], [-7.1, 1.1]], [-0.6, 0.75], 0x7d5733); // biome-ignore format: a cabin
    for (const x of [-6.3, -5.4]) model.box([x, 0.1, 0.76], [0.55, 0.6, 0.06], GOLD);
    model.rod([[-7, -0.65, 0.85], [6.2, -0.6, 0.85]], 0.2, 0x5a3c22); // biome-ignore format: a rail
    for (let i = 0; i < 5; i++) {
      const x = -3.4 + 1.6 * i;
      model
        .box([x, -1.55, 0.98], [0.7, 0.6, 0.16], 0x4a3220)
        .ball([x, -1.55, 1.05], [0.4, 0.4, 0.2], DARK);
    }
    model.smooth([[1.5, -3.6], [2.9, -3.8], [3.5, -3], [2.9, -2.35], [2, -2.6]], [0.9, 1.06], DARK); // biome-ignore format: a hole
  },
};

export const DUCK: Thing = {
  width: 2.8,
  height: 2.6,
  draw: (model) => {
    model.ball([-0.1, -0.5, 0.1], [2.3, 1.4, 1.5], 0xf2c53d);
    model.ball([-1.05, -0.05, 0.1], [0.7, 0.5, 0.6], 0xf2c53d, -0.6);
    model.ball([0.5, 0.5, 0.2], [1.3, 1.25, 1.2], 0xf2c53d);
    model.ball([1.15, 0.38, 0.3], [0.62, 0.26, 0.6], 0xe07b2a);
    model.ball([0.78, 0.7, 0.68], [0.2, 0.24, 0.14], DARK);
    model.ball([-0.3, -0.4, 0.75], [1.1, 0.6, 0.35], 0xd9a92c, 0.25);
  },
};

/** Its pilot has given up on being found. */
export const SAUCER: Thing = {
  width: 9.4,
  height: 4.6,
  draw: (model) => {
    model.ball([0, -0.4, 0], [9.2, 1.7, 2], 0x8b949b).ball([0, -0.1, 0], [7.4, 1.5, 2.1], 0xaab3b9);
    model.ball([0, -1.1, 0], [4.2, 1, 1.4], 0x6b747b);
    model.ball([0, 0.6, -0.3], [3.4, 2.9, 1.5], 0x9cc4c8);
    model.ball([-0.75, 1.45, 0.25], [0.7, 0.3, 0.2], 0xe3f0f1, 0.5);
    model.ball([0, 0.55, 0.35], [0.7, 0.8, 0.5], 0x6c9a4c);
    model.ball([0, 1.05, 0.45], [1.05, 0.95, 0.6], 0x86b85e);
    for (const side of [-1, 1])
      model.ball([0.24 * side, 1.05, 0.72], [0.28, 0.4, 0.14], DARK, 0.4 * side);
    model.rod([[-0.4, 0.6, 0.55], [-0.62, 0.85, 0.7], [-0.4, 0.98, 0.78]], 0.13, 0x86b85e); // biome-ignore format: an arm
    for (let i = -3; i <= 3; i++) {
      const out = 1.02 * Math.sqrt(1 - ((1.2 * i) / 4.6) ** 2);
      model.ball([1.2 * i, -0.42, out], [0.42, 0.34, 0.3], i % 2 ? 0xe0503c : 0xf6d860);
    }
    model.rod([[0.3, 1.9, -0.2], [0.5, 2.3, -0.2]], 0.08, 0x6b747b).ball([0.5, 2.35, -0.2], [0.2, 0.2, 0.2], 0xe0503c); // biome-ignore format: an aerial
  },
};

/** This is where it went. */
export const LUGGAGE: Thing = {
  width: 12.4,
  height: 3,
  draw: (model) => {
    model.cave([[-6.2, -1.5], [6.2, -1.5], [6.2, 1.5], [-6.2, 1.5]], 1.8, 0x5a5852, 0x494741); // biome-ignore format: a tunnel
    model.box([0, -1.05, -0.8], [12.3, 0.25, 1.3], 0x26272a);
    for (let x = -5.7; x < 6; x += 0.95) model.rod([[x, -1.28, -0.1], [x, -1.28, -1.4]], 0.22, 0x85898c); // biome-ignore format: a roller
    for (let x = -4.5; x < 6; x += 3) model.box([x, 1.35, -0.9], [1, 0.12, 0.3], 0xffe6a0);
    const cases = [
      [-5.4, 1.5, 1.1, RED],
      [-3.4, 1, 1.6, 0x3f6d92],
      [-1.9, 1.7, 0.95, 0x8a5d38],
      [0.6, 1.2, 1.5, 0x5f8a3a],
      [2.3, 1.6, 1.05, GOLD],
      [4.4, 1.1, 1.3, 0x7a4f86],
    ] as const;
    for (const [i, [x, width, height, colour]] of cases.entries()) {
      const [middle, z] = [x + width / 2, -0.75 + 0.12 * (i % 3)];
      const top = height - 0.92;
      model.box([middle, height / 2 - 0.92, z], [width, height, 0.6], colour);
      model.rod([[middle - 0.2, top, z], [middle - 0.2, top + 0.16, z], [middle + 0.2, top + 0.16, z], [middle + 0.2, top, z]], 0.08, 0xd5d4cd); // biome-ignore format: a handle
      model.box([x + 0.22, height / 2 - 0.92, z], [0.12, height + 0.02, 0.64], WHITE);
      model.box([x + width - 0.35, -0.4, z + 0.31], [0.3, 0.4, 0.03], WHITE);
    }
  },
};

/** A small old plane that took its landing too far. */
export const BIPLANE: Thing = {
  width: 7.4,
  height: 4,
  draw: (model) => {
    const dark = 0x8f2b22;
    model.rod([[-3.3, 0.3, 0], [-1, 0.1, 0.05], [1.4, -0.05, 0.05], [2.3, -0.12, 0.05]], 0.5, RED, 1.15); // biome-ignore format: a body
    model.plate([[-3.7, 0.3], [-2.5, 0.4], [-2.9, 1.5], [-3.5, 1.5]], [-0.08, 0.1], dark); // biome-ignore format: a fin
    model.box([-3.2, 0.35, 0.3], [0.8, 0.09, 1.1], dark);
    // The wings point at the player.
    model
      .box([0.95, 1.5, 0.2], [1.5, 0.14, 1.9], dark)
      .box([0.85, -0.6, 0.2], [1.5, 0.14, 1.9], dark);
    for (const x of [0.4, 1.4]) model.rod([[x, 1.45, 0.95], [x - 0.05, -0.55, 0.95]], 0.09, 0x5f4128); // biome-ignore format: a strut
    // The pilot still wears a scarf.
    model
      .ball([-0.65, 0.95, 0.1], [0.55, 0.6, 0.55], BONE)
      .ball([-0.62, 1.12, 0.1], [0.62, 0.4, 0.62], WOOD);
    model.ball([-0.42, 1, 0.28], [0.2, 0.2, 0.24], DARK);
    model.curve([[-0.75, 0.62, 0.2], [-1.4, 0.95, 0.3], [-2.1, 0.7, 0.35]], 0.18, WHITE, 0.1); // biome-ignore format: a scarf
    model
      .ball([2.75, -0.13, 0.05], [0.5, 0.5, 0.5], GOLD)
      .box([2.82, -0.13, 0.05], [0.1, 2.3, 0.26], WOOD, 0.25);
    model.rod([[1.1, -0.6, 0.5], [1.4, -1.4, 0.6]], 0.12, 0x5f4128); // biome-ignore format: a leg
    model
      .ball([1.45, -1.45, 0.65], [0.8, 0.8, 0.26], DARK)
      .ball([1.45, -1.45, 0.72], [0.3, 0.3, 0.2], 0x9a9ea2);
  },
};

/** An old one, whose passengers have been waiting for a while. One of them is a mole. */
export const METRO: Thing = {
  width: 17,
  height: 5.2,
  draw: (model) => {
    model.cave([[-8.5, -2.3], [8.5, -2.3], [8.5, 2.4], [-8.5, 2.4]], 3, 0x46484a, 0x6b6a65); // biome-ignore format: a tunnel
    for (const [y, height] of [[2.55, 0.3], [-2.5, 0.4]] as const) model.box([0, y, -0.1], [17.2, height, 0.5], 0x8b8a84); // biome-ignore format: a wall
    for (let x = -7; x < 8; x += 2.8) model.box([x, 2.2, -0.4], [1, 0.12, 0.3], 0xffe6a0);
    for (const z of [-0.5, -1.9]) model.box([0, -2.15, z], [17, 0.14, 0.14], 0x9a9ea2);
    for (let x = -8; x < 8.4; x += 0.9) model.box([x, -2.27, -1.2], [0.35, 0.12, 2.2], 0x5b4734);
    // The train.
    model
      .box([0, 0, -1.3], [13.8, 2.9, 1.9], 0xd7dadb)
      .box([0, 1.5, -1.3], [13.4, 0.2, 1.6], 0xb9bdbf);
    model.box([0, -0.85, -0.34], [13.82, 0.35, 0.06], RED);
    for (const x of [-5.4, -3.8, 3.8, 5.4])
      model.ball([x, -1.72, -0.55], [0.8, 0.8, 0.24], 0x3a3d40);
    for (const [i, x] of [-5.3, -2.7, -0.1, 2.5, 5.1].entries()) {
      model.box([x, 0.42, -0.35], [2.1, 1.3, 0.04], 0xf6e3a8);
      const isMole = i === 3;
      const colour = isMole ? 0x4a423c : 0x5b6b78;
      model.ball([x, 0.35, -0.34], [isMole ? 0.85 : 0.55, 0.65, 0.2], colour).ball([x, -0.05, -0.34], [0.95, 0.5, 0.18], colour); // biome-ignore format: a passenger
      if (!isMole) continue;
      model.ball([x + 0.42, 0.33, -0.28], [0.26, 0.22, 0.2], 0xe09a90).ball([x + 0.15, 0.46, -0.24], [0.1, 0.12, 0.08], 0xffffff); // biome-ignore format: a nose
      model
        .box([x, 0.66, -0.3], [0.9, 0.1, 0.3], DARK)
        .box([x, 0.88, -0.3], [0.58, 0.4, 0.24], DARK);
    }
  },
};

/** A duck that found its way down there. */
export const SEWER: Thing = {
  width: 4.4,
  height: 4.4,
  draw: (model) => {
    model.cave(oval([0, 0], 3.7, 3.7), 2.6, 0x26231f, 0x5a3a2c);
    // Two rings of bricks.
    for (const [radius, count, start] of [
      [1.98, 26, 0],
      [2.24, 30, 0.1],
    ] as const) {
      // biome-ignore format: rings
      for (let i = 0; i < count; i++) {
        const angle = (2 * Math.PI * i) / count + start;
        const colour = [0x8f4a35, 0x9c5640, 0x7f4030][(i * 7) % 3] ?? 0;
        model.box([radius * Math.cos(angle), radius * Math.sin(angle), 0], [0.22, 0.43, 0.4], colour, angle); // biome-ignore format: a brick
      }
    }
    model.box([0, -1.3, -1.25], [2.6, 0.5, 2.4], 0x58623f);
    model.ball([-0.1, -0.75, -0.5], [1.15, 0.7, 0.8], 0xf2c53d).ball([0.28, -0.25, -0.45], [0.66, 0.64, 0.6], 0xf2c53d); // biome-ignore format: a duck
    model.ball([0.6, -0.3, -0.4], [0.32, 0.14, 0.3], 0xe07b2a).ball([0.42, -0.16, -0.2], [0.1, 0.13, 0.08], DARK); // biome-ignore format: a beak
  },
};
