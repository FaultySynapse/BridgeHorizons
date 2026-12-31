import { MeshStandardMaterial, type MeshStandardMaterialParameters, type Texture } from 'three';
import type { MaterialId } from '../engine';
import { pictures } from './pictures';
import { noise, random, SIZE, texture } from './textures';
import { unrepeated, type Variation } from './unrepeated';

/**
 * PLACEHOLDER (#17): materials made up from noise, tuned by eye. Their pictures are in metres, so
 * geometry has to have texture coordinates in metres: along the grain, then across it.
 */
type Look = Pick<
  MeshStandardMaterialParameters,
  'map' | 'bumpMap' | 'bumpScale' | 'roughness' | 'roughnessMap' | 'metalness'
>;

const grey = (value: number) => [value, value, value] as const;

/** Whether a pixel is on one of `count` lines, evenly spread from edge to edge. */
const onLine = (at: number, count: number, thickness: number) => at % (SIZE / count) < thickness;

function concrete(): Look {
  const cloud = noise(7, [5, 9], 7);
  const metres = [4, 4] as const;
  // The marks of the boards it was cast in.
  const isSeam = (x: number, y: number) => onLine(x, 1, 1) || onLine(y, 2, 1);
  const map = texture(metres, 'colours', (pixel, x, y) => {
    const tone = (158 + 60 * ((cloud[pixel] ?? 0) - 0.5)) * (isSeam(x, y) ? 0.85 : 1);
    return [1.02 * tone, tone, 0.95 * tone];
  });
  const bumpMap = texture(metres, 'values', (pixel, x, y) =>
    grey(isSeam(x, y) ? 60 : 255 * (cloud[pixel] ?? 0)),
  );
  return { map, bumpMap, bumpScale: 0.6, roughness: 0.92, metalness: 0 };
}

/** Boards glued on top of each other, each made longer with zigzag joints. */
const BOARDS = 8;

function timber(): Look {
  const size = 512;
  const grain = noise(11, [4, 64], 4, size);
  const metres = [4.8, 1.2] as const;
  const next = random(5);
  const boards = Array.from({ length: BOARDS }, () => ({
    tone: 0.9 + 0.2 * next(),
    red: 0.97 + 0.06 * next(),
    shift: Math.floor(size * next()),
    joint: Math.floor(size * next()),
  }));
  const high = size / BOARDS;
  const at = (x: number, y: number) => {
    const board = boards[Math.floor(y / high)] ?? { tone: 1, red: 1, shift: 0, joint: 0 };
    const inside = y % high;
    // Fingers along the board, seen from the side.
    const zigzag = 3 * Math.abs((((inside / high) * 5) % 1) - 0.5) * 2;
    const past = (x - board.joint + size) % size;
    const isJoint = Math.abs(past - 4 - zigzag) < 0.9;
    // Each half of a board is from another tree.
    const other = past < size / 2 ? 0 : 97;
    const fibre =
      grain[((y * 1 + other * 3) % size) * size + ((x + board.shift + other) % size)] ?? 0;
    return { board, fibre, isLine: inside < 1, isJoint, other };
  };
  const map = texture(
    metres,
    'colours',
    (_, x, y) => {
      const { board, fibre, isLine, isJoint, other } = at(x, y);
      const tone =
        (0.68 + 0.64 * fibre) *
        board.tone *
        (other ? 0.95 : 1.03) *
        (isLine ? 0.72 : isJoint ? 0.84 : 1);
      return [168 * tone * board.red, 128 * tone, 86 * tone];
    },
    size,
  );
  const bumpMap = texture(
    metres,
    'values',
    (_, x, y) => {
      const { fibre, isLine, isJoint } = at(x, y);
      return grey(isLine || isJoint ? 40 : 90 + 165 * fibre);
    },
    size,
  );
  return { map, bumpMap, bumpScale: 1, roughness: 0.78, metalness: 0 };
}

/** One board from near the middle of a tree, with the lines of its rings. */
function plank(): Look {
  const size = 512;
  const fibre = noise(17, [3, 96], 3, size);
  const sway = noise(29, [3, 5], 2, size);
  const blotch = noise(37, [4, 6], 4, size);
  const metres = [3.6, 0.9] as const;
  const ringAt = (pixel: number, y: number) => {
    const at = (16 * y) / size + 5 * (sway[pixel] ?? 0);
    // Slow to darken, and then light again at once.
    return (at % 1) ** 3;
  };
  const map = texture(
    metres,
    'colours',
    (pixel, _, y) => {
      const ring = ringAt(pixel, y);
      const tone =
        0.86 + 0.3 * (fibre[pixel] ?? 0) + 0.24 * ((blotch[pixel] ?? 0) - 0.5) - 0.3 * ring;
      return [186 * tone, (146 - 12 * ring) * tone, (102 - 20 * ring) * tone];
    },
    size,
  );
  const bumpMap = texture(
    metres,
    'values',
    (pixel, _, y) => grey(110 + 90 * (fibre[pixel] ?? 0) + 40 * ringAt(pixel, y)),
    size,
  );
  return { map, bumpMap, bumpScale: 1, roughness: 0.85, metalness: 0 };
}

function steel(): Look {
  const cloud = noise(23, [5, 5], 6);
  const metres = [5, 5] as const;
  const map = texture(metres, 'colours', (pixel) => {
    const tone = 0.88 + 0.24 * (cloud[pixel] ?? 0);
    return [84 * tone, 110 * tone, 122 * tone];
  });
  const roughnessMap = texture(metres, 'values', (pixel) => grey(110 + 110 * (cloud[pixel] ?? 0)));
  return { map, roughnessMap, roughness: 0.8, metalness: 0.5 };
}

