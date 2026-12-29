import { Color, ShaderMaterial, type WebGLRenderer } from 'three';
import { STRESS_TO_SCALE, stressTexture } from './stress-scale';

/** PLACEHOLDER: one colour for a structure that shows only movement, until the art direction (#17). */
const PLAIN = new Color(0xa9b4bf);
/** Width of the dark rim just inside the limit, in CSS pixels. */
const RIM = 1.5;
/**
 * How far a front is pulled forward, as a share of the depth range. About 2 cm at a distance of
 * 40 m, and up to twice that when stressed.
 */
const LEAD = 5e-5;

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
        rim: { value: RIM },
      },
      vertexShader,
      fragmentShader,
    });
  }

  /** Keeps the rim as wide on a screen with finer pixels. */
  override onBeforeRender(renderer: WebGLRenderer): void {
    if (this.uniforms.rim) this.uniforms.rim.value = RIM * renderer.getPixelRatio();
  }

  /** Whether to show stress, or one plain colour. */
  get coloured(): boolean {
    return this.uniforms.coloured?.value;
  }

  set coloured(coloured: boolean) {
    if (this.uniforms.coloured) this.uniforms.coloured.value = coloured;
  }
}

const vertexShader = /* glsl */ `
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
  }
`;

// Members that overlap have faces in the same place. Of those, the graphics card shows the one
// pulled furthest forward: a front before the edge of a side, then whichever is closer to its limit.
// That is settled at each pixel, because stress can pass through zero between nodes.
const fragmentShader = /* glsl */ `
  uniform bool coloured;
  uniform float rim;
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
      bool atRim = worst > 1.0 && worst - 1.0 < rim * change;
      // The dark stripes are the upper half of the texture.
      colour = texture2D(scale, vec2(stress * ${glsl(STRESS_TO_SCALE)} + 0.5, atRim ? 0.75 : vStripe)).rgb;
    }
    gl_FragColor = vec4(colour * vShade, 1.0);
    // Halfway, because a blended 1 can come out just below 1.
    float lead = (coloured ? worst / (1.0 + worst) : 0.0) + (vShade < 0.8 ? 0.0 : 1.0);
    gl_FragDepth = gl_FragCoord.z - ${glsl(LEAD)} * lead;
    #include <colorspace_fragment>
  }
`;
