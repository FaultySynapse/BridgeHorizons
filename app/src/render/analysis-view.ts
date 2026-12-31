import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  type Raycaster,
} from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { boundaryEdges } from './boundary';
import type { Form } from './bridge-view';
import { castShadows } from './daylight';
import { MovingDress } from './dress/moving-dress';
import { Readiness } from './dress/readiness';
import { MovingBracing } from './moving-bracing';
import { type Spot, type SpotValues, spotAt, valuesAt } from './spot';
import { StressMaterial } from './stress-material';
import { stripeCoordinate } from './stress-scale';

export interface Layers {
  /** Colour by stress. */
  stress: boolean;
  /** Colour by strain instead. Only when `stress` is off. */
  strain: boolean;
  /** How many times to enlarge movement, or 0 to draw the structure where it was built. */
  exaggeration: number;
  /** Outline where the structure was built, to compare with where it moved. */
  outline: boolean;
  /** Arrows for what acts on the structure from outside. */
  forces: boolean;
}

/** Faces closer together than this along a ray, in metres, are in the same place. */
const SAME_PLACE = 0.01;

/** The most that is drawn without stripes, as a share of the limit. */
const BELOW_LIMIT = 0.999;

/** How bright the faces that run away from the viewer are, next to the front, which is 1. */
const SIDE_SHADE = 0.6;
/** The same for the far side of the bridge, which would otherwise blend in with the near one. */
const FAR_SHADE = 0.88;

/**
 * Draws an analysed structure, coloured by stress or strain and moved by the loads.
 *
 * Colours are not lit, so that the front matches the legend exactly. Darker sides show the depth. It
 * has the two sides that the bridge has. All members come forward to the front, so that where they
 * overlap, the one closer to the end of the scale is seen. Without colours, it shows what the bridge
 * is made of.
 */
