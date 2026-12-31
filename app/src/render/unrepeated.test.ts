import {
  MeshLambertMaterial,
  type MeshStandardMaterial,
  ShaderLib,
  type WebGLRenderer,
} from 'three';
import { expect, test } from 'vitest';
import { hazy } from './haze';
import { solidMaterial } from './materials';
import { hideRepeats, unrepeated, varied } from './unrepeated';

const { lambert, physical } = ShaderLib;
/** What the renderer would compile. */
function shaderOf(material: MeshLambertMaterial, fragmentShader = lambert.fragmentShader): string {
  const shader = { uniforms: {}, vertexShader: '', fragmentShader };
  material.onBeforeCompile(shader as never, {} as WebGLRenderer);
  return shader.fragmentShader;
}

test('every picture of a material is taken from the same places', () => {
  const shader = varied(physical.fragmentShader, { shift: [1, 1] });
  for (const picture of ['map, vMapUv', 'bumpMap, vBumpMapUv', 'normalMap, vNormalMapUv']) {
    expect(shader).toContain(`pictureAt( ${picture}`);
    expect(shader).not.toContain(`texture2D( ${picture}`);
  }
  expect(shader).toContain('pictureAt( roughnessMap, vRoughnessMapUv )');
});

test('leaves the slopes to the renderer, because giving them is slow', () => {
  expect(varied(physical.fragmentShader, { shift: [1, 1] })).not.toContain('textureGrad');
});

test('a place only jumps where nothing of it shows', () => {
  const shader = varied(lambert.fragmentShader, { shift: [1, 0] });
  const [, sums = ''] = /float area = floor\(level\);([^}]*)}/.exec(shader) ?? [];
  // These sums mean the same in both languages, once numbers are declared as here.
  const run = sums.replace(/const vec2 far.*/, '').replaceAll('float ', 'const ');
  const placesAt = new Function(
    'level',
    `const area = Math.floor(level), far = 1, fract = (x) => x;
    const mod = (x, y) => x % y, mix = (a, b, share) => a + (b - a) * share;
    const smoothstep = (from, to, x) => {
      const share = Math.min(1, Math.max(0, (x - from) / (to - from)));
      return share * share * (3 - 2 * share);
    };
    let placeEven, placeOdd, shareOdd;
    ${run}
    return { placeEven, placeOdd, shareOdd };`,
  ) as (level: number) => { placeEven: number; placeOdd: number; shareOdd: number };
  for (let area = 1; area <= 7; area++) {
    const [before, after] = [placesAt(area - 0.1), placesAt(area + 0.1)];
    const isOdd = area % 2 === 1;
    for (const { placeEven, placeOdd, shareOdd } of [before, after]) {
      expect(shareOdd).toBe(isOdd ? 1 : 0);
      expect(isOdd ? placeOdd : placeEven).toBe(area);
    }
    expect(placesAt(area + 0.5).shareOdd).toBeCloseTo(0.5);
  }
});

test('only parts that may move do, and only in the direction they may', () => {
  expect(varied(lambert.fragmentShader, { shift: [1, 0] })).toContain('vec2(1, 0)');
  expect(varied(lambert.fragmentShader, { shade: 0.1 })).not.toContain('pictureAt');
});

test('makes large areas lighter and darker', () => {
  const shader = varied(lambert.fragmentShader, { shade: 0.1 });
  const at = shader.indexOf('diffuseColor.rgb *= 1.0 + 0.100');
  expect(at).toBeGreaterThan(shader.indexOf('#include <map_fragment>'));
  expect(at).toBeLessThan(shader.indexOf('#include <color_fragment>'));
});

test('what is built of a material gets its variation', () => {
  const key = (material: 'steel' | 'cable') => solidMaterial(material).customProgramCacheKey();
  expect(key('steel')).not.toBe(key('cable'));
});

test('fails if there is nothing to change, as after an update of the renderer', () => {
  expect(() => varied('void main() {}', { shade: 0.1 })).toThrow();
});

test('keeps other changes to the shader', () => {
  const shader = shaderOf(unrepeated(hazy(new MeshLambertMaterial()), { shift: [1, 1] }));
  expect(shader).toContain('float lost');
  expect(shader).toContain('findPlaces(vMapUv);');
});

test('materials only share a program if their shaders are the same', () => {
  const key = (material: MeshLambertMaterial | MeshStandardMaterial) =>
    material.customProgramCacheKey();
  const [a, b] = [{ shift: [1, 1] }, { shift: [1, 0] }] as const;
  const plain = () => new MeshLambertMaterial();
  expect(key(unrepeated(plain(), a))).toBe(key(unrepeated(plain(), { ...a })));
  expect(key(unrepeated(plain(), a))).not.toBe(key(unrepeated(plain(), b)));
  expect(key(unrepeated(plain(), a))).not.toBe(key(unrepeated(hazy(plain()), a)));
  expect(key(unrepeated(plain(), a))).not.toBe(key(plain()));
});

test('changes no shader for a slow device', () => {
  const material = unrepeated(new MeshLambertMaterial(), { shift: [1, 1], shade: 0.1 });
  hideRepeats(false);
  expect(shaderOf(material)).toBe(lambert.fragmentShader);
  expect(material.customProgramCacheKey()).toBe(new MeshLambertMaterial().customProgramCacheKey());
  hideRepeats(true);
  expect(shaderOf(material)).not.toBe(lambert.fragmentShader);
});
