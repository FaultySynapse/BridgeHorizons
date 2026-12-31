import type { BufferAttribute, BufferGeometry, Material, Mesh } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { SoilView } from './soil-view';

const mesh: AnalysisMesh = {
  nodes: new Float64Array(),
  triangles: new Uint32Array(),
  soilNodes: new Float64Array([0, 0, 1, 0, 0, 1]),
  soilTriangles: new Uint32Array([0, 1, 2]),
};
/** What one node has when nothing happens. */
const STILL = [0, 0, 0, 0, 0];
const moved = (soil: number[]): AnalysisResult => ({
  stress: new Float32Array(),
  strain: new Float32Array(),
  displacements: new Float32Array(),
  weights: new Float32Array(),
  ground: new Float32Array(),
  soil: new Float32Array(soil),
});

function attribute(view: SoilView, name: string): BufferAttribute {
  return (view.object.children[0] as Mesh).geometry.getAttribute(name) as BufferAttribute;
}

test('shows only when there is soil', () => {
  const view = new SoilView(4);
  expect(view.object.visible).toBe(false);
  view.setMesh(mesh);
  expect(view.object.visible).toBe(true);
  view.setMesh({ nodes: mesh.nodes, triangles: mesh.triangles });
  expect(view.object.visible).toBe(false);
  view.setMesh(mesh);
  view.setMesh(null);
  expect(view.object.visible).toBe(false);
});

test('moves front, back and sides with the soil, and darkens where it slid', () => {
  const view = new SoilView(4);
  view.setMesh(mesh);
  view.move(moved([...STILL, 0.1, -0.2, 1, 0, 0, ...STILL]), 2, false);
  const position = attribute(view, 'position');
  const colour = attribute(view, 'color');
  expect(position.count).toBe(12);
  for (let copy = 0; copy < 4; copy++) {
    const slid = 3 * copy + 1;
    expect(position.getX(slid)).toBeCloseTo(1.2);
    expect(position.getY(slid)).toBeCloseTo(-0.4);
    expect(Math.abs(position.getZ(slid))).toBe(2);
    expect(position.getX(slid - 1)).toBe(0);
    expect(colour.getX(slid)).toBeLessThan(0.5);
    expect(colour.getX(slid - 1)).toBe(1);
  }
});

test('shows how much of its strength it uses in colours, while these are on', () => {
  const view = new SoilView(4);
  view.setMesh(mesh);
  const result = moved([...STILL, 0.1, -0.2, 0, 0.25, 0.75, ...STILL]);
  view.move(result, 2, true);
  const [plain, coloured] = view.object.children as [Mesh, Mesh];
  expect([plain.visible, coloured.visible]).toEqual([false, true]);
  const shares = coloured.geometry.getAttribute('shares');
  const position = coloured.geometry.getAttribute('position');
  for (let vertex = 1; vertex < shares.count; vertex += 3) {
    expect([shares.getX(vertex), shares.getY(vertex)]).toEqual([0.25, 0.75]);
    expect(position.getX(vertex)).toBeCloseTo(1.2);
    expect(shares.getY(vertex - 1)).toBe(0);
  }
  view.move(result, 2, false);
  expect([plain.visible, coloured.visible]).toEqual([true, false]);
  // The colours of one mesh never stay on the next.
  view.move(result, 2, true);
  view.setMesh(mesh);
  expect([plain.visible, coloured.visible]).toEqual([true, false]);
});

test('refuses the soil of another mesh', () => {
  const view = new SoilView(4);
  view.setMesh(mesh);
  expect(() => view.move(moved(STILL), 1, false)).toThrow();
  const { soil: _, ...without } = moved([]);
  expect(() => view.move(without, 1, false)).toThrow();
});

test('each part of the ground has its own look, and hard ground is not among it', () => {
  const view = new SoilView(4);
  view.setMaterials(['rock', 'soil', 'silt']);
  const [soilNodes, soilTriangles] = [
    new Float64Array([0, 0, 1, 0, 0, 1, 5, 0, 6, 0, 5, 1]),
    new Uint32Array([0, 1, 2, 3, 4, 5]),
  ];
  view.setMesh({ ...mesh, soilNodes, soilTriangles, soilAnchors: new Uint32Array([0, 1, 2]) });
  const { geometry, material } = view.object.children[0] as Mesh<BufferGeometry, Material[]>;
  const [rock, soil, silt] = geometry.groups;
  expect(rock?.count).toBe(0);
  // Front, back, and two triangles for each of three sides.
  expect(soil).toMatchObject({ count: 24, materialIndex: 1 });
  expect(silt).toMatchObject({ start: 24, count: 24, materialIndex: 2 });
  expect(material[1]).not.toBe(material[2]);
});
