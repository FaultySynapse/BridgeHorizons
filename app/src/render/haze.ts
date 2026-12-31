import { Color, type Material } from 'three';

/** The colour of the air, which is also the plain background. */
export const AIR = new Color(0xdfe9f1);

/** Metres to where things are lost in the air. */
const REACH = 700;

/** Seconds that things around the bridge have moved for. All of the scenery shares this. */
export const clock = { value: 0 };

/** How much of its colour the scenery loses everywhere, from 0 to 1. All of it shares this. */
const fade = { value: 0 };

export function setFade(share: number): void {
  fade.value = share;
}

/** Lets a material of the scenery turn into the colour of the air with distance, or on demand. */
export function hazy<M extends Material>(material: M): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { fade, air: { value: AIR.clone().convertLinearToSRGB() } });
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float fade;\nuniform vec3 air;\nvoid main() {')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float lost = 1.0 - exp(-length(vViewPosition) / ${REACH.toFixed(1)} * 1.6);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air, max(fade, lost));`,
      );
  };
  // Without this the renderer would share programs with materials that have no haze.
  material.customProgramCacheKey = () => 'hazy';
  return material;
}

/** For shaders of our own that need the same. */
export const hazeUniforms = () => ({
  fade,
  air: { value: AIR.clone().convertLinearToSRGB() },
});
