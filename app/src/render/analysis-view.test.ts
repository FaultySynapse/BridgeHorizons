import {
  type BufferAttribute,
  DoubleSide,
  InstancedMesh,
  type LineSegments,
  type Material,
  Mesh,
  Raycaster,
  Vector3,
} from 'three';
import { expect, test } from 'vitest';
import { AnalysisView } from './analysis-view';
import type { Piece } from './dress/pieces';
import { StressMaterial } from './stress-material';
import { stripeCoordinate } from './stress-scale';

/** A 2 m by 1 m rectangle of two triangles. */
const mesh = {
  nodes: new Float64Array([0, 0, 2, 0, 2, 1, 0, 1]),
  triangles: new Uint32Array([0, 1, 2, 0, 2, 3]),
};
const result = {
  stress: new Float32Array([0, 0, 0.5, 0, 0, 0.5, 1, 1]),
  strain: new Float32Array([0, 0, 0.001, 0.0003, 0, 0.002, 0, 0]),
  displacements: new Float64Array([0, 0, 0.01, 0, 0.01, -0.02, 0, 0]),
  weights: new Float32Array(),
  ground: new Float32Array(),
};

function view() {
  const view = new AnalysisView(4);
  const [surface, outline] = view.object.children as [Mesh, LineSegments];
  return { view, surface, outline };
}

/** Volume inside a closed surface. Positive only if every face points outwards. */
function volume({ geometry }: Mesh): number {
  const at = geometry.getAttribute('position');
  const index = geometry.index?.array ?? [];
  let sum = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) =>
      new Vector3().fromBufferAttribute(at, index[i + k] ?? 0),
    ) as [Vector3, Vector3, Vector3];
    sum += a.dot(b.cross(c)) / 6;
  }
  return sum;
}

test('makes a closed solid of the right size, facing outwards', () => {
  const { view: v, surface, outline } = view();
  v.setMesh(mesh);
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: true, forces: false });
  v.setResult(result);
  expect(volume(surface)).toBeCloseTo(2 * 1 * 4);
  surface.geometry.computeBoundingBox();
  expect(surface.geometry.boundingBox?.min.z).toBe(-2);
  expect(surface.geometry.boundingBox?.max.z).toBe(2);
  // Four outer sides. The one the triangles share is not an edge.
  expect(outline.geometry.getAttribute('position').count).toBe(8);
});

test('shows only when there is a result and a layer is on', () => {
  const { view: v, outline } = view();
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  expect(v.object.visible).toBe(false);
  v.setMesh(mesh);
  expect(v.object.visible).toBe(false);
  v.setResult(result);
  expect(v.object.visible).toBe(true);
  v.setLayers({ stress: false, strain: false, exaggeration: 0, outline: false, forces: false });
  expect(v.object.visible).toBe(false);
  v.setLayers({ stress: false, strain: false, exaggeration: 10, outline: true, forces: false });
  expect(v.object.visible).toBe(true);
  v.setLayers({ stress: false, strain: false, exaggeration: 1, outline: false, forces: false });
  expect(v.object.visible).toBe(true);
  expect(outline.visible).toBe(false);
  v.setMesh(mesh);
  expect(v.object.visible).toBe(false);
});

test('moves every copy of a node by the enlarged displacement, and back', () => {
  const { view: v, surface, outline } = view();
  v.setMesh(mesh);
  v.setResult(result);
  const at = () => surface.geometry.getAttribute('position');
  v.setLayers({ stress: true, strain: false, exaggeration: 50, outline: true, forces: false });
  for (const copy of [0, 1, 2, 3]) {
    expect(at().getX(4 * copy + 2)).toBeCloseTo(2.5);
    expect(at().getY(4 * copy + 2)).toBeCloseTo(0);
  }
  expect(outline.visible).toBe(true);
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  expect(at().getX(2)).toBe(2);
  expect(outline.visible).toBe(false);
});

