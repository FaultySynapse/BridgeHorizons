import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Raycaster,
} from 'three';
import type { AnalysisMesh, AnalysisResult, MaterialId } from '../engine';
import { boundaryEdges } from './boundary';
import type { Form } from './bridge-view';
import { castShadows } from './daylight';
import { type Grain, grainOf } from './grain';
import type { Place } from './layout';
import { lookOf } from './materials';
import { MovingBolts } from './moving-bolts';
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
 * It is not lit, so that the front matches the legend exactly. Darker sides show the depth. It has
 * the two sides that the bridge has. While colours stand for values, all members come forward to the
 * front, so that where they overlap, the one closer to the end of the scale is seen.
 */
export class AnalysisView {
  /** Visible only when there is something to show. */
  readonly object = new Group();
  private readonly width: number;
  private readonly byValue = new StressMaterial();
  /** Made when first shown, because their pictures take a moment. */
  private byMaterial: MeshStandardMaterial[] | null = null;
  private readonly surface = new Mesh<BufferGeometry, Material | Material[]>(new BufferGeometry());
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
  private readonly bolts = new MovingBolts();
  private form: Form | null = null;
  private mesh: AnalysisMesh | null = null;
  private result: AnalysisResult | null = null;
  private slabs: Slabs = {
    count: 0,
    places: [],
    kinds: [],
    grains: [],
    front: 0,
    mirrored: false,
    forward: false,
  };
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
    this.object.add(this.surface, this.outline, this.bracing.object, this.bolts.object);
    this.update();
  }

  /** Whether colours stand for values, so that nothing else may tint them. */
  get coloured(): boolean {
    return this.object.visible && (this.layers.stress || this.layers.strain);
  }

  /**
   * The spot under a ray, or null. Where members overlap, it is in the one that is seen: the one
   * closest to the end of the scale.
   */
  spotUnder(raycaster: Raycaster): Spot | null {
    const { mesh, result, surface } = this;
    if (!mesh || !result || !this.object.visible) return null;
    const { geometry } = surface;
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
      const { tension, compression, longer, shorter } = valuesAt(spot, mesh, result, 0);
      const strength = this.layers.strain
        ? Math.max(longer, shorter)
        : Math.max(tension, compression);
      if (strength > strongest) [found, strongest] = [spot, strength];
    }
    return found;
  }

  /** The index of the member under a ray, where it is drawn now, or null. */
  memberUnder(raycaster: Raycaster): number | null {
    const spot = this.spotUnder(raycaster);
    const member = this.mesh?.members?.findIndex((end) => (spot?.triangle ?? Infinity) < end) ?? -1;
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
    const isSame = JSON.stringify(form) === JSON.stringify(this.form);
    this.form = form;
    // Comes with every preview of a member being drawn.
    if (isSame || !this.mesh) return;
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
    if (mesh) {
      const edges = boundaryEdges(mesh.triangles);
      this.slabs = slabsOf(mesh, form, this.width);
      this.surface.geometry = solid(mesh, edges, this.slabs);
      this.outline.geometry = frontLines(mesh, edges, this.width);
    }
    this.bracing.set(mesh, form?.ties ?? []);
    this.bolts.set(mesh, form?.bolts ?? []);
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

    moveSolid(this.surface.geometry, mesh, result, exaggeration);
    this.bracing.move(result, exaggeration);
    const forward = stress || strain;
    // They would cover the colours where these matter most.
    this.bolts.object.visible = !forward;
    if (!forward) this.bolts.move(result, exaggeration);
    if (forward !== this.slabs.forward) {
      this.slabs.forward = forward;
      spreadSolid(this.surface.geometry, this.slabs, mesh.nodes);
    }
    if (stress) colourSolid(this.surface.geometry, result.stress, 1, Infinity);
    // Strain has no limit to pass, so it never gets the stripes.
    else if (strain) {
      colourSolid(this.surface.geometry, result.strain, this.fullStrain, BELOW_LIMIT);
    }
    if (!forward) this.byMaterial ??= surfaces();
    this.surface.material = forward || !this.byMaterial ? this.byValue : this.byMaterial;
    this.outline.visible = outline;
  }
}

/** How the solid is spread out across. The lists have one for each node. */
interface Slabs {
  readonly count: number;
  readonly places: readonly Place[];
  /** Which of the surfaces it has. */
  readonly kinds: readonly number[];
  readonly grains: readonly Grain[];
  /** The front of everything. */
  readonly front: number;
  /** Whether there is a second slab on the far side. */
  readonly mirrored: boolean;
  /** Whether all members reach to the front, so that they compete to be seen. */
  forward: boolean;
}

const KINDS: readonly MaterialId[] = ['steel', 'concrete', 'timber'];
/**
 * The surfaces while colours stand for nothing: one for each material, and one for what has none.
 * They are flat, so that they need no normals, which would have to change with every movement.
 */
function surfaces(): MeshStandardMaterial[] {
  const flat = { flatShading: true };
  return [
    ...KINDS.map((material) => new MeshStandardMaterial({ ...lookOf(material), ...flat })),
    new MeshStandardMaterial({ color: 0xa9b4bf, ...flat }),
  ];
}
const NO_GRAIN: Grain = ({ x, y }) => [x, y];

