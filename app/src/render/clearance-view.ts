import { Color, Group, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import type { Rectangle } from '../engine';

/** PLACEHOLDER (#248): plain stripes, until v has seen them. */
const FREE = 0xffffff;
const BLOCKED = 0xe0701a;

/** An area where nothing may be built, and whether something is. */
export interface Kept {
  readonly area: Rectangle;
  readonly blocked: boolean;
}

/** Marks where something else has to get past, with stripes and an edge, in the plane z = 0. */
export class ClearanceView {
  readonly object = new Group();
  private kept: readonly Kept[] = [];

  /** Returns whether that is a change. */
  set(kept: readonly Kept[]): boolean {
    const isSame =
      kept.length === this.kept.length &&
      kept.every(({ area, blocked }, i) => {
        const before = this.kept[i];
        return area === before?.area && blocked === before?.blocked;
      });
    if (isSame) return false;
    this.kept = kept;
    for (const child of this.object.children as Mesh<PlaneGeometry, ShaderMaterial>[]) {
      child.geometry.dispose();
      child.material.dispose();
    }
    this.object.clear();
    for (const { area, blocked } of kept) this.object.add(mark(area, blocked));
    return true;
  }
}

function mark({ left, right, bottom, top }: Rectangle, blocked: boolean): Mesh {
  const [width, height] = [right - left, top - bottom];
  const plane = new PlaneGeometry(width, height);
  const mesh = new Mesh(plane, stripes(width, height, blocked));
  mesh.position.set((left + right) / 2, (bottom + top) / 2, 0);
  return mesh;
}

/** Sizes are in metres. An edge is at least two pixels wide, however far the view is zoomed out. */
function stripes(width: number, height: number, blocked: boolean): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      colour: { value: new Color(blocked ? BLOCKED : FREE).convertLinearToSRGB() },
      strength: { value: blocked ? 1.6 : 1 },
      size: { value: [width, height] },
    },
    vertexShader: /* glsl */ `
      varying vec2 at;
      void main() {
        at = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 colour;
      uniform float strength;
      uniform vec2 size;
      varying vec2 at;
      void main() {
        vec2 inside = 0.5 * size - abs(at);
        float pixel = fwidth(at.x) + fwidth(at.y);
        float edge = step(min(inside.x, inside.y), max(0.08, pixel));
        float across = fract((at.x + at.y) / 2.4);
        float soft = pixel / 2.4;
        float stripe = smoothstep(0.0, soft, across) - smoothstep(0.3, 0.3 + soft, across);
        gl_FragColor = vec4(colour, strength * max(0.55 * edge, 0.05 + 0.13 * stripe));
      }
    `,
  });
}