test('colours by the newest result, or not at all when stress is off', () => {
  const { view: v, surface } = view();
  v.setMesh(mesh);
  v.setLayers({ stress: true, strain: false, exaggeration: 1, outline: true, forces: false });
  v.setResult(result);
  const shares = surface.geometry.getAttribute('shares') as BufferAttribute;
  const position = surface.geometry.getAttribute('position') as BufferAttribute;
  const uploaded = [shares.version, position.version] as const;
  v.setResult({ ...result, stress: new Float32Array([0, 0, 0.25, 0.75, 0, 0, 0, 0]) });
  // Without a new version, the graphics card would keep drawing the old result.
  expect(shares.version).toBeGreaterThan(uploaded[0]);
  expect(position.version).toBeGreaterThan(uploaded[1]);
  for (const copy of [0, 1, 2, 3]) {
    expect([shares.getX(4 * copy + 1), shares.getY(4 * copy + 1)]).toEqual([0.25, 0.75]);
    const z = copy % 2 === 0 ? 2 : -2;
    const stripe = surface.geometry.getAttribute('stripe').getX(4 * copy + 1);
    expect(stripe).toBeCloseTo(stripeCoordinate(2, 0, z));
  }
  expect(surface.material).toBeInstanceOf(StressMaterial);
  expect(v.coloured).toBe(true);
  v.setLayers({ stress: false, strain: false, exaggeration: 1, outline: true, forces: false });
  expect(surface.visible).toBe(false);
  expect(v.coloured).toBe(false);
});

test('rejects a result for another mesh', () => {
  const { view: v } = view();
  expect(() => v.setResult(result)).toThrow('another mesh');
  v.setMesh(mesh);
  expect(() => v.setResult({ ...result, stress: new Float32Array(4) })).toThrow('another mesh');
});

test('colours by strain as a share of its own scale, and never as overload', () => {
  const { view: v, surface } = view();
  v.setMesh(mesh);
  v.setResult(result);
  v.setFullStrain(0.002);
  v.setLayers({ stress: false, strain: true, exaggeration: 0, outline: false, forces: false });
  expect(v.coloured).toBe(true);
  const shares = surface.geometry.getAttribute('shares') as BufferAttribute;
  for (const copy of [0, 1, 2, 3]) {
    expect(shares.getX(4 * copy + 1)).toBeCloseTo(0.5);
    expect(shares.getY(4 * copy + 1)).toBeCloseTo(0.15);
    expect(shares.getY(4 * copy + 2)).toBeCloseTo(1, 2);
    expect(shares.getY(4 * copy + 2)).toBeLessThan(1);
  }
  v.setFullStrain(0.01);
  expect(shares.getX(1)).toBeCloseTo(0.1);
});

/** Straight at the front, from the viewer. */
const rayAt = (x: number, y: number) => new Raycaster(new Vector3(x, y, 20), new Vector3(0, 0, -1));

test('finds the spot under a ray where the structure is drawn, and follows it', () => {
  const { view: v } = view();
  const layers = { stress: true, strain: false, exaggeration: 0, outline: false, forces: false };
  v.setMesh(mesh);
  v.setLayers(layers);
  expect(v.spotUnder(rayAt(1, 0.25))).toBeNull();
  const sunk = { ...result, displacements: new Float32Array(8).map((_, i) => (i % 2) * -0.1) };
  v.setResult(sunk);
  const spot = v.spotUnder(rayAt(1, 0.25));
  expect(spot).toMatchObject({ triangle: 0, z: 2 });
  if (!spot) return;
  expect(v.valuesAt(spot)).toMatchObject({ x: 1, y: 0.25 });
  // Enlarged, it sinks by 2 m, out from under the ray.
  v.setLayers({ ...layers, exaggeration: 20 });
  expect(v.spotUnder(rayAt(1, 0.25))).toBeNull();
  expect(v.spotUnder(rayAt(1, -1.75))).toMatchObject({ triangle: 0 });
  expect(v.valuesAt(spot)?.y).toBeCloseTo(-1.75);
});

