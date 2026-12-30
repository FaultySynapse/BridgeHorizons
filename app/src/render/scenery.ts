import {
  BackSide,
  BoxGeometry,
  type BufferGeometry,
  Euler,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  type Vector3 as Vector,
  Vector2,
  Vector3,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MemberArea } from '../engine';
import { hazeUniforms, hazy, setFade } from './haze';
import { type Bank, landAround } from './land';
import type { Room } from './layout';
import { asphalt, lookOf } from './materials';
import { noise, random, SIZE, texture } from './textures';

/** PLACEHOLDER (#17): a river between two banks, with trees and hills, for every site. In metres. */
const FAR = 150;
const WIDE = 260;
/** How far the slope of a bank reaches into the river, as a share of its height. */
const SLOPE = 1.1;
const TREES = 90;
const CROWNS = 3;
/** How much paler the scenery is while colours on the bridge stand for values. */
const FADED = 0.78;
/** Darker than what can be built on. */
const FOOTING_TINT = 0x9a968c;

/** What is around the bridge. It is only looked at: nothing can be built on it or run into it. */
export class Scenery {
  readonly object = new Group();
  private readonly surroundings = new Group();
  private readonly sky = new Mesh(new SphereGeometry(1, 24, 12), skyMaterial());
  private readonly room: Room;
  private surfaces: Surfaces | null = null;

  constructor(room: Room) {
    this.room = room;
    this.sky.frustumCulled = false;
    // Last, so that only what is not covered gets drawn.
    this.sky.renderOrder = 1;
    this.object.add(this.sky, this.surroundings);
  }

  /** Builds the land around the ground that the player builds on. */
  set(ground: readonly MemberArea[]): void {
    this.surroundings.traverse((object) => {
      if (object instanceof InstancedMesh) object.dispose();
      if (object instanceof Mesh) object.geometry.dispose();
    });
    this.surroundings.clear();
    const land = landAround(ground);
    if (!land) return;
    this.surfaces ??= makeSurfaces(this.room);
    const { surfaces, room } = this;
    for (const bank of land.banks) {
      this.surroundings.add(...landOf(bank, land.water, room, surfaces));
      this.surroundings.add(treesOn(bank, surfaces.leaves));
    }
    for (const { left, right, top } of land.footings) {
      const [width, height, depth] = [right - left, top - land.water + 1, 1.99 * room.front];
      const block = new BoxGeometry(width, height, depth);
      inMetres(block, width, height, depth);
      block.translate((left + right) / 2, top - height / 2, 0);
      const footing = new Mesh(block, surfaces.footing);
      footing.receiveShadow = true;
      this.surroundings.add(footing);
    }
    this.surroundings.add(waterAt(land.water, surfaces.water));
    this.surroundings.add(...hills(land.water, surfaces.hills));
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

interface Surfaces {
  readonly grass: Material;
  readonly earth: Material;
  readonly road: Material;
  readonly water: Material;
  readonly footing: Material;
  readonly leaves: Material;
  readonly hills: Material;
}

function makeSurfaces({ inner }: Room): Surfaces {
  const blades = noise(41, [24, 24], 4);
  const soil = noise(43, [6, 14], 6);
  const leaf = noise(47, [40, 40], 3);
  const waves = noise(53, [10, 10], 4);
  const shades = (values: Float32Array, [r, g, b]: Rgb, least: number, more: number) =>
    texture([10, 10], 'colours', (pixel) => {
      const tone = least + more * (values[pixel] ?? 0);
      return [r * tone, g * tone, b * tone];
    });
  const grass = shades(blades, [104, 112, 66], 0.75, 0.45);
  const earth = shades(soil, [116, 101, 82], 0.65, 0.6);
  const leaves = shades(leaf, [84, 100, 52], 0.25, 1.3);
  leaves.repeat.set(1, 1);
  const far = shades(blades, [96, 112, 70], 0.75, 0.45);
  far.repeat.set(30, 5);
  // The crests catch the sky. Real reflections would take phones too long over so much of the view.
  const water = texture([9, 5], 'colours', (pixel) => {
    const crest = (waves[pixel] ?? 0) ** 2;
    return [48 + 50 * crest, 72 + 52 * crest, 82 + 56 * crest];
  });
  // Sharper than this is hardly seen, and takes longer to draw.
  for (const map of [grass, earth, leaves, far, water]) map.anisotropy = 2;
  return {
    grass: hazy(new MeshLambertMaterial({ map: grass })),
    earth: hazy(new MeshLambertMaterial({ map: earth })),
    road: hazy(new MeshLambertMaterial({ map: asphalt(2 * inner) })),
    // What is built under water still shows a little.
    water: hazy(
      new MeshLambertMaterial({ map: water, transparent: true, opacity: 0.88, depthWrite: false }),
    ),
    footing: hazy(
      new MeshLambertMaterial({ map: lookOf('concrete').map ?? null, color: FOOTING_TINT }),
    ),
    leaves: hazy(new MeshLambertMaterial({ map: leaves })),
    hills: hazy(new MeshLambertMaterial({ map: far })),
  };
}

type Rgb = readonly [number, number, number];

/** Open land beside the bridge with a road on it, and a slope down to the river behind. */
function landOf(bank: Bank, water: number, { front, inner }: Room, surfaces: Surfaces): Mesh[] {
  const { side, top } = bank;
  const height = top - water + 1;
  const { grass, earth, road } = surfaces;

  // A little behind the front of the bridge, so that members show where they reach into it.
  const face = 0.998 * front;
  const open = new BoxGeometry(WIDE, height, FAR + face);
  inMetres(open, WIDE, height, FAR + face);
  open.translate(bank.outer + (side * WIDE) / 2, top - height / 2, (face - FAR) / 2);
  const cut = [earth, earth, grass, earth, earth, earth];

  // Seen from the front, with its foot in the water.
  const profile = new Shape(
    [
      [bank.outer, top],
      [bank.outer, top - height],
      [bank.inner - side * SLOPE * height, top - height],
      [bank.inner, top],
    ].map(([x, y]) => new Vector2(x, y)),
  );
  const slope = new ExtrudeGeometry(profile, { depth: FAR - front, bevelEnabled: false });
  slope.translate(0, 0, -FAR);
  overGround(slope);

  const strip = new PlaneGeometry(WIDE, 2 * inner).rotateX(-Math.PI / 2);
  inMetres(strip, WIDE, 2 * inner);
  strip.translate(bank.outer + (side * WIDE) / 2, top + 0.03, 0);

  const meshes = [new Mesh(open, cut), new Mesh(slope, [earth, grass]), new Mesh(strip, road)];
  for (const mesh of meshes) mesh.receiveShadow = true;
  return meshes;
}

function waterAt(height: number, surface: Material): Mesh {
  const plane = new PlaneGeometry(900, 500).rotateX(-Math.PI / 2);
  inMetres(plane, 900, 500);
  const water = new Mesh(plane.translate(0, height, -100), surface);
  // Before the grid and everything else that is see-through.
  water.renderOrder = -1;
  water.receiveShadow = true;
  return water;
}

/** Three rows, each higher and further away. */
function hills(foot: number, surface: Material): Mesh[] {
  return [0, 1, 2].map((row) => {
    const [width, depth] = [1500, 140];
    const plane = new PlaneGeometry(width, depth, 120, 16).rotateX(-Math.PI / 2);
    const rise = noise(61 + row, [6 + 3 * row, 5], 5);
    const position = plane.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i) / width + 0.5;
      const back = 0.5 - position.getZ(i) / depth;
      const pixel = Math.floor(back * (SIZE / 2)) * SIZE + (Math.floor(u * SIZE) % SIZE);
      const slope = Math.sin((Math.min(1, 1.4 * back) * Math.PI) / 2);
      position.setY(i, slope * (3 + 28 * (row + 1) * (rise[pixel] ?? 0)));
    }
    plane.computeVertexNormals();
    return new Mesh(plane.translate(0, foot - 0.5, -FAR - depth / 2 - 90 * row), surface);
  });
}

