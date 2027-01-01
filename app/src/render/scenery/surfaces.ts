import {
  AlwaysDepth,
  CustomBlending,
  DoubleSide,
  LessDepth,
  type Material,
  MeshLambertMaterial,
  type MeshLambertMaterialParameters,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  ShaderMaterial,
  SrcColorFactor,
  type Texture,
  ZeroFactor,
} from 'three';
import { clock, hazy } from '../haze';
import type { Room } from '../layout';
import { asphalt, lookOf } from '../materials';
import { pictures } from '../pictures';
import { noise, SIZE, texture } from '../textures';
import { unrepeated, type Variation } from '../unrepeated';
import { geology } from './geology';
import { FACE } from './section';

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
  if (picture) {
    material.userData = { picture };
    void pictures.put(material, picture);
  }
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
  return swaying(material);
}

/** Bends plants in the wind, more towards the top, and each at its own time. */
function swaying(material: Material): Material {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { clock });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float clock;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float start = 0.15 * instanceMatrix[3].x + 0.1 * instanceMatrix[3].z;
          float wind = sin(1.4 * clock + start) + 0.4 * sin(3.7 * clock + 5.0 * start);
          transformed.x += 0.022 * wind * position.y * position.y;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => 'swaying';
  return material;
}

function hills(colour: Rgb, seed: number): Material {
  const map = grain(noise(seed, [24, 24], 4), colour, 0.7, 0.55);
  map.repeat.set(30, 5);
  return wide({ map });
}

/** How much of what is built below the bottom of the gap that hides in front of the bridge. */
const THIN = 0.5;

/** How a surface gets thinner in front of the bridge. */
interface Thinner {
  /** The metres it takes. */
  readonly over: number;
  /** How much less it hides while colours stand for stress. */
  readonly less: number;
}

/**
 * Lets more show through what is in front of the bridge, where it would hide what is built below, and
 * even more while that has colours that stand for stress.
 */
function thinInFront(material: Material, front: number, { over, less }: Thinner): Material {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float ahead;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nahead = (modelMatrix * vec4(position, 1.0)).z;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float ahead;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float thin = max(0.0, ${THIN.toFixed(2)} - ${less.toFixed(2)} * fade);
        diffuseColor.a = min(diffuseColor.a, mix(1.0, thin, smoothstep(
          ${(FACE * front - over).toFixed(4)}, ${(FACE * front).toFixed(4)}, ahead)));`,
      );
  };
  material.customProgramCacheKey = () => `${key} thin in front of ${front} ${over} ${less}`;
  return material;
}

/** The same, with nothing to be seen through it. It hides the cut through the ground. */
function solid(material: Material): Material {
  const copy = material.clone() as MeshLambertMaterial;
  const { picture } = material.userData as { picture?: string };
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  copy.transparent = false;
  copy.depthWrite = false;
  copy.opacity = 1;
  // The one it was copied from may still wait for its picture.
  if (picture) void pictures.put(copy, picture);
  return copy;
}

/**
 * Where there is traffic, in metres in front of the bridge. It comes into view and goes out of it
 * slowly at both ends.
 */
export const TRAFFIC_ENDS = { near: 180, far: -480 };
/** How close it may come to the player, as a share of how far away the bridge is. */
const [GONE, WHOLE] = [0.25, 0.5];

/**
 * Lets traffic fade before it gets so close that it would be cut open or fill the view. What is in
 * front of the bridge is left out while stress is shown, as it would stand still there and hide it.
 */
function passingBy(material: Material, front: number): Material {
  const before = material.onBeforeCompile;
  const { near, far } = TRAFFIC_ENDS;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    // The camera shows nothing closer than a tenth of the way to the bridge.
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float ahead;\nvarying float share;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        ahead = (modelMatrix * vec4(transformed, 1.0)).z;
        share = -0.1 * mvPosition.z * (projectionMatrix[2][2] - 1.0) / projectionMatrix[3][2];`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float ahead;\nvarying float share;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.a = smoothstep(${GONE.toFixed(2)}, ${WHOLE.toFixed(2)}, share)
          * smoothstep(${far.toFixed(1)}, ${(far + 80).toFixed(1)}, ahead)
          * (1.0 - smoothstep(${(near - 40).toFixed(1)}, ${near.toFixed(1)}, ahead))
          * (1.0 - step(0.01, fade) * smoothstep(0.0, 4.0, ahead - ${front.toFixed(2)}));
        if (diffuseColor.a < 0.05) discard;`,
      );
  };
  material.customProgramCacheKey = () => `passing by ${front}`;
  return material;
}

/** Lets the light that comes through waves play on the bed of a river, less the deeper it is. */
function underWater(map: Texture): Material {
  const material = wide({ map, vertexColors: true });
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { clock, waves: { value: ripples() } });
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float clock;\nuniform sampler2D waves;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `float one = texture2D(waves, 1.3 * vMapUv + vec2(0.021, 0.034) * clock).r;
        float other = texture2D(waves, 1.7 * vMapUv.yx - vec2(0.027, 0.018) * clock).r;
        float light = pow(max(0.0, 1.0 - 5.0 * abs(one - other)), 3.0);
        diffuseColor.rgb *= 0.9 + 0.9 * light * vColor.r;
        #include <color_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${key} under water`;
  return material;
}