test('reads the member that is seen where two overlap', () => {
  const { view: v } = view();
  // Two rectangles in one place, of which the second is stressed more and strained less.
  v.setMesh({
    nodes: new Float64Array([...mesh.nodes, ...mesh.nodes]),
    triangles: new Uint32Array([...mesh.triangles, ...[...mesh.triangles].map((n) => n + 4)]),
  });
  const both = (first: number, second: number) =>
    new Float32Array(16).fill(first, 0, 8).fill(second, 8);
  v.setResult({
    ...result,
    stress: both(0.2, 0.4),
    strain: both(0.002, 0.001),
    displacements: new Float32Array(16),
  });
  const layers = { exaggeration: 0, outline: false, forces: false };
  v.setLayers({ ...layers, stress: true, strain: false });
  expect(v.spotUnder(rayAt(1, 0.25))?.triangle).toBe(2);
  v.setLayers({ ...layers, stress: false, strain: true });
  expect(v.spotUnder(rayAt(1, 0.25))?.triangle).toBe(0);
});

/** Two rectangles in one place. The first lies behind the second. */
const pair = {
  nodes: new Float64Array([...mesh.nodes, ...mesh.nodes]),
  triangles: new Uint32Array([...mesh.triangles, ...[...mesh.triangles].map((n) => n + 4)]),
  members: new Uint32Array([2, 4]),
};
const still = {
  ...result,
  stress: new Float32Array(16),
  strain: new Float32Array(16),
  displacements: new Float32Array(16),
};
const form = {
  places: [
    { back: 1, front: 1.5 },
    { back: 1.5, front: 2 },
  ],
  key: 'first',
  dress: { pieces: [], studs: [], cutBack: new Map() },
  ties: [],
};

/** The depths of the faces that a ray from the front goes in at, nearest first. */
function depths(surface: Mesh): number[] {
  surface.geometry.boundingSphere = null;
  const hits = rayAt(1, 0.25).intersectObject(surface);
  return hits.map(({ point }) => Math.round(point.z * 1e6) / 1e6);
}

test('has two sides, and brings all members to the front', () => {
  const { view: v, surface } = view();
  v.setForm(form);
  v.setMesh(pair);
  v.setResult(still);
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  expect(depths(surface)).toEqual([2, 2, -1, -1.5]);
  expect(volume(surface)).toBeCloseTo(2 * 2 * (1 + 0.5));
  const at = surface.geometry.getAttribute('position');
  const stripe = surface.geometry.getAttribute('stripe');
  for (let i = 0; i < at.count; i++) {
    expect(stripe.getX(i)).toBeCloseTo(stripeCoordinate(at.getX(i), at.getY(i), at.getZ(i)));
  }
});

test('shows what the bridge is made of only while colours do not stand for values', () => {
  const { view: v, surface } = view();
  const stud = {
    kind: 'bolt',
    members: [1],
    at: { x: 1, y: 0.25 },
    z: 2,
    back: 1.5,
    radius: 0.03,
  } as const;
  v.setForm({ ...form, dress: { ...form.dress, studs: [stud] } });
  v.setMesh(pair);
  v.setResult(still);
  const bolts = () => {
    const shown = new Set<number>();
    v.object.traverseVisible((o) => void (o instanceof InstancedMesh && shown.add(o.count)));
    return [...shown];
  };
  const layers = { stress: false, strain: false, exaggeration: 1, outline: false, forces: false };
  v.setLayers(layers);
  // On both faces of the member, on each side.
  expect(bolts()).toEqual([4]);
  expect(surface.visible).toBe(false);
  v.setLayers({ ...layers, stress: true });
  expect(bolts()).toEqual([]);
  expect(surface.visible).toBe(true);
});

test('gives every copy of a node its stress', () => {
  const { view: v, surface } = view();
  v.setForm(form);
  v.setMesh(pair);
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  v.setResult({ ...still, stress: new Float32Array(16).fill(0.25, 0, 8).fill(0.75, 8) });
  const shares = surface.geometry.getAttribute('shares');
  expect(shares.count).toBe(8 * 8);
  for (let i = 0; i < shares.count; i++) expect(shares.getX(i)).toBe(i % 8 < 4 ? 0.25 : 0.75);
});

test('does not work out the coloured solid of a broken mesh while colours are off', () => {
  const { view: v, surface } = view();
  v.setLayers({ stress: false, strain: false, exaggeration: 1, outline: false, forces: false });
  v.setMesh(mesh);
  v.setResult(result);
  expect(v.object.visible).toBe(true);
  expect(surface.geometry.getAttribute('position')).toBeUndefined();
  v.setLayers({ stress: true, strain: false, exaggeration: 1, outline: false, forces: false });
  expect(volume(surface)).toBeGreaterThan(0);
});

