import { type Material, ShaderChunk } from 'three';

/** How a material hides that its pictures repeat. */
export interface Variation {
  /**
   * In which directions parts of the picture may be moved, 1 or 0 each. Not across lines that have to
   * stay where they are, such as those between boards.
   */
  readonly shift?: readonly [across: 0 | 1, up: 0 | 1];
  /** How much lighter and darker large areas get, from 0 to 1. */
  readonly shade?: number;
}

/** Of the areas of noise, how many there are in one repeat of the picture. */
const AREAS = '0.6';

/** Noise that never repeats. From whole numbers, because phones round large sines differently. */
const NOISE = /* glsl */ `
  float scatter(ivec2 cell) {
    uvec2 mixed = uvec2(cell) * uvec2(1597334677u, 3812015801u);
    uint n = (mixed.x ^ mixed.y) * 1597334677u;
    n ^= n >> 15;
    return float((n * 2246822519u) >> 8) / 16777216.0;
  }
  float areasAt(vec2 at) {
    ivec2 cell = ivec2(floor(at));
    vec2 share = smoothstep(0.0, 1.0, fract(at));
    return mix(
      mix(scatter(cell), scatter(cell + ivec2(1, 0)), share.x),
      mix(scatter(cell + ivec2(0, 1)), scatter(cell + ivec2(1, 1)), share.x),
      share.y
    );
  }
`;

/**
 * Noise splits the surface into areas, which each take the picture from another place, and fade into
 * their neighbours. So every pixel blends two places. All pictures of a material use the same ones.
 *
 * One of the two belongs to the areas with even numbers, and the other to the odd ones, so each only
 * jumps where nothing of it shows. That lets the renderer work out the slopes by itself, and at most
 * blurs a few pixels where the picture is tiny. Giving them to `textureGrad` takes over twice as long
 * without a graphics card, even with one place for most pixels.
 */
const places = ([across, up]: readonly [number, number]) => /* glsl */ `
  vec2 placeEven, placeOdd;
  float shareOdd;
  void findPlaces(vec2 uv) {
    float level = 8.0 * areasAt(uv * ${AREAS});
    float area = floor(level);
    float isOdd = mod(area, 2.0);
    const vec2 far = vec2(0.618034, 0.754878) * vec2(${across}, ${up});
    placeEven = fract((area + isOdd) * far);
    placeOdd = fract((area + 1.0 - isOdd) * far);
    float next = smoothstep(0.3, 0.7, level - area);
    shareOdd = mix(next, 1.0 - next, isOdd);
  }
  vec4 pictureAt(sampler2D picture, vec2 uv) {
    return mix(texture(picture, uv + placeEven), texture(picture, uv + placeOdd), shareOdd);
  }
`;

/** Two sizes of areas, so that neither shows as a pattern. */
const shading = (shade: number) => /* glsl */ `
  diffuseColor.rgb *= 1.0 + ${shade.toFixed(3)} * (
    1.3 * areasAt(vMapUv * 0.27 + 17.0) + 0.7 * areasAt(vMapUv * 1.1) - 1.0
  );
`;

/** Where the renderer looks something up in the pictures of a material. */
const LOOKUPS = [
  'map_fragment',
  'bumpmap_pars_fragment',
  'normal_fragment_maps',
  'roughnessmap_fragment',
] as const;

/** Swaps something that has to be there, so that a new version of the renderer cannot undo this. */
function swap(text: string, what: string, into: string): string {
  if (!text.includes(what)) throw new Error(`The shader has no "${what}"`);
  return text.replaceAll(what, into);
}

/** The shader of a material with a `map`, changed to hide its repeats. */
export function varied(shader: string, { shift = [0, 0], shade = 0 }: Variation): string {
  const isMoved = shift.includes(1);
  const own = NOISE + (isMoved ? places(shift) : '');
  let changed = swap(shader, '#include <common>', `#include <common>\n${own}`);
  if (isMoved) {
    changed = swap(changed, 'void main() {', 'void main() {\nfindPlaces(vMapUv);');
    for (const chunk of LOOKUPS) {
      const include = `#include <${chunk}>`;
      // Not every kind of material has all of these.
      if (!changed.includes(include)) continue;
      changed = swap(changed, include, swap(ShaderChunk[chunk], 'texture2D(', 'pictureAt('));
    }
  }
  if (shade > 0) {
    const last = '#include <color_fragment>';
    changed = swap(changed, last, `${shading(shade)}${last}`);
  }
  return changed;
}

let isHiding = true;

/**
 * Whether repeats are hidden at all. It takes time without a graphics card. Set this
 * before anything is drawn. All materials share it.
 */
export function hideRepeats(hide: boolean): void {
  isHiding = hide;
}

/**
 * Hides that the pictures of a material repeat. It needs a `map`, and its other pictures have to be as
 * large as that. Call this after anything else that changes how the shader looks up its pictures.
 */
export function unrepeated<M extends Material>(material: M, variation: Variation): M {
  const { onBeforeCompile } = material;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    if (isHiding) shader.fragmentShader = varied(shader.fragmentShader, variation);
  };
  // The renderer shares programs between materials with the same key.
  material.customProgramCacheKey = () => (isHiding ? `${key} ${JSON.stringify(variation)}` : key);
  return material;
}