let rippled: Texture | null = null;

function ripples(): Texture {
  if (rippled) return rippled;
  const waves = noise(61, [7, 7], 3);
  rippled = texture([1, 1], 'values', (pixel) => {
    const tone = 255 * (waves[pixel] ?? 0);
    return [tone, tone, tone];
  });
  return rippled;
}

/** The bottom of the gap. What is built below it still shows, and so does the grid. */
const floor = (map: Texture, opacity: number, variation?: Variation, picture?: string) =>
  wide({ map, opacity, transparent: true, depthWrite: false }, variation, picture);

/**
 * How `clear` it is, from 0 to 1. The crests catch the sky. Real reflections would take phones too
 * long over so much of the view.
 */
function water([r, g, b]: Rgb, clear: number, picture?: string): Material {
  const waves = noise(53, [10, 10], 4);
  const map = texture([9, 5], 'colours', (pixel) => {
    const crest = (waves[pixel] ?? 0) ** 2;
    return [r + 50 * crest, g + 52 * crest, b + 56 * crest];
  });
  map.anisotropy = 2;
  const material = floor(map, 1, LOOSE, picture);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    // Looking down one sees the bed, and further away more and more of the sky.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `float slant = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
      diffuseColor.a = mix(${(1 - clear).toFixed(2)}, 0.97, slant * slant * slant);
      #include <color_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `${key} water ${clear}`;
  return material;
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

/** Water that falls, whiter and thinner the further it gets. */
function spill(): Material {
  const material = lit({ color: 0xbfe0ea, transparent: true, depthWrite: false, side: DoubleSide });
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { clock, waves: { value: ripples() } });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec2 along;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nalong = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        'uniform float clock;\nuniform sampler2D waves;\nvarying vec2 along;\nvoid main() {',
      )
      .replace(
        '#include <color_fragment>',
        `float foam = texture2D(waves, vec2(1.5 * along.x, 0.7 * along.y - 0.9 * clock)).r
          + texture2D(waves, vec2(0.5 * along.x + 0.3, 0.4 * along.y - 0.6 * clock)).r;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), smoothstep(0.8, 1.3, foam));
        diffuseColor.a = (0.55 + 0.4 * smoothstep(0.7, 1.3, foam)) * (1.0 - smoothstep(0.55, 1.0, along.y));`,
      );
  };
  material.customProgramCacheKey = () => 'spill';
  return material;
}

