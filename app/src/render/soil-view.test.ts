import type { BufferAttribute, Mesh } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { SoilView } from './soil-view';

const mesh: AnalysisMesh = {
  nodes: new Float64Array(),
  triangles: new Uint32Array(),
  soilNodes: new Float64Array([0, 0, 1, 0, 0, 1]),
  soilTriangles: new Uint32Array([0, 1, 2]),
};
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
  view.move(moved([0, 0, 0, 0.1, -0.2, 1, 0, 0, 0]), 2);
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

test('refuses the soil of another mesh', () => {
  const view = new SoilView(4);
  view.setMesh(mesh);
  expect(() => view.move(moved([0, 0, 0]), 1)).toThrow();
  const { soil: _, ...without } = moved([]);
  expect(() => view.move(without, 1)).toThrow();
});
