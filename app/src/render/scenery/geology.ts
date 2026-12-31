import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  MeshLambertMaterial,
  RepeatWrapping,
} from 'three';
import { hazy } from '../haze';
import { noise, random, SIZE } from '../textures';

/** What a layer of the ground looks like where it is cut. */
export interface Layer {
  /** Where it begins, in metres below the height where the player starts to build, on average. */
  readonly from: number;
  readonly colour: number;
  /** How much its tone varies in fine bands, in lumps, and by stones in it. From 0 to 1. */
  readonly bands: number;
  readonly lumps: number;
  readonly stones: number;
}

/** From the top down. The shader has room for this many, and the last goes on for ever. */
export const MOST = 7;

/**
 * PLACEHOLDER: made up by eye. The layers are only for looks, and say nothing of how strong the
 * ground is that the player builds on.
 */
export const GEOLOGY = {
  meadow: [
    { from: 0, colour: 0x4a3a2a, bands: 0.1, lumps: 0.6, stones: 0 },
    { from: 0.9, colour: 0x8a6a45, bands: 0.2, lumps: 0.7, stones: 0.1 },
    { from: 3.6, colour: 0xa08358, bands: 0.5, lumps: 0.3, stones: 0 },
    { from: 6.2, colour: 0x7b7061, bands: 0.1, lumps: 0.4, stones: 0.9 },
    { from: 9.5, colour: 0x7d6a55, bands: 0.8, lumps: 0.4, stones: 0 },
    { from: 16, colour: 0x5f5a55, bands: 0.6, lumps: 0.7, stones: 0.15 },
  ],
  /** Under a city, with rubble of older ones on top. */
  city: [
    { from: 0, colour: 0x6a6259, bands: 0, lumps: 0.6, stones: 0.8 },
    { from: 1.8, colour: 0x5b4c3d, bands: 0.2, lumps: 0.6, stones: 0.35 },
    { from: 4.4, colour: 0x8c7558, bands: 0.5, lumps: 0.4, stones: 0 },
    { from: 8, colour: 0x6f7476, bands: 0.7, lumps: 0.3, stones: 0 },
    { from: 12.5, colour: 0x7a6c5c, bands: 0.1, lumps: 0.4, stones: 0.8 },
    { from: 17, colour: 0x54534f, bands: 0.6, lumps: 0.7, stones: 0.1 },
  ],
  /** Sand and mud that the sea left. */
  coast: [
    { from: 0, colour: 0x807b72, bands: 0, lumps: 0.5, stones: 0.8 },
    { from: 1.6, colour: 0xa3916c, bands: 0.5, lumps: 0.3, stones: 0 },
    { from: 5.2, colour: 0x5e6460, bands: 0.7, lumps: 0.3, stones: 0 },
    { from: 9.5, colour: 0x8f8263, bands: 0.4, lumps: 0.3, stones: 0.35 },
    { from: 15, colour: 0x4f5659, bands: 0.8, lumps: 0.4, stones: 0 },
    { from: 22, colour: 0x5c5a57, bands: 0.5, lumps: 0.8, stones: 0.1 },
  ],
  desert: [
    { from: 0, colour: 0xbf8f62, bands: 0.1, lumps: 0.4, stones: 0.3 },
    { from: 1.4, colour: 0xa85f3e, bands: 0.7, lumps: 0.3, stones: 0 },
    { from: 4.5, colour: 0xcf9f74, bands: 0.5, lumps: 0.3, stones: 0 },
    { from: 6.8, colour: 0x96503a, bands: 0.8, lumps: 0.4, stones: 0 },
    { from: 12, colour: 0xb87a53, bands: 0.6, lumps: 0.3, stones: 0.1 },
    { from: 16, colour: 0x7f4736, bands: 0.8, lumps: 0.5, stones: 0 },
    { from: 27, colour: 0x9c6a50, bands: 0.7, lumps: 0.6, stones: 0 },
  ],
} satisfies Record<string, readonly Layer[]>;

export type GeologyName = keyof typeof GEOLOGY;

/**
 * The cut through the ground: layers whose edges wander, each made of its own mix of patterns. Every
 * pattern is laid over itself at sizes that never line up, so that no tiles show.
 */