/** Clumps of leaves on open land, well behind the road. */
function treesOn({ side, outer, top }: Bank, surface: Material): InstancedMesh {
  const crown = new IcosahedronGeometry(1, 1);
  // Neighbouring triangles share their corners after this, and look smooth.
  crown.deleteAttribute('normal');
  crown.deleteAttribute('uv');
  const round = mergeVertices(crown);
  const position = round.getAttribute('position');
  const next = random(side < 0 ? 71 : 73);
  for (let i = 0; i < position.count; i++) {
    const swell = 0.85 + 0.3 * next();
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    position.setXYZ(i, swell * x, swell * y, swell * z);
  }
  round.computeVertexNormals();
  overGround(round);
  const trees = new InstancedMesh(round, surface, TREES * CROWNS);
  for (let tree = 0; tree < TREES; tree++) {
    const x = outer + side * (6 + 150 * next());
    const z = -38 - 100 * next();
    const size = 1.4 + 1.6 * next();
    for (let i = 0; i < CROWNS; i++) {
      const width = size * (0.75 + 0.3 * next());
      const place = new Vector3(x + size * next(), top + size * (0.8 + 0.5 * i), z + size * next());
      const turn = new Quaternion().setFromEuler(new Euler(6 * next(), 6 * next(), 0));
      const scale = new Vector3(width, width, width);
      trees.setMatrixAt(CROWNS * tree + i, new Matrix4().compose(place, turn, scale));
    }
  }
  return trees;
}

/** Texture coordinates in metres for a plane, or for a box of this size. */
function inMetres(geometry: BufferGeometry, width: number, height: number, depth = 0): void {
  const uv = geometry.getAttribute('uv');
  const sides = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ] as const;
  for (let i = 0; i < uv.count; i++) {
    const [across, up] = depth > 0 ? (sides[Math.floor(i / 4)] ?? [1, 1]) : [width, height];
    uv.setXY(i, across * uv.getX(i), up * uv.getY(i));
  }
}

/** Texture coordinates by the place seen from above, or from the front where it faces that way. */
function overGround(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = position.clone();
  for (let i = 0; i < position.count; i++) {
    const isFront = Math.abs(normal.getZ(i)) > 0.7;
    uv.setXYZ(i, position.getX(i), isFront ? position.getY(i) : position.getZ(i), 0);
  }
  geometry.setAttribute('uv', uv);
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
