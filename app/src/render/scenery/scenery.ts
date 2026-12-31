import {
  BackSide,
  Group,
  InstancedMesh,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  type Vector3 as Vector,
} from 'three';
import { type Backdrop, SETTINGS } from '../../backdrop';
import type { Clearance } from '../../engine';
import { hazeUniforms, setFade } from '../haze';
import type { Room } from '../layout';
import { type Ground, landAround } from './land';
import { Motion } from './motion';
import { thatPass } from './passing';
import { DRAWN } from './section';
import { makeSurfaces, type Surfaces } from './surfaces';
import { TEMPLATES } from './templates';

/** How much paler the scenery is while colours on the bridge stand for values. */
export const FADED = 0.78;

/** What is around the bridge. It is only looked at: nothing can be built on it or run into it. */
export class Scenery {
  readonly object = new Group();
  private readonly surroundings = new Group();
  private readonly sky = new Mesh(new SphereGeometry(1, 24, 12), skyMaterial());
  private readonly room: Room;
  private readonly backdrop: Backdrop;
  private readonly surfaces: Surfaces;
  private readonly motion = new Motion();
  private seconds = 0;

  constructor(room: Room, backdrop: Backdrop) {
    this.room = room;
    this.backdrop = backdrop;
    this.surfaces = makeSurfaces(room);
    // First, or it would cover the bottom of the gap, which leaves no depth.
    this.sky.renderOrder = DRAWN.sky;
    this.sky.frustumCulled = false;
    this.object.add(this.sky, this.surroundings);
  }

  /** Builds the place around the ground that the player builds on, with what gets past the bridge. */
  set(ground: readonly Ground[], passing: readonly Clearance[] = []): void {
    this.surroundings.traverse((object) => {
      if (object instanceof InstancedMesh) object.dispose();
      if (object instanceof Mesh) object.geometry.dispose();
    });
    this.surroundings.clear();
    this.motion.clear();
    const { room, surfaces, motion, backdrop } = this;
    const { below, stream = 0 } = SETTINGS[backdrop];
    const land = landAround(ground, below);
    if (!land) return;
    const place = { ...land, room, surfaces, stream, motion };
    this.surroundings.add(...TEMPLATES[backdrop](place), ...thatPass(place, passing));
    motion.at(this.seconds);
  }

  /** Moves on what moves, by this many seconds. */
  pass(seconds: number): void {
    this.seconds += seconds;
    this.motion.at(this.seconds);
  }

  /** Makes it pale, so that it does not compete with colours that stand for values. */
  setFaded(faded: boolean): void {
    setFade(faded ? FADED : 0);
  }

  /** The sky is around wherever the camera is. */
  follow(camera: Vector): void {
    this.sky.position.copy(camera);
  }
}

function skyMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: hazeUniforms(),
    vertexShader: /* glsl */ `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // Behind everything, however far the view is zoomed out.
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float fade;
      uniform vec3 air;
      varying vec3 direction;
      void main() {
        float up = clamp(normalize(direction).y * 1.8, 0.0, 1.0);
        vec3 colour = mix(air, vec3(0.42, 0.60, 0.82), pow(up, 0.6));
        gl_FragColor = vec4(mix(colour, air, fade), 1.0);
      }
    `,
  });
}