test('draws a torn look before anything breaks, only while colours are off', () => {
  const { view: v } = view();
  const outline = new Float64Array([0, 0, 2, 0, 2, 1, 0, 1]);
  const piece: Piece = {
    surface: 'timber',
    area: { outline, holes: [] },
    back: 1,
    front: 2,
    grain: ({ x, y }) => [x, y],
    members: [0],
    isBody: true,
  };
  v.setForm({ ...form, dress: { ...form.dress, pieces: [piece] } });
  v.setMesh(pair);
  const seen = () => {
    let torn = 0;
    v.object.traverseVisible((part) => {
      // Only what is torn can be looked into.
      if (part instanceof Mesh && (part.material as Material).side === DoubleSide) torn++;
    });
    return torn;
  };
  v.setLayers({ stress: false, strain: false, exaggeration: 1, outline: false, forces: false });
  v.setResult(still);
  expect(seen()).toBe(1);
  v.setLayers({ stress: true, strain: false, exaggeration: 1, outline: false, forces: false });
  expect(seen()).toBe(0);
});

test('every normal has a length, which shadows need', () => {
  const { view: v, surface } = view();
  v.setForm(form);
  v.setMesh(pair);
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  v.setResult(still);
  const normal = surface.geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) {
    expect(new Vector3().fromBufferAttribute(normal, i).length()).toBe(1);
  }
});

test('takes on a new form while it shows a result', () => {
  const { view: v, surface } = view();
  v.setForm(form);
  v.setMesh(pair);
  v.setLayers({ stress: true, strain: false, exaggeration: 1, outline: false, forces: false });
  v.setResult({ ...still, displacements: new Float32Array(16).fill(-0.1) });
  const other = { ...form, key: 'second', places: form.places.map((p) => ({ ...p, back: 0 })) };
  v.setForm(other);
  expect(v.object.visible).toBe(true);
  expect(depths(surface)).toEqual([2, 2, 0, 0]);
  // Still where the result moved it.
  expect(surface.geometry.getAttribute('position').getX(1)).toBeCloseTo(1.9);
  const { geometry } = surface;
  v.setForm({ ...other });
  expect(surface.geometry).toBe(geometry);
});

test('reads out both sides of a bridge', () => {
  const { view: v } = view();
  v.setForm(form);
  v.setMesh(pair);
  v.setLayers({ stress: true, strain: false, exaggeration: 0, outline: false, forces: false });
  v.setResult({ ...still, stress: new Float32Array(16).fill(0.6, 0, 8).fill(0.2, 8) });
  // The first member is behind, but closer to its limit.
  expect(v.spotUnder(rayAt(1, 0.25))).toMatchObject({ triangle: 0, z: 2 });
  const between = new Raycaster(new Vector3(1, 0.25, 0), new Vector3(0, 0, -1));
  expect(v.spotUnder(between)).toMatchObject({ triangle: 0, z: -1 });
});

test('finds the member under a ray where it has moved to', () => {
  const { view: v } = view();
  // The triangles belong to a member each. The second is the upper left half.
  v.setMesh({ ...mesh, members: new Uint32Array([1, 2]) });
  v.setResult({ ...result, displacements: new Float64Array([0, -1, 0, -1, 0, -1, 0, -1]) });
  const memberAt = (x: number, y: number) =>
    v.memberUnder(new Raycaster(new Vector3(x, y, 50), new Vector3(0, 0, -1)));
  v.setLayers({ stress: true, strain: false, exaggeration: 10, outline: true, forces: false });
  expect(memberAt(1.5, -9.8)).toBe(0);
  expect(memberAt(0.5, -9.2)).toBe(1);
  expect(memberAt(1.5, 0.2)).toBeNull();
  // Also once colours are off, and it moves on.
  v.setLayers({ stress: false, strain: false, exaggeration: 20, outline: true, forces: false });
  expect(memberAt(1.5, -9.8)).toBeNull();
  expect(memberAt(1.5, -19.8)).toBe(0);
});
