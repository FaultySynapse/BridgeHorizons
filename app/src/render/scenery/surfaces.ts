import {
  DoubleSide,
  type Material,
  MeshLambertMaterial,
  type MeshLambertMaterialParameters,
  type Texture,
} from 'three';
import { hazy } from '../haze';
import type { Room } from '../layout';
import { asphalt, lookOf } from '../materials';
import { pictures } from '../pictures';
import { noise, SIZE, texture } from '../textures';
import { unrepeated, type Variation } from '../unrepeated';

type Rgb = readonly [number, number, number];

/** Darker than what can be built on. */
const FOOTING_TINT = 0x9a968c;
/** Metres across and up that one picture of a wall covers. Each holds whole windows. */
export const BAY = 3;
export const STOREY = 3.2;
const CELLS = 8;

const grain = (values: Float32Array, [r, g, b]: Rgb, least: number, more: number, metres = 10) => {
  const map = texture([metres, metres], 'colours', (pixel) => {
    const tone = least + more * (values[pixel] ?? 0);
    return [r * tone, g * tone, b * tone];
  });
  // Sharper than this is hardly seen, and takes longer to draw.
  map.anisotropy = 2;
  return map;
};

const lit = (look: MeshLambertMaterialParameters) => hazy(new MeshLambertMaterial(look));

/**
 * For large surfaces, where the player would see the picture repeat. `picture` is the folder in
 * `textures/` that replaces what is made up, as soon as it has any.
 */
function wide(
  look: MeshLambertMaterialParameters,
  variation: Variation = LOOSE,
  picture?: string,
): Material {
  const material = lit(look);
  const own = picture ? pictures.variationOf(picture, variation.shade) : null;
  if (picture) void pictures.put(material, picture);
  return unrepeated(material, own ?? variation);
}
/** Nothing in the picture has to line up. */
const LOOSE: Variation = { shift: [1, 1], shade: 0.16 };
/** It has lines in both directions. */
const LINED: Variation = { shade: 0.16 };
/** It has layers or rows, which stay level. */
const LAYERED: Variation = { shift: [1, 0], shade: 0.12 };

const blades = () => noise(41, [24, 24], 4);
const cloud = () => noise(43, [6, 14], 6);

function foliage(): Material {
  const map = grain(noise(47, [40, 40], 3), [205, 215, 190], 0.45, 1.1);
  map.repeat.set(0.6, 0.6);
  const material = lit({ map, vertexColors: true });
  void pictures.put(material, 'foliage');
  return material;
}

function hills(colour: Rgb, seed: number): Material {
  const map = grain(noise(seed, [24, 24], 4), colour, 0.7, 0.55);
  map.repeat.set(30, 5);
  return wide({ map });
}

/** The bottom of the gap. What is built below it still shows a little, and so does the grid. */
const floor = (map: Texture, opacity: number, variation?: Variation, picture?: string) =>
  wide({ map, opacity, transparent: true, depthWrite: false }, variation, picture);

/** The crests catch the sky. Real reflections would take phones too long over so much of the view. */
function water([r, g, b]: Rgb, picture?: string): Material {
  const waves = noise(53, [10, 10], 4);
  const map = texture([9, 5], 'colours', (pixel) => {
    const crest = (waves[pixel] ?? 0) ** 2;
    return [r + 50 * crest, g + 52 * crest, b + 56 * crest];
  });
  map.anisotropy = 2;
  return floor(map, 0.88, LOOSE, picture);
}

/** Slabs with joints between them, in metres. */
function slabs(colour: Rgb, size: number, joint: number): Texture {
  const stains = noise(59, [5, 5], 5);
  const metres = 2 * size;
  const map = texture([metres, metres], 'colours', (pixel, x, y) => {
    const isJoint = x % (SIZE / 2) < 2 || y % (SIZE / 2) < 2;
    const tone = (0.86 + 0.28 * (stains[pixel] ?? 0)) * (isJoint ? joint : 1);
    return [colour[0] * tone, colour[1] * tone, colour[2] * tone];
  });
  return map;
}

/** Blocks of stone in rows, each shifted by half a block. */
function masonry(): Material {
  const stains = noise(67, [6, 6], 5);
  const map = texture([6.4, 6.4], 'colours', (pixel, x, y) => {
    const row = Math.floor(y / 32);
    const isJoint = y % 32 < 2 || (x + 32 * (row % 2)) % 64 < 2;
    const tone = (0.75 + 0.5 * (stains[pixel] ?? 0)) * (isJoint ? 0.72 : 1);
    return [150 * tone, 142 * tone, 128 * tone];
  });
  return wide({ map }, LINED, 'masonry');
}

