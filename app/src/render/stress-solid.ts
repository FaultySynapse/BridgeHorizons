import { BufferAttribute, BufferGeometry } from 'three';
import { stripeCoordinate } from './stress-scale';

/** How bright the faces that run away from the viewer are, next to the front, which is 1. */
const SIDE_SHADE = 0.6;
/** The same for the far side of the bridge, which would otherwise blend in with the near one. */
const FAR_SHADE = 0.88;

/** How the solid is spread out across. */
export interface Slabs {
  /** How far each node reaches towards the middle of the bridge. */
  readonly backs: readonly number[];
  /** The front of everything. All members reach to it, so that they compete to be seen. */
  readonly front: number;
  /** Whether there is a second slab on the far side. */
  readonly mirrored: boolean;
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

/** A solid for `StressMaterial`, as built. `edges` are the sides of triangles that no other shares. */
export function solid(
  { nodes, triangles }: { nodes: Float64Array; triangles: Uint32Array },
  edges: Uint32Array,
  slabs: Slabs,
) {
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

/**
 * `values` has two for each node, like stress. They are drawn as shares of `full`, and none as more
 * than `most`.
 */
export function colourSolid(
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