/** Strands of a rope, which wind around it. */
function cable(): Look {
  const metres = [0.8, 0.8] as const;
  /** From 0 at the edge of a strand to 1 at its middle. */
  const round = (x: number, y: number) => {
    const strand = SIZE / 8;
    return Math.sin((Math.PI * ((x + y) % strand)) / strand);
  };
  const map = texture(metres, 'colours', (_, x, y) => {
    const tone = 0.45 + 0.55 * round(x, y);
    return [150 * tone, 153 * tone, 158 * tone];
  });
  const bumpMap = texture(metres, 'values', (_, x, y) => grey(255 * round(x, y)));
  return { map, bumpMap, bumpScale: 1, roughness: 0.55, metalness: 0.5 };
}

/** PLACEHOLDER: brown clay with a few darker layers, seen from the side. */
function soil(): Look {
  const cloud = noise(31, [6, 6], 7);
  const layers = noise(37, [2, 12], 5);
  const metres = [6, 6] as const;
  const map = texture(metres, 'colours', (pixel) => {
    const tone = 0.72 + 0.3 * (cloud[pixel] ?? 0) + 0.3 * ((layers[pixel] ?? 0) - 0.5);
    return [146 * tone, 106 * tone, 72 * tone];
  });
  const bumpMap = texture(metres, 'values', (pixel) => grey(255 * (cloud[pixel] ?? 0)));
  return { map, bumpMap, bumpScale: 1.5, roughness: 1, metalness: 0 };
}

/** PLACEHOLDER: grey mud, wet and even, with a few thin bands. */
function silt(): Look {
  const cloud = noise(61, [5, 5], 6);
  const layers = noise(67, [2, 24], 4);
  const metres = [6, 6] as const;
  const map = texture(metres, 'colours', (pixel) => {
    const tone = 0.8 + 0.16 * (cloud[pixel] ?? 0) + 0.24 * ((layers[pixel] ?? 0) - 0.5);
    return [122 * tone, 116 * tone, 98 * tone];
  });
  return { map, roughness: 0.75, metalness: 0 };
}

/** PLACEHOLDER: grey rock with cracks, where two slow waves of noise cross. */
function rock(): Look {
  const cloud = noise(71, [5, 7], 7);
  const waves = noise(73, [4, 6], 5);
  const metres = [8, 8] as const;
  const crack = (pixel: number) => Math.min(1, Math.abs((waves[pixel] ?? 0) - 0.5) / 0.012);
  const map = texture(metres, 'colours', (pixel) => {
    const tone = (0.62 + 0.62 * (cloud[pixel] ?? 0)) * (0.7 + 0.3 * crack(pixel));
    return [128 * tone, 127 * tone, 124 * tone];
  });
  const bumpMap = texture(metres, 'values', (pixel) =>
    grey(200 * (cloud[pixel] ?? 0) + 55 * crack(pixel)),
  );
  return { map, bumpMap, bumpScale: 2, roughness: 0.95, metalness: 0 };
}

const SOFT: ReadonlySet<MaterialId> = new Set<MaterialId>(['soil', 'silt']);

/** Whether it is ground that slides, so that it moves in a test. */
export const isSoft = (material: MaterialId) => SOFT.has(material);

/** What can cover a solid. */
export type Substance = MaterialId | 'plank';

const MAKERS: Record<Substance, () => Look> = {
  concrete,
  timber,
  plank,
  steel,
  cable,
  soil,
  silt,
  rock,
};
const made = new Map<Substance, Look>();

/** Wood only varies along its grain, and the strands of a cable have to line up. */
const VARIATIONS: Partial<Record<Substance, Variation>> = {
  concrete: { shade: 0.1 },
  timber: { shift: [1, 0], shade: 0.08 },
  plank: { shift: [1, 0], shade: 0.08 },
  steel: { shift: [1, 1], shade: 0.08 },
  soil: { shift: [1, 1], shade: 0.14 },
  silt: { shift: [1, 1], shade: 0.1 },
  rock: { shift: [1, 1], shade: 0.14 },
};

/** The folders in `textures/` with pictures that replace the made-up ones. */
const PICTURES: Partial<Record<Substance, string>> = {
  concrete: 'concrete',
  timber: 'timber',
  plank: 'plank',
  steel: 'steel',
  soil: 'clay',
  silt: 'silt',
  rock: 'rock',
};

/** Pictures of a material, for one of the renderer's own materials. Made when first needed. */
export function lookOf(material: Substance): Look {
  const look = made.get(material) ?? MAKERS[material]();
  made.set(material, look);
  return look;
}

/** A new material for the renderer, which looks like this one wherever `more` does not differ. */
export function solidMaterial(
  material: Substance,
  more: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  const solid = new MeshStandardMaterial({ ...lookOf(material), ...more });
  const picture = PICTURES[material];
  const made = VARIATIONS[material];
  const variation = (picture && pictures.variationOf(picture, made?.shade)) ?? made;
  if (picture) void pictures.put(solid, picture);
  return variation ? unrepeated(solid, variation) : solid;
}

const laid = new Map<number, Texture>();

/** Asphalt with a white line along both edges of a road this wide, in metres. Shared by width. */
export function asphalt(width: number): Texture {
  const map = laid.get(width) ?? layAsphalt(width);
  laid.set(width, map);
  return map;
}

function layAsphalt(width: number): Texture {
  const grit = noise(31, [64, 64], 3);
  return texture([4, width], 'colours', (pixel, _, y) => {
    const across = (y / SIZE) * width;
    const fromEdge = Math.min(across, width - across);
    const isPainted = fromEdge > 0.15 && fromEdge < 0.27;
    const tone = 46 + 40 * (grit[pixel] ?? 0);
    return grey(isPainted ? 185 + 0.4 * tone : tone);
  });
}