/** Layers of rock, each with its own colour, that waver a little. */
function strata(): Material {
  const waver = noise(79, [4, 6], 5);
  const grit = noise(83, [30, 60], 4);
  const layers: readonly Rgb[] = [
    [168, 98, 66],
    [186, 122, 84],
    [150, 84, 60],
    [204, 156, 116],
    [176, 104, 70],
    [140, 80, 60],
    [192, 132, 92],
    [160, 92, 64],
  ];
  const map = texture([30, 17], 'colours', (pixel, _, y) => {
    const at = (y / SIZE) * layers.length + 1.6 * ((waver[pixel] ?? 0.5) - 0.5);
    const [r, g, b] = layers[(Math.floor(at) + layers.length) % layers.length] ?? [0, 0, 0];
    const tone = 0.68 + 0.6 * (grit[pixel] ?? 0);
    return [r * tone, g * tone, b * tone];
  });
  return wide({ map }, LAYERED);
}

/** Whether a place in a cell of 32 pixels is glass, frame, or wall. */
type Window = (x: number, y: number) => 'glass' | 'frame' | 'wall' | 'band';

/** Walls of eight bays by eight storeys. The buildings bring their own colours. */
function facade(pane: Window, glass: Rgb, frame: number): Material {
  const stains = noise(89, [5, 5], 5);
  const panes = noise(97, [CELLS, CELLS], 1);
  const map = texture([CELLS * BAY, CELLS * STOREY], 'colours', (pixel, x, y) => {
    const part = pane(x % 32, y % 32);
    if (part === 'glass') {
      const cell = (Math.floor(y / 32) * 32 + 16) * SIZE + Math.floor(x / 32) * 32 + 16;
      // Brighter towards the top, where they mirror more of the sky.
      const tone = 0.6 + 0.8 * (panes[cell] ?? 0.5) + 0.012 * (y % 32);
      return [glass[0] * tone, glass[1] * tone, glass[2] * tone];
    }
    const light = part === 'frame' ? frame : part === 'band' ? 205 : 236;
    const tone = light * (0.88 + 0.2 * (stains[pixel] ?? 0));
    return [tone, tone, tone];
  });
  return lit({ map, vertexColors: true });
}

const sash: Window = (x, y) => {
  if (y >= 5 && y < 7 && x >= 8 && x < 24) return 'frame';
  if (y < 1) return 'band';
  if (x < 10 || x >= 22 || y < 7 || y >= 25) return 'wall';
  return x === 10 || x === 21 || x === 16 || y === 17 || y === 24 ? 'frame' : 'glass';
};
const ribbon: Window = (x, y) => {
  if (y < 11 || y >= 26) return 'wall';
  return x % 16 === 0 || y === 11 || y === 25 ? 'frame' : 'glass';
};
const curtain: Window = (x, y) => (x < 1 || y < 1 ? 'frame' : y < 7 ? 'band' : 'glass');

/** How everything around the bridge can look. PLACEHOLDER (#17): made up from noise, by eye. */
const MAKE = {
  grass: () => wide({ map: grain(blades(), [104, 112, 66], 0.75, 0.45) }, LOOSE, 'grass'),
  sand: () => wide({ map: grain(cloud(), [188, 142, 104], 0.75, 0.5) }, LOOSE, 'sand'),
  earth: () => wide({ map: grain(cloud(), [116, 101, 82], 0.65, 0.6) }, LOOSE, 'clay'),
  paving: () => wide({ map: grain(blades(), [132, 130, 124], 0.85, 0.3) }, LOOSE, 'paving'),
  slabs: () => wide({ map: slabs([140, 140, 136], 6, 0.8) }, LINED),
  apron: () => floor(slabs([140, 140, 136], 6, 0.8), 0.92, LINED),
  tarmac: () =>
    floor(grain(noise(31, [64, 64], 3), [84, 86, 88], 0.8, 0.4), 0.92, LOOSE, 'asphalt'),
  masonry,
  strata,
  river: () => water([48, 72, 82], 'water'),
  sea: () => water([36, 66, 84], 'water'),
  mud: () => water([92, 88, 66]),
  footing: () =>
    wide({ map: lookOf('concrete').map ?? null, color: FOOTING_TINT }, LINED, 'concrete'),
  foliage,
  hills: () => hills([84, 104, 62], 41),
  sandHills: () => hills([186, 138, 106], 43),
  sash: () => facade(sash, [62, 74, 84], 250),
  ribbon: () => facade(ribbon, [66, 88, 104], 150),
  curtain: () => facade(curtain, [118, 152, 176], 110),
  /** For small things, with colours of their own. */
  plain: () => lit({ vertexColors: true }),
  /** For what is painted on the bottom of the gap, which must not hide more than that does. */
  paint: () => lit({ vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false }),
  shadeOnGrass: () => lit({ color: 0x2f3a22, side: DoubleSide }),
  shadeOnStone: () => lit({ color: 0x4a4d52, side: DoubleSide }),
} satisfies Record<string, () => Material>;

export type SurfaceName = keyof typeof MAKE | 'road';
/** Makes each look when it is first needed. A place only needs some of them. */
export type Surfaces = (name: SurfaceName) => Material;

export function makeSurfaces({ inner }: Room): Surfaces {
  const made = new Map<SurfaceName, Material>();
  return (name) => {
    const known = made.get(name);
    if (known) return known;
    const material = name === 'road' ? lit({ map: asphalt(2 * inner) }) : MAKE[name]();
    made.set(name, material);
    return material;
  };
}
