import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import { boundaryEdges } from './boundary';
import { stressCoordinate, stressTexture, stripeCoordinate } from './stress-scale';

export interface Layers {
  /** Colour by stress. */
  stress: boolean;
  /** How many times to enlarge movement, or 0 to draw the structure where it was built. */
  exaggeration: number;
  /** Outline where the structure was built, to compare with where it moved. */
  outline: boolean;
}

/** PLACEHOLDER: one colour for a structure that shows only movement, until the art direction (#17). */
const PLAIN = new Color(0xa9b4bf);
/** How bright the faces that run away from the viewer are, next to the front. */
const SIDE_SHADE = 0.6;

/**
 * Draws an analysed structure, coloured by stress and moved by the loads.
 *
 * It is not lit, so that the front matches the legend exactly. Darker sides show the depth.
 */
export class AnalysisView {
  /** Visible only when there is something to show. */
  readonly object = new Group();
  private readonly width: number;
  private readonly scale = stressTexture();
  private readonly surface = new Mesh(
    new BufferGeometry(),
    new MeshBasicMaterial({ vertexColors: true }),
  );
  private readonly outline = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ color: 0x1d2733, transparent: true, opacity: 0.6, depthTest: false }),
  );
  private mesh: AnalysisMesh | null = null;
  private result: AnalysisResult | null = null;
  private layers: Layers = { stress: false, exaggeration: 0, outline: false };

  /** `width` is the out-of-plane size of the structure in metres. */
  constructor(width: number) {
    this.width = width;
    // Movement changes the bounds on every update, and the structure is rarely out of view.
    this.surface.frustumCulled = false;
    this.object.add(this.surface, this.outline);
    this.update();
  }

  /** Shows nothing until a result for this mesh follows. */
  setMesh(mesh: AnalysisMesh | null): void {
    this.mesh = mesh;
    this.result = null;
    this.surface.geometry.dispose();
    this.outline.geometry.dispose();
    if (mesh) {
      const edges = boundaryEdges(mesh.triangles);
      this.surface.geometry = solid(mesh, edges, this.width);
      this.outline.geometry = frontLines(mesh, edges, this.width);
    }
    this.update();
  }

  setResult(result: AnalysisResult): void {
    const count = this.mesh ? this.mesh.nodes.length / 2 : 0;
    if (result.stress.length !== count || result.displacements.length !== 2 * count) {
      throw new Error('The result belongs to another mesh');
    }
    this.result = result;
    this.update();
  }

  setLayers(layers: Layers): void {
    this.layers = layers;
    this.update();
  }

  private update(): void {
    const { mesh, result } = this;
    const { stress, exaggeration, outline } = this.layers;
    this.object.visible = mesh !== null && result !== null && (stress || exaggeration > 0);
    if (!mesh || !result || !this.object.visible) return;

    moveSolid(this.surface.geometry, mesh, result, exaggeration);
    if (stress) colourSolid(this.surface.geometry, result);
    const { material } = this.surface;
    const map = stress ? this.scale : null;
    // Adding or removing a texture needs another shader.
    if (material.map !== map) material.needsUpdate = true;
    material.map = map;
    material.color.set(stress ? 0xffffff : PLAIN);
    this.outline.visible = outline;
  }
}

// The solid holds four copies of the nodes: front and back faces, then the front and back rims of
// the sides, which are shaded differently.
const COPIES = 4;

function solid({ nodes, triangles }: AnalysisMesh, edges: Uint32Array, width: number) {
  const count = nodes.length / 2;
  const positions = new Float32Array(COPIES * count * 3);
  const shades = new Float32Array(COPIES * count * 3);
  const coordinates = new Float32Array(COPIES * count * 2);
  for (let vertex = 0; vertex < COPIES * count; vertex++) {
    const copy = Math.floor(vertex / count);
    const node = vertex % count;
    const x = nodes[2 * node] ?? 0;
    const y = nodes[2 * node + 1] ?? 0;
    positions.set([x, y, copy % 2 === 0 ? width / 2 : -width / 2], 3 * vertex);
    shades.fill(copy < 2 ? 1 : SIDE_SHADE, 3 * vertex, 3 * vertex + 3);
    // Stripes follow the material, not the space it moves through.
    coordinates[2 * vertex + 1] = stripeCoordinate(x, y);
  }

  const index: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a = 0, b = 0, c = 0] = triangles.subarray(i, i + 3);
    index.push(a, b, c, count + a, count + c, count + b);
  }
  for (let i = 0; i < edges.length; i += 2) {
    const [a = 0, b = 0] = edges.subarray(i, i + 2);
    const [front, back] = [2 * count, 3 * count];
    index.push(front + a, back + a, back + b, front + a, back + b, front + b);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(shades, 3));
  geometry.setAttribute('uv', new BufferAttribute(coordinates, 2));
  geometry.setIndex(index);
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
  for (let vertex = 0; vertex < COPIES * count; vertex++) {
    const i = 2 * (vertex % count);
    positions.setXY(
      vertex,
      (nodes[i] ?? 0) + exaggeration * (displacements[i] ?? 0),
      (nodes[i + 1] ?? 0) + exaggeration * (displacements[i + 1] ?? 0),
    );
  }
  positions.needsUpdate = true;
}

function colourSolid(geometry: BufferGeometry, { stress }: AnalysisResult): void {
  const coordinates = geometry.getAttribute('uv');
  for (let vertex = 0; vertex < COPIES * stress.length; vertex++) {
    coordinates.setX(vertex, stressCoordinate(stress[vertex % stress.length] ?? 0));
  }
  coordinates.needsUpdate = true;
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