export function geology(name: GeologyName): Material {
  const layers: readonly Layer[] = GEOLOGY[name];
  const at = (i: number) => layers[Math.min(i, layers.length - 1)] as Layer;
  const all = Array.from({ length: MOST }, (_, i) => i);
  const uniforms = {
    patterns: { value: patterns() },
    froms: { value: all.map((i) => (i < layers.length ? at(i).from : 1e6)) },
    colours: { value: all.map((i) => new Color(at(i).colour)) },
    mixes: { value: all.flatMap((i) => [at(i).bands, at(i).lumps, at(i).stones]) },
  };
  const material = hazy(new MeshLambertMaterial());
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 ground;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nground = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${LOOK}\nvoid main() {`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = cutThrough();');
  };
  material.customProgramCacheKey = () => 'geology';
  return material;
}

/** Red has soft clouds, green fine grain, blue stones and alpha the tone of each stone. */
const LOOK = /* glsl */ `
  uniform sampler2D patterns;
  uniform float froms[${MOST}];
  uniform vec3 colours[${MOST}];
  uniform vec3 mixes[${MOST}];
  varying vec3 ground;

  vec3 cutThrough() {
    // Along whichever way the face goes.
    vec2 p = vec2(ground.x + ground.z, ground.y);
    // Turned and at odd sizes, so that they do not repeat together.
    vec2 turned = mat2(0.82, 0.57, -0.57, 0.82) * p;
    float broad = texture2D(patterns, p / vec2(97.0, 61.0)).r;
    float wide = texture2D(patterns, turned / 23.0).r;
    float near = texture2D(patterns, p / 7.3 + 0.3).r;
    float grain = texture2D(patterns, turned / 3.1).g;

    float below = -ground.y;
    int layer = 0;
    float edge = 1e6;
    for (int i = 1; i < ${MOST}; i++) {
      // Each edge wanders over a length of its own, and more the deeper it is.
      float wander = texture2D(patterns, vec2(p.x / (53.0 + 19.0 * float(i)), 0.13 * float(i))).r
        - 0.5 + 0.5 * (broad - 0.5) + 0.35 * (wide - 0.5);
      float here = below - froms[i] - min(froms[i], 6.0) * 0.9 * wander + 0.25 * (near - 0.5);
      if (here > 0.0) layer = i;
      edge = min(edge, abs(here));
    }
    vec3 colour = colours[layer];
    vec3 amount = mixes[layer];

    float tilt = p.y + 3.0 * (broad - 0.5) + 0.03 * p.x;
    float bands = texture2D(patterns, vec2(p.x / 140.0, tilt / 5.3)).r
      + 0.6 * texture2D(patterns, vec2(p.x / 60.0 + 0.5, tilt / 1.7)).r - 0.8;
    float lumps = 0.6 * wide + 0.4 * near - 0.5;
    float tone = 1.0 + 0.9 * amount.x * bands + 0.8 * amount.y * lumps
      + 0.35 * (broad - 0.5) + 0.22 * (grain - 0.5);

    vec4 stone = texture2D(patterns, p / 5.9 + 0.05 * vec2(wide, near));
    float isStone = smoothstep(0.42, 0.5, stone.b) * step(1.0 - amount.z, stone.a);
    tone = mix(tone, 0.8 + 0.6 * stone.a + 0.25 * (stone.b - 0.6), isStone);
    tone *= 1.0 - 0.25 * amount.z * (1.0 - isStone) * smoothstep(0.2, 0.42, stone.b);

    // A thin dark line between layers.
    tone *= 0.82 + 0.18 * smoothstep(0.0, 0.14, edge);
    return colour * tone;
  }
`;

let made: DataTexture | null = null;

/** Made once, and shared by all cuts. */
export function patterns(): DataTexture {
  if (made) return made;
  const [clouds, grain] = [noise(211, [5, 5], 5), noise(223, [48, 48], 3)];
  const stones = pebbles(227, 11);
  const data = new Uint8Array(4 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const values = [clouds[i], grain[i], stones.near[i], stones.tone[i]];
    for (const [k, value] of values.entries()) {
      data[4 * i + k] = 255 * Math.min(1, Math.max(0, value ?? 0));
    }
  }
  made = new DataTexture(data, SIZE, SIZE);
  made.wrapS = RepeatWrapping;
  made.wrapT = RepeatWrapping;
  made.magFilter = LinearFilter;
  made.minFilter = LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 2;
  made.needsUpdate = true;
  return made;
}

/** Stones in a grid of cells, one each, without seams. How near its middle is, and its own tone. */
function pebbles(seed: number, cells: number) {
  const next = random(seed);
  const middles = Array.from({ length: cells * cells }, () => ({
    x: 0.2 + 0.6 * next(),
    y: 0.2 + 0.6 * next(),
    size: 0.55 + 0.5 * next(),
    tone: next(),
  }));
  const near = new Float32Array(SIZE * SIZE);
  const tone = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const [x, y] = [((i % SIZE) / SIZE) * cells, (Math.floor(i / SIZE) / SIZE) * cells];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [column, row] = [Math.floor(x) + dx, Math.floor(y) + dy];
        const wrap = (cell: number) => (cell + cells) % cells;
        const stone = middles[wrap(row) * cells + wrap(column)];
        if (!stone) continue;
        const away = Math.hypot((x - column - stone.x) * 0.8, (y - row - stone.y) * 1.25);
        const here = 1 - away / stone.size;
        if (here <= (near[i] ?? 0)) continue;
        near[i] = here;
        tone[i] = stone.tone;
      }
    }
  }
  return { near, tone };
}
