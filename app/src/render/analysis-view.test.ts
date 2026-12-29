import { type BufferAttribute, type LineSegments, type Mesh, Raycaster, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { AnalysisView } from './analysis-view';
import type { StressMaterial } from './stress-material';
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

test('colours by the newest result, or plainly when stress is off', () => {
  const { view: v, surface } = view();
  const material = surface.material as StressMaterial;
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
  expect(material.coloured).toBe(true);
  expect(v.coloured).toBe(true);
  v.setLayers({ stress: false, strain: false, exaggeration: 1, outline: true, forces: false });
  expect(material.coloured).toBe(false);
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
