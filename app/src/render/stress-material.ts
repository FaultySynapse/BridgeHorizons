import { Color, ShaderMaterial } from 'three';
import { STRESS_TO_SCALE, stressTexture } from './stress-scale';

/** PLACEHOLDER: one colour for a structure that shows only movement, until the art direction (#17). */
const PLAIN = new Color(0xa9b4bf);
/** Width of the dark rim just inside the limit, in pixels of the screen. */
const RIM = 2.5;
/** How far the most stressed faces are pulled forward. About 4 cm at a distance of 40 m. */
const LEAD = 1e-4;

/** A number that the shader reads as a float, which it does not take a whole number for. */
const glsl = (value: number) => value.toFixed(6);

/**
 * Colours a surface by stress, which it works out anew at every pixel.
 *
 * Its geometry has four attributes of its own: `shares` in tension and compression, `shade` for how
 * bright a face is, and `stripe` for where it is across the overload stripes.
 */
export class StressMaterial extends ShaderMaterial {
  constructor() {
    super({
      uniforms: {
        scale: { value: stressTexture() },
        plain: { value: PLAIN },
        coloured: { value: true },
      },
      vertexShader,
      fragmentShader,
    });
  }

  /** Whether to show stress, or one plain colour. */
  get coloured(): boolean {
    return this.uniforms.coloured?.value;
  }

  set coloured(coloured: boolean) {
    if (this.uniforms.coloured) this.uniforms.coloured.value = coloured;
  }
}

// Members that overlap have faces in the same place. Of those, the graphics card shows the one
// pulled furthest forward: a front before the rim of a side, then whichever is closer to its limit.
const vertexShader = /* glsl */ `
  uniform bool coloured;
  attribute vec2 shares;
  attribute float shade;
  attribute float stripe;
  varying vec2 vShares;
  varying float vShade;
  varying float vStripe;

  void main() {
    vShares = shares;
    vShade = shade;
    vStripe = stripe;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    float worst = coloured ? max(shares.x, shares.y) : 0.0;
    float lead = worst / (1.0 + worst) + (shade < 1.0 ? 0.0 : 1.0);
    gl_Position.z -= ${glsl(LEAD)} * lead * gl_Position.w;
  }
`;

const fragmentShader = /* glsl */ `
  uniform bool coloured;
  uniform vec3 plain;
  uniform sampler2D scale;
  varying vec2 vShares;
  varying float vShade;
  varying float vStripe;

  void main() {
    float worst = max(vShares.x, vShares.y);
    float change = fwidth(worst);
    vec3 colour = plain;
    if (coloured) {
      float stress = vShares.x >= vShares.y ? vShares.x : -vShares.y;
      bool rim = worst > 1.0 && worst - 1.0 < ${glsl(RIM)} * change;
      // The dark stripes are the upper half of the texture.
      colour = texture2D(scale, vec2(stress * ${glsl(STRESS_TO_SCALE)} + 0.5, rim ? 0.75 : vStripe)).rgb;
    }
    gl_FragColor = vec4(colour * vShade, 1.0);
    #include <colorspace_fragment>
  }
`;