export class AnalysisView {
  /** Visible only when there is something to show. */
  readonly object = new Group();
  private readonly width: number;
  private readonly surface = new Mesh(new BufferGeometry(), new StressMaterial());
  private readonly outline = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({
      color: 0x1d2733,
      transparent: true,
      opacity: 0.6,
      depthTest: false,
      toneMapped: false,
    }),
  );
  private readonly bracing = new MovingBracing();
  private readonly dressed = new MovingDress();
  private readonly readiness = new Readiness();
  /** Whether that has yet to take on the newest mesh and form. */
  private isDressOld = false;
  /** Whether the surface is out of sight, and has yet to go where the structure is. */
  private isSurfaceOld = false;
  /** Whether these have yet to be made for the newest mesh. Only once seen, so that breaks are quick. */
  private isSurfaceUnmade = false;
  private isOutlineUnmade = false;
  /** Of the newest mesh, once needed. */
  private edges: Uint32Array | null = null;
  private form: Form | null = null;
  private mesh: AnalysisMesh | null = null;
  private result: AnalysisResult | null = null;
  private fullStrain = 1;
  private layers: Layers = {
    stress: false,
    strain: false,
    exaggeration: 0,
    outline: false,
    forces: false,
  };

  /** `width` is the out-of-plane size of the structure in metres. */
  constructor(width: number) {
    this.width = width;
    // Movement changes the bounds on every update, and the structure is rarely out of view.
    this.surface.frustumCulled = false;
    castShadows(this.surface);
    this.object.add(
      this.surface,
      this.outline,
      this.bracing.object,
      this.dressed.object,
      this.readiness.object,
    );
    this.update();
  }

  /** Whether colours stand for values, so that nothing else may tint them. */
  get coloured(): boolean {
    return this.object.visible && (this.layers.stress || this.layers.strain);
  }

  /**
   * The spot under a ray, or null. Where members overlap, it is in the one that is seen: the one
   * closest to the end of the scale, or without colours the one in front.
   */
  spotUnder(raycaster: Raycaster): Spot | null {
    const { mesh, result, surface } = this;
    if (!mesh || !result || !this.object.visible) return null;
    this.makeSurface(mesh);
    const { geometry } = surface;
    if (this.isSurfaceOld) moveSolid(geometry, mesh, result, this.layers.exaggeration);
    this.isSurfaceOld = false;
    // They were for the shape before it moved.
    geometry.boundingSphere = null;
    geometry.boundingBox = null;
    const hits = raycaster.intersectObject(surface, false);
    const nearest = hits[0]?.distance ?? 0;
    const count = mesh.nodes.length / 2;
    let found: Spot | null = null;
    let strongest = -1;
    for (const { distance, face, barycoord, point } of hits) {
      if (!face || !barycoord || distance > nearest + SAME_PLACE) continue;
      const mix = new Map<number, number>();
      for (const [vertex, weight] of [
        [face.a, barycoord.x],
        [face.b, barycoord.y],
        [face.c, barycoord.z],
      ] as const) {
        const node = vertex % count;
        mix.set(node, (mix.get(node) ?? 0) + weight);
      }
      const spot = spotAt(mesh, mix, point.z);
      if (!spot) continue;
      const strength = this.prominence(spot, mesh, result);
      if (strength > strongest) [found, strongest] = [spot, strength];
    }
    return found;
  }

  /** What decides which of several members at one place is seen. The highest is. */
  private prominence(spot: Spot, mesh: AnalysisMesh, result: AnalysisResult): number {
    if (!this.coloured) return this.form?.places[this.memberOf(spot) ?? -1]?.front ?? 0;
    const { tension, compression, longer, shorter } = valuesAt(spot, mesh, result, 0);
    return this.layers.strain ? Math.max(longer, shorter) : Math.max(tension, compression);
  }

  /** The index of the member under a ray, where it is drawn now, or null. */
  memberUnder(raycaster: Raycaster): number | null {
    const spot = this.spotUnder(raycaster);
    return spot && this.memberOf(spot);
  }

  private memberOf({ triangle }: Spot): number | null {
    const member = this.mesh?.members?.findIndex((end) => triangle < end) ?? -1;
    return member === -1 ? null : member;
  }

  /** What a spot shows now, at the place where it is drawn. Null if this mesh does not have it. */
  valuesAt(spot: Spot): SpotValues | null {
    const { mesh, result } = this;
    if (!mesh || !result || 3 * spot.triangle >= mesh.triangles.length) return null;
    return valuesAt(spot, mesh, result, this.layers.exaggeration);
  }

  /**
   * How to spread out the members across. Without it, all are one block. It may change while a mesh
   * is shown, and has to be of the same members then.
   */
  setForm(form: Form): void {
    const isSame = form.key === this.form?.key;
    // Comes with every preview of a member being drawn.
    if (isSame) return;
    this.form = form;
    if (!this.mesh) return;
    this.build();
    this.update();
  }

  /** Shows nothing until a result for this mesh follows. */
  setMesh(mesh: AnalysisMesh | null, form = this.form): void {
    this.form = form;
    this.mesh = mesh;
    this.result = null;
    this.build();
    this.update();
  }

  private build(): void {
    const { mesh, form } = this;
    this.surface.geometry.dispose();
    this.outline.geometry.dispose();
    this.edges = null;
    this.isSurfaceUnmade = true;
    this.isOutlineUnmade = true;
    this.bracing.set(mesh, form?.ties ?? []);
    this.isDressOld = true;
    this.readiness.set((mesh && form?.dress) ?? null);
  }

  private makeSurface(mesh: AnalysisMesh): void {
    if (!this.isSurfaceUnmade) return;
    this.isSurfaceUnmade = false;
    const slabs = slabsOf(mesh, this.form, this.width);
    this.surface.geometry = solid(mesh, this.edgesOf(mesh), slabs);
  }

  private makeOutline(mesh: AnalysisMesh): void {
    if (!this.isOutlineUnmade) return;
    this.isOutlineUnmade = false;
    this.outline.geometry = frontLines(mesh, this.edgesOf(mesh), this.width);
  }

  private edgesOf({ triangles }: AnalysisMesh): Uint32Array {
    this.edges ??= boundaryEdges(triangles);
    return this.edges;
  }

  setResult(result: AnalysisResult): void {
    const count = this.mesh?.nodes.length ?? 0;
    if (result.stress.length !== count || result.displacements.length !== count) {
      throw new Error('The result belongs to another mesh');
    }
    this.result = result;
    this.update();
  }

  /** The strain at the ends of the scale. Anything larger looks the same. */
  setFullStrain(strain: number): void {
    if (strain === this.fullStrain) return;
    this.fullStrain = strain;
    if (this.layers.strain) this.update();
  }

  setLayers(layers: Layers): void {
    this.layers = layers;
    this.update();
  }

  private update(): void {
    const { mesh, result } = this;
    const { stress, strain, exaggeration, outline } = this.layers;
    this.object.visible =
      mesh !== null && result !== null && (stress || strain || exaggeration > 0);
    if (!mesh || !result || !this.object.visible) return;

    this.bracing.move(result, exaggeration);
    const isColoured = stress || strain;
    this.surface.visible = isColoured;
    this.isSurfaceOld = !isColoured;
    // Bolts and plates would cover the colours where these matter most.
    this.dressed.object.visible = !isColoured;
    this.readiness.object.visible = !isColoured;
    if (isColoured) {
      this.makeSurface(mesh);
      moveSolid(this.surface.geometry, mesh, result, exaggeration);
    } else {
      if (this.isDressOld) this.dressed.set(mesh, this.form?.dress ?? null);
      this.isDressOld = false;
      this.dressed.move(result, exaggeration);
    }
    if (stress) colourSolid(this.surface.geometry, result.stress, 1, Infinity);
    // Strain has no limit to pass, so it never gets the stripes.
    else if (strain) {
      colourSolid(this.surface.geometry, result.strain, this.fullStrain, BELOW_LIMIT);
    }
    if (outline) this.makeOutline(mesh);
    this.outline.visible = outline;
  }
}

/** How the solid is spread out across. */
interface Slabs {
  /** How far each node reaches towards the middle of the bridge. */
  readonly backs: readonly number[];
  /** The front of everything. All members reach to it, so that they compete to be seen. */
  readonly front: number;
  /** Whether there is a second slab on the far side. */
  readonly mirrored: boolean;
}