/** Leaves the colours, and changes only how far away they count as: this many metres further. */
function behind(metres: number): Material {
  return new ShaderMaterial({
    colorWrite: false,
    depthFunc: AlwaysDepth,
    vertexShader: /* glsl */ `
      varying float away;
      void main() {
        vec4 place = modelViewMatrix * vec4(position, 1.0);
        away = place.z;
        gl_Position = projectionMatrix * place;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform mat4 projectionMatrix;
      varying float away;
      void main() {
        float z = away - ${metres.toFixed(1)};
        float depth = (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / -z;
        gl_FragDepth = clamp(0.5 * depth + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(1.0);
      }
    `,
  });
}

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
  /** Earth that lorries have driven flat. */
  dirt: () => floor(grain(cloud(), [150, 122, 88], 0.7, 0.45), 0.92, LOOSE, 'sand'),
  /** The bed of a river, with colours that get darker with depth. */
  gravel: () => underWater(grain(cloud(), [150, 136, 110], 0.6, 0.75, 6)),
  silt: () => underWater(grain(cloud(), [128, 122, 100], 0.7, 0.5, 9)),
  /** The ground where it is cut. */
  meadow: () => geology('meadow'),
  city: () => geology('city'),
  coast: () => geology('coast'),
  desert: () => geology('desert'),
  masonry,
  strata,
  river: () => water([48, 72, 82], 0.6, 'water'),
  sea: () => water([36, 66, 84], 0.45, 'water'),
  /** On the ground that the player builds on. */
  stream: () => water([62, 88, 92], 0.45, 'water'),
  /** Ground with the colours that it brings. */
  relief: () => wide({ map: grain(blades(), [255, 255, 255], 0.62, 0.5), vertexColors: true }),
  bedrock: () => wide({ map: lookOf('rock').map ?? null, color: FOOTING_TINT }, LOOSE, 'rock'),
  mud: () => water([92, 88, 66], 0.35),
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
  /** A strip of road along the bottom of the gap. */
  lane: () => lit({ color: 0x55585b, transparent: true, opacity: 0.92, depthWrite: false }),
  /** For what is painted on the bottom of the gap, in lines too thin to hide much. */
  paint: () => lit({ vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false }),
  /** For traffic on the bottom of the gap. */
  traffic: (front) => passingBy(lit({ vertexColors: true, transparent: true }), front),
  trafficShade: (front) =>
    // Each part of a shadow only counts once, where several lie on each other.
    passingBy(lit({ color: 0x4a4d52, transparent: true, depthFunc: LessDepth }), front),
  birds: () => lit({ vertexColors: true, side: DoubleSide }),
  /** Opens the cut through the ground, so that what is inside shows. */
  opening: () => behind(500),
  /** Keeps what is drawn later out of there. */
  closing: () => behind(0),
  /** Each part of it only counts once, where several lie on each other. */
  shadeOnCut: () =>
    // It has to come before the models. So it cannot count as see-through, which is drawn last.
    lit({
      color: 0,
      emissive: 0x8a7f78,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: NotEqualStencilFunc,
      stencilZPass: ReplaceStencilOp,
    }),
  spill,
  /** Seen by nobody. It moves what was drawn there so far to behind the bridge. */
  behind: (front) => behind(3 * front),
  shadeOnGrass: () => lit({ color: 0x2f3a22 }),
  shadeOnSand: () => lit({ color: 0x6b5138 }),
  shadeOnStone: () => lit({ color: 0x4a4d52 }),
} satisfies Record<string, (front: number) => Material>;

/** What the player can build below, so it lets that show. */
const SEEN_THROUGH: ReadonlyMap<string, Thinner> = new Map([
  ['apron', { over: 0.01, less: 0.2 }],
  ['tarmac', { over: 0.01, less: 0.2 }],
  ['dirt', { over: 0.01, less: 0.2 }],
  ['lane', { over: 0.01, less: 0.2 }],
  ['river', { over: 9, less: 0.2 }],
  ['sea', { over: 9, less: 0.2 }],
  ['mud', { over: 9, less: 0.2 }],
  // In front of ground that is stressed itself, so all of it goes, or the colours would not be right.
  ['stream', { over: 9, less: 1 }],
]);

export type SurfaceName = keyof typeof MAKE | 'road';
/** Makes each look when it is first needed. A place only needs some of them. */
export type Surfaces = (name: SurfaceName, isSolid?: boolean) => Material;

export function makeSurfaces({ inner, front }: Room): Surfaces {
  const made = new Map<string, Material>();
  const find: Surfaces = (name, isSolid = false) => {
    const key = isSolid ? `solid ${name}` : name;
    const known = made.get(key);
    if (known) return known;
    let material: Material;
    if (isSolid) material = solid(find(name));
    else if (name === 'road') material = lit({ map: asphalt(2 * inner) });
    else material = MAKE[name](front);
    const thinner = SEEN_THROUGH.get(name);
    if (!isSolid && thinner) thinInFront(material, front, thinner);
    made.set(key, material);
    return material;
  };
  return find;
}