function slabsOf({ nodes, triangles, members }: AnalysisMesh, form: Form | null, width: number) {
  const count = nodes.length / 2;
  const front = width / 2;
  const mirrored = form !== null && members !== undefined;
  const places = new Array<Place>(count).fill({ back: -front, front });
  const kinds = new Array<number>(count).fill(KINDS.length);
  const grains = new Array<Grain>(count).fill(NO_GRAIN);
  if (form && members) {
    let triangle = 0;
    members.forEach((end, member) => {
      const place = form.places[member] ?? { back: 0, front };
      const material = form.materials[member];
      const kind = material ? KINDS.indexOf(material) : KINDS.length;
      const grain = grainOf(form.grains[member] ?? []);
      for (; triangle < end; triangle++) {
        for (const node of triangles.subarray(3 * triangle, 3 * triangle + 3)) {
          places[node] = place;
          kinds[node] = kind;
          grains[node] = grain;
        }
      }
    });
  }
  const slabs: Slabs = { count, places, kinds, grains, front, mirrored, forward: false };
  return slabs;
}

// A slab holds four copies of the nodes: front and back faces, then the front and back rims of the
// sides, which are shaded differently.
const COPIES = 4;

/** How far each copy of a node is from the middle. The far slab is the near one, turned over. */
function depthOf({ count, places, front, forward }: Slabs, vertex: number): number {
  const copy = Math.floor(vertex / count);
  const place = places[vertex % count];
  const outer = forward ? front : (place?.front ?? front);
  const inner = place?.back ?? -front;
  const isFar = copy >= COPIES;
  const isFrontOfSlab = copy % 2 === 0;
  if (isFar) return isFrontOfSlab ? -inner : -outer;
  return isFrontOfSlab ? outer : inner;
}

function solid({ nodes, triangles }: AnalysisMesh, edges: Uint32Array, slabs: Slabs) {
  const { count, mirrored } = slabs;
  const vertices = (mirrored ? 2 : 1) * COPIES * count;
  const positions = new Float32Array(vertices * 3);
  const shades = new Float32Array(vertices);
  const normals = new Float32Array(vertices * 3);
  const alongGrain = new Float32Array(vertices * 2);
  for (let vertex = 0; vertex < vertices; vertex++) {
    const node = vertex % count;
    const [x, y] = [nodes[2 * node] ?? 0, nodes[2 * node + 1] ?? 0];
    positions[3 * vertex] = x;
    positions[3 * vertex + 1] = y;
    const copy = Math.floor(vertex / count);
    shades[vertex] = (copy % COPIES < 2 ? 1 : SIDE_SHADE) * (copy < COPIES ? 1 : FAR_SHADE);
    const isRim = copy % COPIES >= 2;
    // The first copies come first, and are faces.
    const [along, across] =
      vertex < count
        ? (slabs.grains[node] ?? NO_GRAIN)({ x, y })
        : [alongGrain[2 * node] ?? 0, alongGrain[2 * node + 1] ?? 0];
    alongGrain[2 * vertex] = along;
    alongGrain[2 * vertex + 1] = isRim ? across + depthOf(slabs, vertex) : across;
    // Only shadows use these, to stay off the faces that throw them. Rims share those of the faces,
    // because a normal of no length would spoil shadows on some graphics cards.
    normals[3 * vertex + 2] = copy % 2 === 0 ? 1 : -1;
  }

  // Sorted by surface, because each is drawn in one go.
  const sorted: number[][] = [...KINDS, null].map(() => []);
  const listOf = (node: number) => sorted[slabs.kinds[node] ?? KINDS.length] ?? [];
  for (let first = 0; first < vertices; first += COPIES * count) {
    for (let i = 0; i < triangles.length; i += 3) {
      const [a = 0, b = 0, c = 0] = triangles.subarray(i, i + 3);
      const [front, back] = [first, first + count];
      listOf(a).push(front + a, front + b, front + c, back + a, back + c, back + b);
    }
    for (let i = 0; i < edges.length; i += 2) {
      const [a = 0, b = 0] = edges.subarray(i, i + 2);
      const [front, back] = [first + 2 * count, first + 3 * count];
      listOf(a).push(front + a, back + a, back + b, front + a, back + b, front + b);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('shade', new BufferAttribute(shades, 1));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(alongGrain, 2));
  geometry.setAttribute('stripe', new BufferAttribute(new Float32Array(vertices), 1));
  geometry.setAttribute('shares', new BufferAttribute(new Float32Array(vertices * 2), 2));
  geometry.setIndex(sorted.flat());
  let from = 0;
  for (const [kind, { length }] of sorted.entries()) {
    if (length > 0) geometry.addGroup(from, length, kind);
    from += length;
  }
  spreadSolid(geometry, slabs, nodes);
  return geometry;
}

/** Puts every copy of the nodes at its depth. */
function spreadSolid(geometry: BufferGeometry, slabs: Slabs, nodes: ArrayLike<number>): void {
  const positions = geometry.getAttribute('position');
  const stripes = geometry.getAttribute('stripe');
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const node = vertex % slabs.count;
    const z = depthOf(slabs, vertex);
    positions.setZ(vertex, z);
    // Stripes follow the material, not the space it moves through.
    stripes.setX(vertex, stripeCoordinate(nodes[2 * node] ?? 0, nodes[2 * node + 1] ?? 0, z));
  }
  positions.needsUpdate = true;
  stripes.needsUpdate = true;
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