function slabsOf({ nodes, triangles, members }: AnalysisMesh, form: Form | null, width: number) {
  const front = width / 2;
  const slabs = {
    backs: new Array<number>(nodes.length / 2).fill(-front),
    front,
    mirrored: form !== null && members !== undefined,
  };
  let triangle = 0;
  for (const [member, end] of (form && members ? members : []).entries()) {
    for (; triangle < end; triangle++) {
      for (const node of triangles.subarray(3 * triangle, 3 * triangle + 3)) {
        slabs.backs[node] = form?.places[member]?.back ?? 0;
      }
    }
  }
  return slabs;
}

// A slab holds four copies of the nodes: front and back faces, then the front and back rims of the
// sides, which are shaded differently.
const COPIES = 4;

/** How far each copy of a node is from the middle. The far slab is the near one, turned over. */
function depthOf({ backs, front }: Slabs, vertex: number): number {
  const copy = Math.floor(vertex / backs.length);
  const back = backs[vertex % backs.length] ?? -front;
  const isFrontOfSlab = copy % 2 === 0;
  if (copy >= COPIES) return isFrontOfSlab ? -back : -front;
  return isFrontOfSlab ? front : back;
}

function solid({ nodes, triangles }: AnalysisMesh, edges: Uint32Array, slabs: Slabs) {
  const count = slabs.backs.length;
  const vertices = (slabs.mirrored ? 2 : 1) * COPIES * count;
  const positions = new Float32Array(vertices * 3);
  const shades = new Float32Array(vertices);
  const stripes = new Float32Array(vertices);
  const normals = new Float32Array(vertices * 3);
  for (let vertex = 0; vertex < vertices; vertex++) {
    const node = vertex % count;
    const [x, y] = [nodes[2 * node] ?? 0, nodes[2 * node + 1] ?? 0];
    const z = depthOf(slabs, vertex);
    positions.set([x, y, z], 3 * vertex);
    const copy = Math.floor(vertex / count);
    shades[vertex] = (copy % COPIES < 2 ? 1 : SIDE_SHADE) * (copy < COPIES ? 1 : FAR_SHADE);
    // Only shadows use these, to stay off the faces that throw them. All have some length, because
    // one of none would spoil shadows on some graphics cards.
    normals[3 * vertex + 2] = copy % 2 === 0 ? 1 : -1;
    // Stripes follow the material, not the space it moves through.
    stripes[vertex] = stripeCoordinate(x, y, z);
  }

  const index = new Uint32Array(
    (vertices / (COPIES * count)) * (2 * triangles.length + 3 * edges.length),
  );
  let at = 0;
  const face = (a: number, b: number, c: number) => {
    index[at++] = a;
    index[at++] = b;
    index[at++] = c;
  };
  for (let first = 0; first < vertices; first += COPIES * count) {
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] as number;
      const b = triangles[i + 1] as number;
      const c = triangles[i + 2] as number;
      const back = first + count;
      face(first + a, first + b, first + c);
      face(back + a, back + c, back + b);
    }
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i] as number;
      const b = edges[i + 1] as number;
      const front = first + 2 * count;
      const back = first + 3 * count;
      face(front + a, back + a, back + b);
      face(front + a, back + b, front + b);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('shade', new BufferAttribute(shades, 1));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('stripe', new BufferAttribute(stripes, 1));
  geometry.setAttribute('shares', new BufferAttribute(new Float32Array(vertices * 2), 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

function moveSolid(
  geometry: BufferGeometry,
  { nodes }: AnalysisMesh,
  { displacements }: AnalysisResult,
  exaggeration: number,
): void {
  const positions = geometry.getAttribute('position');
  const count = nodes.length / 2;
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const i = 2 * (vertex % count);
    positions.setXY(
      vertex,
      (nodes[i] ?? 0) + exaggeration * (displacements[i] ?? 0),
      (nodes[i + 1] ?? 0) + exaggeration * (displacements[i + 1] ?? 0),
    );
  }
  positions.needsUpdate = true;
}

/**
 * `values` has two for each node, like stress. They are drawn as shares of `full`, and none as more
 * than `most`.
 */
function colourSolid(
  geometry: BufferGeometry,
  values: Float32Array,
  full: number,
  most: number,
): void {
  const { array } = geometry.getAttribute('shares');
  const count = values.length;
  for (let i = 0; i < count; i++) array[i] = Math.min((values[i] ?? 0) / full, most);
  for (let to = count; to < array.length; to += count) array.copyWithin(to, 0, count);
  geometry.getAttribute('shares').needsUpdate = true;
}

function frontLines({ nodes }: AnalysisMesh, edges: Uint32Array, width: number): BufferGeometry {
  const positions = new Float32Array(edges.length * 3);
  edges.forEach((node, i) => {
    positions.set([nodes[2 * node] ?? 0, nodes[2 * node + 1] ?? 0, width / 2], 3 * i);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  return geometry;
}
